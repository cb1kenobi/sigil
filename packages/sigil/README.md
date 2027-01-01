# sigil

A framework for building CLI apps in Node.js.

At its heart is a multi-pass hierarchical argument parser built for CLIs that
lean heavily on subcommands, with **zero production dependencies**. ANSI
handling, text wrapping, display width, and XDG paths.

Start an app from the scaffold, or add the runtime and the toolchain to one you have:

```sh
npm create @ttylabs/sigil@latest my-cli    # a new app, with both installed
npx @ttylabs/cli new my-cli                # the same, from the toolchain
npm i @ttylabs/sigil                       # the runtime, in an existing app
npm i -D @ttylabs/cli                      # the `sigil` toolchain: check, build, package
```

```js
import { main } from '@ttylabs/sigil';

await main({
  schema: {
    name: 'mycli',
    desc: 'A demo CLI',
    options: { '-v, --verbose': 'Print more output' },
    commands: {
      build: {
        desc: 'Build the project',
        options: { '--target [name]': { choices: ['esm', 'cjs'], default: 'esm' } },
        args: ['<entry>', '[rest...]'],
        run({ argv }) {
          console.log(argv.target, argv.entry, argv.rest, argv.verbose);
        },
      },
    },
  },
});
```

```
$ mycli build src/index.ts a b --target cjs -v
cjs src/index.ts [ 'a', 'b' ] true
```

`main()` reads `process.argv`, matches a command, validates, and runs it — or
runs a `run` on the schema itself, where the app has no subcommands. A failure
you report on purpose becomes a message on stderr and a non-zero exit code,
never a stack trace, because the caller is a bin script, and so is a file system
error such as `ENOENT`. A crash is printed by
how the app runs: [the three kinds of failure](#clierror-and-usageerror) are
below.

**[docs/getting-started.md](docs/getting-started.md)** builds a small app from
`sigil new`'s scaffold.

**[docs/full-screen-apps.md](docs/full-screen-apps.md)** builds a full-screen
app that takes the whole terminal, written in JSX and again in the `ui` tag.
[examples/](https://github.com/ttylabs/sigil/tree/main/examples) has complete ones.

**[docs/agent-friendly.md](docs/agent-friendly.md)** makes a CLI safe for a
coding agent to run: the `schema` command, annotations, prompts named by an
option, a generated skill, and an MCP server.

**[docs/parser.md](docs/parser.md)** is the full parser reference: syntax,
semantics, precedence, and every place this parser deliberately differs from
Commander and yargs. This README is the API tour.

**[demos/](https://github.com/ttylabs/sigil/tree/main/demos)** is the same material as runnable files — one idea each,
plain JavaScript, with the commands worth trying at the top of every one.

---

## Contents

- [Getting started](docs/getting-started.md) — a new app, from `sigil new` to a build
- [Building a full-screen app](docs/full-screen-apps.md) — the whole terminal, in JSX and in the `ui` tag
- [Telemetry](docs/telemetry.md) — usage data from `afterRun` and `beforeError`, asked for first and sent without waiting
- [Making a CLI agent-friendly](docs/agent-friendly.md) — input schemas, annotations, prompts that never wait, skills, MCP
- [Extensions](docs/extensions.md) — mounting a sigil app, a Node program or a binary as a command, and writing, building and debugging one
- [Letting users install extensions](docs/installing-extensions.md) — `extensionsCommand()`, and what an install checks
- [Feature flags](docs/features.md) — commands, options and arguments that stay off until a feature turns them on, at run time or for a build
- [`sigil.json`](docs/sigil-json.md) — every setting the toolchain reads, with its default and the command that reads it
- [Native addons](docs/native-addons.md) — what `sigil build` and `sigil package` do with a package that loads a `.node` file
- [The root entry](#the-root-entry) — `main()`, `command()`, `options()`, errors
- [Declaring options](#declaring-options)
- [Declaring arguments](#declaring-arguments)
- [Declaring commands](#declaring-commands) — nesting, a single-command app, lazy loading, mounting another program, running one from another
- [Settings](#settings)
- [Features](#features) — `feature: 'name'` on a command, an option or an argument, and what turns it on
- [Hooks](#hooks) — `afterRun`, `beforeError`, and what a hook may not do
- [Output formats](#output-formats) — `--json`, `--format`, and a serialized error
- [Help](#help)
- [Shell completion](#shell-completion) — `completion` installs it, `completion bash` prints it
- [Splitting a typed line](#splitting-a-typed-line) — `splitWords()`, `wordAt()`, `quoteWord()`
- [Describing the app to an agent](#describing-the-app-to-an-agent) — `schema` prints each command's input as JSON Schema
- [Translating](#translating) — `__`, `__n`, catalogs, `SIGIL_LOCALE`
- [Typed argv](#typed-argv)
- [Testing](#testing) — `runCommand()`, `runOnTerminal()`, `createTestTerminal()`, `frame()`, `resetEffects()`, `KEYS`
- [Config files](#config-files) — `createConfig()`, layers, a schema, dotted paths, `save()`
- [Extensions in a packaged app](#extensions-in-a-packaged-app) — which kinds a `sigil package` binary can mount
- [What semver covers](#what-semver-covers) — which subpaths and names a major release protects, and what is outside it
- [Subpath modules](#subpath-modules) — [the layers](#the-layers-under-the-renderer), then `app`, `ansi`, `wrap`, `width`, `help`, `i18n`, `terminal`, `components`, `canvas`, `input`, `style`, `signals`, `form`, `paths`, `config`, `output`, `which`, `trash`, `updates`, `vt`, `testing`, `reference`, `png`, `layout`, `extensions`

---

## The root entry

```js
import {
  main, // parse argv and run the matched command
  command, // identity function that types one command's argv
  options, // identity function that keeps an option group's types
  errorHandler, // the built-in error renderer + exit code
  renderError, // an error as the string that would be printed
  errorExitCode, // the exit code an error implies
  errorMessage, // what a thrown value says, as one line
  CLIError, // a failure you report on purpose: the message alone, exit 1
  UsageError, // what the parser throws for a mistake in how the program was run
  splitWords, // a typed line as the words a shell would split it into
  wordAt, // the word under a cursor, and where a completion for it goes
  quoteWord, // a value as text that splitWords() reads back
} from '@ttylabs/sigil';
```

Every type is exported from the same place — `Schema`, `Command`, `Option`,
`Argument`, `Settings`, `ParseState`, `DataType`, the hook types, and so on.

### `main(opts)`

```ts
await main({
  argv?: string[],      // defaults to process.argv.slice(2)
  schema?: Schema,
  settings?: Settings,
  importModule?: (url: string) => Promise<unknown>, // defaults to node's import()
  input?: Record<string, unknown>, // values by destination, given as data
  stdout?: { write(text: string): unknown }, // defaults to process.stdout
  stderr?: { write(text: string): unknown }, // defaults to process.stderr
});
```

The argument is an `AppOptions`, and `(opts: AppOptions) => main({ ...opts, schema })` is
how a helper that builds the call for a test or a host types it. `locale` is on it too, and is
what [Which locale](#which-locale) describes.

Resolves with a `RunResult`, so a caller knows whether the run failed without
reading `process.exitCode`, which every concurrent call shares:

```ts
type RunResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: unknown };
```

- `{ ok: true, value }` when the command's `run()` returned, with `value` as it
  returned it.
- `{ ok: true, value: undefined }` when it returned nothing, and when no command
  ran: `--help`, `--version`, a namespace listing its children. Nothing failed and
  nothing was returned.
- `{ ok: false, error }` after an error was handled, whether the built-in handler
  rendered it or your `errorHandler` did. `error` is the one the `beforeError` hooks
  left, which is the one that was rendered. `settings.errorHandler: false` is not a
  result: `main()` rejects with the error, as it always has.

```ts
const ran = await main({ argv, schema });

if (!ran.ok) {
  // the error was already rendered and `process.exitCode` set
  log(ran.error);
}
```

It is the same type an [`afterRun` hook](#afterrun) is handed as `result`. The parse
state is not part of it; a command reads it from the argument `run()` is handed,
and a hook from the one it is handed.

`main()` also puts a listener on `process.stdout` and `process.stderr` before it
parses anything, so `mycli list | head -1` ends quietly instead of dying with
Node's `EPIPE` dump -- see [`sigil/output`](#sigiloutput) for what it does and
does not swallow -- and it writes the help screen, `--version` and a command's
serialized output so that a redirect to a file which took only part of it fails.

`importModule` is for tests, and an app's own bin never passes it. It imports
every module the app declared — a command's `path`, a routed directory's
modules, a package's entry — and is handed the module's `file:` URL. Under
vitest, `(url) => import(url)` written in the test file is vite's import, which
compiles a `.tsx` or `.jsx` component a command imports where node's refuses it.
The [Testing guide](docs/testing.md#a-full-screen-app) has the recipe.

`input` gives the command's options and arguments as data rather than as argv,
keyed by destination -- the keys `argv` holds them under, which are the property
names of the command's JSON Schema. It is what a tool call carries, and it is how
[`@ttylabs/mcp`](https://github.com/ttylabs/sigil/tree/main/packages/mcp) hands an agent's arguments to a command: argv cannot say
a positional that starts with a dash, and `input` can. Each value is judged as a
typed one is -- the declaration's `transform`, then the declared type, `choices` and
the required checks -- so one that fails is the same `invalid-value` usage error, and
a key nothing declares is `unknown-option`. It outranks argv, the environment and
a `default` for its destination. The exception is an empty list for a destination
that a `multiple` option or a variadic argument requires: it is not a value, so
argv, the environment or a `default` fills it, else it is missing.

```js
await main({ argv: ['go'], input: { n: -5, port: 8080 }, schema });
```

`stdout` and `stderr` are where this call writes what `main()` writes on the run's
behalf: help, `--version`, a formatted result and anything a command prints through
[`writeOut()`](#sigiloutput) on `stdout`, and a rendered error on `stderr`. They are
for a host that runs commands inside a screen of its own -- a full-screen shell over
an app's commands, where a write to `process.stdout` would land on the alternate
screen -- and need to capture what a line printed. Either is a Node stream or
anything with a `write(text)` method:

```js
const lines = [];
await main({ argv, schema, stdout: { write: (text) => lines.push(text) } });
```

They hold for the length of the call, as `importModule` does, and a `main()` nested
inside it that names none writes where it was writing, so what a command prints by
running another app is captured too. They do not catch a command's own
`console.log()` or `process.stdout.write()`, which are its to send somewhere --
capture the console with `captureConsole()`. The update notice is not written into
one: it needs a terminal to be shown on, so a run handed a `stderr` sink does not
check for updates at all.

### `errorHandler`, `renderError`, `errorExitCode`, `errorMessage`

The built-in handler is what `main()` uses unless you replace it. The pieces
are exported so you can use them from a `settings.errorHandler` of your own:

```js
import { renderError, errorExitCode } from '@ttylabs/sigil';

await main({
  schema,
  settings: {
    errorHandler(err) {
      console.error(`✖ ${renderError(err)}`);
      process.exitCode = errorExitCode(err);
    },
  },
});
```

`settings.errorHandler: false` rethrows instead, so you can `try`/`catch`
around `main()`.

```js
try {
  await main({
    argv: ['--nope'],
    schema,
    settings: { allowUnknownOptions: false, errorHandler: false },
  });
} catch (err) {
  renderError(err); // 'Error: Unknown option "--nope"'
  errorExitCode(err); // 2
}
```

A `settings.errorHandler` is an `ErrorHandler`, `(err, ctx) => void | Promise<void>`, and
owns both the output and the exit code. `errorHandler(err, options)` takes an
`ErrorHandlerOptions`: the `state` and `crashes` of the `ErrorContext` a handler is given, the
`stderr` stream to write to, and `render`, an `ErrorRenderer` -- `(err, ctx) => string` -- to use
in place of `renderError()`. A handler that wants other text and nothing else is
`errorHandler(err, { state: ctx.state, crashes: ctx.crashes, render })`.

### `CLIError` and `UsageError`

Three things go wrong and they are not the same. The user ran the program
wrongly. The program refuses to do something, on purpose, and says why. Or the
program is broken. The error handler tells them apart by asking one question of
what was thrown: **is it a `CLIError`?** If it is, the message is for the person
running the program and is printed alone, with no stack. A Node system error
(`ENOENT`, `EACCES`) is printed the same way. If it is neither, it is a crash.

```js
import { CLIError } from '@ttylabs/sigil';

class NoSuchProject extends CLIError {
  constructor(name) {
    super(`No project called "${name}"`, { code: 'no-such-project' });
  }
}

throw new CLIError('The deploy key has expired', { exitCode: 3 });
```

The second argument is a `CLIErrorOptions`: `code`, `exitCode` and a `cause` for the
error this one wraps. A `CLIError` exits with **1**, or with the `exitCode` it was given. Its optional
`code` is a string of your own choosing, not translated, which a script reads off
the serialized error (`{ "error": { "code": "no-such-project", ... } }`) where the
message may be in another language. An app subclasses it for its own deliberate
failures, and the framework's own refusals are `CLIError`s: `runApp()` without a
terminal, a config file it cannot read, a prompt with nobody to ask, and the
toolchain's every `sigil build` and `sigil.json` complaint.

`UsageError` is the `CLIError` for what the person typed. Everything the parser
rejects about argv is one, so `instanceof` tells the two apart in a
`beforeError` hook, a custom `errorHandler` or a `catch`. It exits with **2**.

```js
import { UsageError } from '@ttylabs/sigil';

if (err instanceof UsageError) {
  err.code; // 'unknown-option', 'missing-argument', 'invalid-value', ...
  err.exitCode; // 2
}
```

`err.code` is not translated, so it is what to branch on where the message is
not. The kinds are `unknown-option`, `unknown-command`, `unexpected-argument`,
`extra-arguments`, `missing-value`, `missing-argument`, `missing-option`,
`invalid-value` and `unsupported-format`, and `UsageErrorCode` is the type. Throw
one from a `transform` or a `run()` of your own to have a check you wrote
reported the way the parser's are: `new UsageError('Port 80 is reserved',
'invalid-value')`. A `transform` that throws a plain `Error` is **not** guessed
at -- the parser cannot tell a rejected value from a bug -- and is a crash.
[docs/parser.md](docs/parser.md#usage-errors) has the whole table.

`exitCode` is an ordinary property, so a hook can change what a particular error
exits with. An exit code of `2` for a bad invocation is new; a script that tests
for non-zero is unaffected.

#### A crash

Anything that is not a `CLIError` or a Node system error is a crash: a `TypeError`
out of `run()`, an invalid schema, a plain `throw new Error()`. What it prints depends on how the
app runs, and `settings.crashes` is the knob:

- **From source** (unset, or `'stack'`), the real error with its real name and
  its stack, styled: the first line in bold red, the frames inside `node:` and
  `node_modules` dimmed, and a `cause` beneath a `Caused by:` heading. Colors are
  off for a stream that is not a terminal and under `NO_COLOR`.
- **Built** (`'message'`), one generic line and no stack:
  `Error: Something went wrong. Run it again with DEBUG=sigil:error set to see
  what happened.` The message and the name are left out, since they are the
  author's and not the user's, and the exit code is the error's own, `1` unless it
  named another. `DEBUG=sigil:error` logs the whole error, stack included.

`sigil build` bakes `'message'` into the executable it writes, so a built app
needs nothing. `crashes` in `sigil.json` changes what is baked
(`{ "crashes": "stack" }` for a tool whose users are developers), and a
`settings.crashes` on the schema beats both. An app that bundles an entry of its
own is not generated for, and says it in its schema: `settings: { crashes:
'message' }`. The same form is used by `runApp()` when it reports a frame that
threw, and a serialized error (`--json`) carries the generic message and no
`name` in the built form.

A Node system error that escapes a `run()` -- `EACCES` on a path the user named,
`ENOENT` -- is **not** a crash: it is what the environment refused (a file, a spawn, a connection), so it is printed
as its message alone, with no stack, from source and built, and exits 1. The message
is escaped, since it quotes the user's path. A system error is an `Error` with a
string `code` **and** a string `syscall`: an error that has only a `code`, or
that wraps one as its `cause`, is still a crash. Catch it where you know what the
user was doing and rethrow a `CLIError` that says so, when that sentence is better
than Node's.

A `settings.errorHandler` of your own, a custom `render`, and a `catch` around
`main()` under `errorHandler: false` are handed the error exactly as it was
thrown: a system error arrives as Node's own `Error`, not a `CLIError`, and its
message is **not** escaped -- only the built-in renderer escapes it. A handler that
prints the message itself asks the same question the built-in one does:

```js
import { escapeControls, isSystemError } from '@ttylabs/sigil/error-handler';

if (isSystemError(err)) {
  console.error(`Error: ${escapeControls(err.message)}`);
}
```

Two copies of `@ttylabs/sigil` in one app each have a `CLIError` class, and an
error from one is not an `instanceof` the other. The error handler asks the
**brand** a `CLIError` carries (`Symbol.for('@ttylabs/sigil.CLIError')`) rather
than the class, so a message an app's plugin threw is not reported as a crash
for that reason. Your own `catch` should still use `instanceof`: there it is your
copy that you hold.

`errorMessage()` is the message on its own, without the `Error: ` prefix, from
`@ttylabs/sigil`. It takes anything that can be
thrown and never throws itself. A string is that string. For an object it tries,
in order, a non-empty string `message`, a non-empty string `name`, and then the
object's string form, so an `Error` whose `message` getter throws is `Error` and
a plain object is `[object Object]`. Any other value is its string form. Only
when there is nothing at all to say — `null`, `undefined`, an empty string, or an
object with no prototype, whose string form throws — is it `Unknown error`. Use
it in a `catch` that shows what went wrong, in place of
`err instanceof Error ? err.message : String(err)`, which throws on an object
with no prototype.

```js
import { errorMessage } from '@ttylabs/sigil';

try {
  await load();
} catch (err) {
  status = `Could not load: ${errorMessage(err)}`;
}
```

The parser quotes argv and environment values in its messages —
`Unexpected argument "…"`, `Invalid integer: …`, `Invalid value "…" for option
--mode` — and argv is not always typed by the person reading the error: a glob
over a hostile file name, a wrapper forwarding a branch name, or an environment
variable set from a file can all put an escape sequence there. So every value
the framework echoes has its control characters written out as `\xNN` (and the
invisible ones below as `\u{NNNN}`), and
`mycli $'bu\e]0;PWNED\aild'` reports `Unexpected argument "bu\x1B]0;PWNED\x07ild"`
rather than renaming the terminal's window. Every `\p{Cc}` is escaped, which is
C0, `DEL` and C1, and that includes a tab and a newline: inside a quoted value a
newline would let argv print a second `Error:` line of its own. So is every
format character, `\p{Cf}`, and U+2028 and U+2029, which are written
`\u{NNNN}` because they are above U+00FF (the soft hyphen, the one that is
not, is `\xAD`): a right-to-left override makes the
terminal draw the rest of the line reversed, and a zero-width space is not
drawn at all, so two values that print alike can differ. That includes the
zero-width joiner, so a joined emoji in an echoed value shows `\u{200D}` between
its parts. So is every other character Unicode says is drawn as nothing,
`\p{Default_Ignorable_Code_Point}`: the Hangul fillers, the combining grapheme
joiner and the variation selectors, which include the U+FE0F that follows an
emoji, so a heart there shows as the heart and then `\u{FE0F}`. So is the blank
braille pattern, U+2800, which is drawn as a space but is not one. The no-break
space and the other spaces are drawn and are left alone. Only the echoed value is escaped, never the message around it, so an
error your own code throws keeps its colors.

`escapeControls()` from `@ttylabs/sigil/error-handler` is that function. Use it
when a message of your own quotes something your program did not write:

```js
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';

throw new CLIError(`No branch called "${escapeControls(argv.branch)}"`);
```

It takes any value and turns it into a string first. It leaves the backslash
alone, so `\x1B` typed literally and an escape character read the same, and
nothing in either reaches the terminal as a sequence.

A command module that fails to load is reported as `Failed to load command
module (…): <message>`, and the error it failed with is that error's `cause`, so
its stack still says which line of the module threw.

> [!NOTE]
> `parse()` is internal — `main()` is the entry point. The parse state is
> reachable from every hook and from the argument `run()` is handed, and not from
> what `main()` resolves with.

---

## Declaring options

Options are an object keyed by **format string**. The value is a description
string, or an object, or `null` for neither.

```js
options: {
  '-v, --verbose': 'Print more output',
  '--target [name]': { choices: ['esm', 'cjs'], default: 'esm', desc: 'Output format' },
  '-o, --out-dir [dir]': { default: 'dist', desc: 'Where to write' },
  '--define [pair]': { desc: 'Define a global', multiple: true },
  '--port [n]': { env: 'PORT', type: 'int' },
  '--no-color': 'Disable color',
}
```

```
$ mycli build x.ts --target cjs --define A=1 --define B=2 --no-color
{ entry: 'x.ts', target: 'cjs', define: [ 'A=1', 'B=2' ], color: false, outDir: 'dist' }
```

The format string carries the name, the aliases, and whether a value is taken:

| Format                   | Means                                                       |
| ------------------------ | ----------------------------------------------------------- |
| `--verbose`              | a flag; `argv.verbose` is `true`/`false`, never `undefined` |
| `-v, --verbose`          | the same flag, with a short alias                           |
| `--target [name]`        | takes an **optional** value                                 |
| `--target <name>`        | takes a value **and the option itself is required**         |
| `--no-color`             | a negated flag; writes `false` to `color`                   |
| `--color` + `--no-color` | one destination, two options                                |

> [!IMPORTANT]
> `<value>` makes the **option** required, not just its value — this diverges
> from Commander and yargs. Use `[value]` for an optional option that takes a
> value.

### Option properties

| Property                          | Purpose                                                                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `type`                            | `'string'` (default), `'bool'`, `'int'`, `'number'`, `'date'`, `'json'`, `'count'`, `'yesno'`, `'auto'`                       |
| `default`                         | fills the destination when argv and `env` did not; strings are coerced to `type`                                              |
| `env`                             | environment variable(s) to fall back to, before `default`                                                                     |
| `choices`                         | allowed values, of the declared `type`; the format has to carry `<value>` or `[value]`, or it is refused                      |
| `complete`                        | suggests values for completion, on an option whose format carries a hint; see [Values from live data](#values-from-live-data) |
| `multiple`                        | repeated uses collect into an array                                                                                           |
| `required`                        | written out, wins over what `<>`/`[]` implied                                                                                 |
| `transform`                       | `(value, state) => newValue`, run on the raw value before type coercion; argv and `input` only                                |
| `desc`                            | what help prints; a function for a translated one, see [Translating](#translating)                                            |
| `group`                           | puts the option under its own `<group> options:` heading in help                                                              |
| `hidden`                          | keep it out of help; it still parses                                                                                          |
| `negate`                          | `false` opts a `no-`-named option out of being read as negation                                                               |
| `alias`, `format`, `name`, `hint` | override what the format string implied; `hint` renames the one it carries and cannot add one                                 |

Precedence for every option and argument is **argv → `env` → `default`**.
An `env` on a negated flag is read through the negation, as `--no-color=1` is:
`NO_COLOR=1` on `--no-color` is `color: false`.

Data types, coercion rules, negation, short groups (`-abc`, `-n5`), undeclared
options, and the terminator are all covered in
[docs/parser.md](docs/parser.md#data-types).

---

## Declaring arguments

Positionals are a list of format strings or objects.

```js
args: ['<entry>', '[rest...]'];
```

| Format                    | Means                                          |
| ------------------------- | ---------------------------------------------- |
| `name`                    | optional                                       |
| `<name>`                  | **required**                                   |
| `[name]`                  | optional, explicitly                           |
| `<name...>` / `[name...]` | variadic — collects every remaining positional |

> [!NOTE]
> A bare name is **optional** here; Commander treats it as required. Brackets
> are the only thing that decides it.

The object form takes `choices`, `default`, `desc`, `env`, `multiple`, `name`,
`required`, `transform`, and `type` — the same as an option.

```js
args: [{ name: 'env', choices: ['dev', 'prod'], default: 'dev' }, '[files...]'];
```

Unmatched positionals throw unless `settings.allowUnexpectedArguments` is set.
Matched or not, every positional is also pushed onto `state._`.

---

## Declaring commands

```js
commands: {
  build: {
    desc: 'Build the project',
    options: { '--minify': 'Minify the output' },
    args: ['<entry>'],
    commands: { clean: { run() {} } },   // nested, to any depth
    run({ argv, _, cmd, contexts }) {},
  },
}
```

A command's key is its name. The first bare label is the name and the rest are
aliases, a `!` prefix hides it, and the `alias` property adds names that work
without being listed:

```js
commands: {
  'build, b': { run() {} },            // `build`, aliased `b`, help says `build, b`
  '!secret': { run() {} },             // works, stays out of help
  remove: { alias: 'rm', run() {} },   // `rm` works, help says `remove`
}
```

### Options resolve across the whole chain

Nothing declares what a command inherits, because nothing has to. A child sees
every option its parents declared — `mycli -v build` and `mycli build -v` both
set `verbose`. Help reads the same chain and lists what is left under
`Global options`.

### A single-command app

A CLI with nothing to subcommand declares no `commands` at all. The schema **is**
the root command, so a `run` on it is what the app does, and the schema's own
`args` and `options` are that command's:

```js
await main({
  schema: {
    name: 'greet',
    desc: 'Say hello',
    args: [{ name: '[who]' }],
    options: { '-v, --verbose': 'Say more' },
    run({ argv }) {
      console.log(`hello ${argv.who ?? 'world'}`);
    },
  },
});
```

```
$ greet world
hello world
```

This is what `sigil new --layout single` scaffolds. Adding `commands` later does not
silence it: a `run` on the schema is what the app does when argv named no
command, whichever way round. What outranks it is `--help`, `--version`, and a
`default` command, which is an explicit declaration about a command of its own.

### The default command

Marked `default`, a command runs when argv named none — which is the other way
to write a single-command CLI, and the one to reach for when the command wants a
name, a help entry and arguments of its own:

```js
await main({
  schema: {
    name: 'bundle',
    commands: {
      build: {
        default: true,
        args: ['<entry>'],
        options: { '--minify': 'Minify' },
        run: ({ argv }) => console.log(argv.entry, argv.minify),
      },
    },
  },
});
```

```
$ bundle src/index.ts --minify
src/index.ts true
```

### Topic separator

A command path is spelled with spaces, and `topicSeparator: ':'` adds oclif's
spelling of the same path beside it:

```js
export default {
  topicSeparator: ':',
  commands: { db: { commands: { migrate: { run: () => {} } } } },
};
```

```
mycli db:migrate    mycli db migrate    mycli db:migrate up
```

All three work: it adds a spelling rather than choosing between two. A coloned
token is split only when **every** segment resolves as a command, so a value
that holds a colon is never eaten — `mycli fetch http://example.com` is left
alone, and so is `mycli db:bogus`. Only `' '` and `':'` are accepted. See
[docs/parser.md](docs/parser.md#topic-separator) for the full rule and the two
things it does not reach.

### Lazy loading

A command can be a path to a module, a directory tree of them, or a package
directory. Nothing is read until the command is matched.

```js
commands: {
  deploy: './commands/deploy.js',   // one module
  db: './commands/db',              // one command, subcommands inside it
}

commands: './commands'              // a directory *of* commands
```

A directory is a tree: a file is a command named after the file, a subdirectory
is a command named after the directory with the routes inside it as its
subcommands, and an `index` module is the directory's own command rather than
one called `index`, so a subdirectory called `index` is refused, and so is an alias of `index`. A name is taken literally: a file, directory or package name
that is empty, holds whitespace, a `,`, a `/` or a control or format character, or starts with `<`, `[`, `!` or
`@`, is refused rather than read as a name string, and a `commands.json` is how
a route is aliased or hidden. A scoped package, `@acme/deploy`, is the command
`deploy`.

Upgrading: a package whose manifest says `@acme/deploy` used to register as
`acme/deploy` and now registers as `deploy`, so `mycli acme/deploy` stops working
and `mycli deploy` starts. A route that was hidden or aliased by its file name -- `!x.js`,
`@x.js`, `my cmd.js` -- now stops the app at the level that holds it, `--help`
included, with a message naming the file. Rename it `x.js` and put
`{ "x": { "hidden": true } }` (or `"alias"`) in a `commands.json` beside it.

```
commands/
  build.js            →  mycli build
  config/
    index.js          →  mycli config
    set.js            →  mycli config set
  db/
    migrate/
      up.js           →  mycli db migrate up
```

Each level is read when something asks for it, so `mycli db migrate up` reads
three directories and imports one module however large the tree is.

```js
// commands/deploy.js
export default {
  desc: 'Deploy the app',
  options: { '--dry-run': 'Do not actually deploy' },
  run({ argv }) {
    console.log('dryRun =', argv.dryRun);
  },
};
```

A lazily loaded command appears in help by name alone until its module is read,
because its description lives in that module. `help <command>` does load it.

A `commands.json` beside the modules describes them without importing anything,
and is also the one place a walked command can get an alias or be the default —
a `name` or `alias` inside a module cannot route, since the module is read only
after argv has matched its file:

```json
{
  "build": { "desc": "Build the app", "alias": "b" },
  "db": { "desc": "Database tasks" },
  "serve": { "desc": "Run the server", "default": true }
}
```

Each key is a route's name, and each directory has its own file, so
`commands/db/commands.json` describes `db migrate`. It is a **description of the
walk, not a list of what exists**: the directory is still read, so a command with
no entry still works and simply lists without a description, and an entry naming
no command is ignored (and `sigil check` says so). An alias is held to what a
route's name is: one that is empty, holds whitespace, a `,` or a `/`, starts with
`<`, `[`, `!` or `@`, or holds a control or format character is refused naming
the alias, the route and the file, from source and from `sigil build` alike. Once a module is loaded, its
own `desc` is what stands. `sigil build` reads the same file and bakes it into
the executable, so an alias routes the same before and after a build;
`commands.jsonc` is read too. It replaces the schema's `routeInfo`, which is a
breaking change: `routeInfo` is gone, and one left on a schema is ignored.

`load` is `path` said as a function, for an app that has been bundled:

```js
commands: {
  build: { desc: 'Build the app', load: () => import('./commands/build.js') },
}
```

A bundled app has no file to `stat`, since its command modules are chunks the
bundler named — so `sigil build` emits `load` where the source tree had a
directory to walk, and the deferral survives bundling. Declare `path`, `load`
or `run`, never two of them: they are three answers to "what is this command"
and there is no right one to pick between.

A lazily declared command is a placeholder until it is matched, so nothing above
it knows what it really is until the module arrives. `subcommandLoaded` is where
it becomes knowable — it fires on whatever **declared** the subcommand, once that
subcommand has loaded:

```js
{
  hooks: {
    async subcommandLoaded({ cmd, parent }) {
      await cmd[Internal].options.add({ format: '--dry-run' });
    },
  },
  commands: { migrate: { load: () => import('./migrate.js') } },
}
```

The option is matchable on that same parse, so this is how a parent gives its
subcommands a flag it could not have declared for them in advance. Return a
command instead and it replaces the one that loaded. The schema is the root
command, so declaring the hook there covers every top-level command.

There is deliberately no hook around a command's _own_ load: a command has to be
loaded before anything of its own can fire, so its module body and its `init`
hook already are that moment.

### Command properties

| Property                      | Purpose                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `run`                         | `(state) => any`; the handler                                                                                           |
| `desc`                        | what help prints; a function for a translated one                                                                       |
| `args`, `options`, `commands` | as above                                                                                                                |
| `default`                     | dispatch when argv named no command                                                                                     |
| `alias`                       | extra names that stay out of help; one a route name could not be throws                                                 |
| `hidden`                      | keep it out of help                                                                                                     |
| `help`                        | a string that replaces the screen, or a renderer that receives the generated one                                        |
| `hooks`                       | `init`, `parse`, `help`, `afterRun`, `beforeError`, `subcommandLoaded`                                                  |
| `path`                        | a module to load the command from, resolved from the file that declared it                                              |
| `load`                        | that module as a function -- `() => import('./build.js')` -- for a bundled app                                          |
| `examples`                    | `{ label, text }` pairs for help                                                                                        |
| `readOnly`, `destructive`     | it changes nothing, or it may delete or overwrite something; not both                                                   |
| `idempotent`                  | running it again with the same input changes nothing more                                                               |
| `passthrough`                 | claim every token after its name, as `state.passthrough`; see below                                                     |
| `extensions`                  | programs to mount as subcommands, keyed by name; see [Mounting another program](#mounting-another-program-as-a-command) |

`readOnly`, `destructive` and `idempotent` say what running the command does,
for an agent or a person deciding whether to let it run. The parser enforces
none of them. They reach [`schema`](#describing-the-app-to-an-agent) as MCP's
`readOnlyHint`, `destructiveHint` and `idempotentHint`, and the reference page
for the command. Declare them in the command's module: `sigil build` carries
the module, and warns about one declared on a placeholder in the schema.

### The declaration types, from `@ttylabs/sigil`

A declaration is plain data and needs no type, and `command()` and `options()` give an
inline one its types. These are for the function or the constant that is written apart from
the declaration, where it has to say what it is:

| Type                   | What it is                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `CommandRunHandler`    | a `run`: `(state: ParseState<Argv>) => unknown`, which may return a promise                                        |
| `CommandLoader`        | a `load`: `() => Promise<unknown>`, whose result is read for a `default` as an imported module is                  |
| `CommandExample`       | one entry of `examples`, `{ label, text }`                                                                         |
| `OptionDeclarations`   | what `options` holds: format strings, each with a description, a thunk, an `Option` or `null`                      |
| `ArgDataType`          | an argument's `type`, the same names as `DataType`                                                                 |
| `Transformer`          | a `transform`: `(value, state) => unknown`; `Transformer<In>` types `value`, `any` by default                      |
| `DescThunk`            | a `desc` written as a function, `() => string`, which is resolved once the catalog is loaded                       |
| `AnyCommand`           | a `Command` of any instantiation, for what holds one without caring what it declared, as `commands` does           |
| `CompleteSource`       | a `complete`; it is handed a `CompleteContext` and returns `CompleteEntry`s, a string or `{ value, description }`  |
| `TopicSeparator`       | `topicSeparator`: `' '` or `':'`, and nothing else                                                                 |
| `ExtensionDeclaration` | one value of `extensions`: a path or a package name, or `{ path, desc, alias, hidden }`                            |
| `ExtensionKind`        | what a mounted one turned out to be: `'sigil'`, `'node'` or `'executable'`                                         |
| `MountedExtension`     | `{ kind, path }`, which a command that was mounted keeps under `Internal`                                          |
| `SkippedExtension`     | an extension that was declared and not mounted: its `name`, the `path` as declared, any `alias`es and the `reason` |

### A command that claims the rest of argv

A command that is a different program -- a script, an executable, another CLI
mounted as a command -- needs every token after its name untouched. Declare
`passthrough: true` and it gets them as `state.passthrough`:

```js
const schema = {
  commands: {
    tool: {
      desc: 'Run the tool',
      passthrough: true,
      run: ({ passthrough }) => spawnTool(passthrough),
    },
  },
  options: { '--quiet': 'Say less' },
};
```

`mycli --quiet tool --help -x` gives the app `--quiet` and the command
`['--help', '-x']`. After the name, `--help`, `--version` and `--quiet` do
nothing on the app, an option the app declared is not read, and an option nobody
declared is not an `Unknown option`. It is not an implicit `--`: nothing lands
in `state._` and `allowExtraArguments` is not asked. Tokens before the name are
the app's, and its required options are still checked. A command that is the
`default` of its parent was never named, so its `state.passthrough` is `[]`.

Help lists none of the app's options under such a command, and neither do the
generated reference pages: they cannot be given after the command name. They
can still be set before it, through the environment or a `default`, or through
the `input` of an MCP call. Under a `default` command, which is dispatched
without being named, help and the page add one sentence saying the app's options
still apply when it runs that way.

`passthrough` beside `args`, `options`, `commands` or `format` throws, as
`path` beside `run` does. Completion offers nothing after the name.

### Mounting another program as a command

`extensions` is an object of programs to mount, each one a subcommand under its
key. It is the one way to give an app a command that is somebody else's program
-- another sigil app, a script, a binary -- without writing a wrapper:

```js
import { main } from '@ttylabs/sigil';

await main({
  name: 'mycli',
  // where a relative path, and the search for a package name, start from
  baseDir: import.meta.dirname,
  extensions: {
    auth: '@acme/cli-auth', // a dependency, by name
    greeter: './tools/greeter', // a directory with a package.json
    lint: { path: './scripts/lint.mjs', desc: 'Lint everything' },
    search: '/usr/local/bin/ripgrep',
  },
});
```

What each one is, is read from disk and never imported to find out, so an app
run from source does not run its own entry while mounting:

| Kind         | Found as                                                           | Run as                                      |
| ------------ | ------------------------------------------------------------------ | ------------------------------------------- |
| `sigil`      | a package whose `package.json` has `"sigil": { "extension": "x" }` | in this process, as a lazily loaded command |
| `node`       | a `bin`, or a bare `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` or `.cts`  | `node <file> ...args`, with no shell        |
| `executable` | anything else                                                      | the file itself, with no shell              |

A `.cmd` or `.bat` is refused: Windows cannot start one without a shell, and a
shell reads the arguments again. A bare word is a **package name**, looked for in
`node_modules` (or `NODE_PATH`, or Yarn Plug'n'Play) and never on `PATH`: `extensions: { auth: '@acme/cli-auth' }` mounts an
installed dependency, and a program is given as a path, as `process.execPath` is.

**Set `baseDir: import.meta.dirname` when you name a package.** Without a `baseDir` the name is
looked for from the directory the app is **run** in, so an app run inside a cloned repository
runs whatever package of that name the repository holds. `sigil check`, `sigil build` and
`sigil package` warn about it. With a `baseDir` the package is the app's own dependency, and
`sigil build` bundles a sigil extension named this way.

A value is a path when it starts with `.`, `/`, `\` or `~`, is a drive letter, a UNC
path, a `file:` URL or a name ending in `.tgz` (but not a scoped package name, `@acme/x.tgz`), which is the rule `extensions install` reads a source by --
`./tools/greeter` is a path and `tools/greeter` is refused.

A `sigil` extension's module default-exports a schema (or a function or promise
of one), and what it declares -- `run`, `args`, `options`, `commands`, `desc`,
`hooks` -- becomes the mounted command. What belongs to a whole app does not
travel: `version`, `settings`, `completion`, `schema`, `quiet`, `locales` and the
`beforeParse` and `afterParse` hooks are dropped, as are the schema's `alias`,
`hidden` and `default`, which would let it rename itself or take over the host.
Its `formats` apply to it and its subcommands only.

Its strings are translated by its **own** `locales`, picked by the host's locale. The
host calls the function a module exports with `{ copy, locale }`; `sigil build` writes the
call that loads the catalog, and a module you write makes it with
`loadMountedCatalog(context, locales)` from `@ttylabs/sigil/i18n`. The host's catalog
never translates the extension, nor the extension's the host, where the extension carries
its own runtime.

A schema that is a **function** receives that same `{ copy, locale }` as its argument, so
`export default (context) => ({ ... })` can read the host's locale. It does when the host
loads the module from source and when the module was built, since the built module passes
on the context it was called with. The app's own bin has nothing mounting it and calls the
function with no argument, so write `context?.locale`. A schema that is an object has no
code to read it. An app that declares `locales` and a `sigil.shared` form is
warned about by `sigil build` and `sigil check`: a host that shares its runtime never loads
that catalog, so a sentence the host's own lacks stays in English.

A `node` or `executable` extension is a command that
[claims the rest of argv](#a-command-that-claims-the-rest-of-argv): it gets
every token after its name untouched, owns the terminal (`stdio` is inherited),
and its exit code is the app's. A signal that ends it ends the app the same way.
`SIGINT` is left to the child, which is in the same process group and has
already had it.

The key is the name, always. It is not the package's name and it is not the
loaded schema's: a package that renames itself does not move a command of your
app, which is the opposite of `commands`, where a key over a package registers
the package's own name. A list is refused, and so is a key that is not a plain
name (`'deploy, d'`, a space, a leading `!` or `@`), the way a route name is. A
value is a path or `{ path, desc, alias, hidden }`, with no `name`. A name an
app command already has, or any spelling of one, is **skipped** and the app
goes on; `help`, `completion` and `schema` are never mounted. A skipped one,
and one whose manifest cannot be read, is logged under `DEBUG=sigil:extensions`
and listed by `skippedExtensions(state)`. An extension that is broken **and
named in argv** fails that run with an `ExtensionError`, a message for the
person running it, and not before. A skipped one named where an `Unexpected
argument` would have been says why instead -- `The "deploy" extension cannot be
used: ...`, exit `1` -- and the [guide](docs/extensions.md#naming-one-that-is-not-there)
has what that covers and what it does not.

A relative path is resolved **when the app runs**, against `baseDir` when the
schema sets one and the working directory when it does not; a package name is looked
for from the same directory, through `node_modules` and every one above it. A build bakes
`commands` in and copies no extension, and `import.meta.dirname` is `dist/chunks/`
in a built app, so a path relative to it that works from source does not work
built: work the path out in the app, or use `installedExtensions()`.

The [Extensions guide](docs/extensions.md) covers all of this, and writing an
extension of your own.

`installedExtensions(dir)` reads what an installer wrote, one record per
extension at `<dir>/<mount>/extension.json`, and answers with the same object,
keyed by mount (`{}` when the directory is missing). So an app spreads it, and
what is written after the spread wins a name it shares:

```js
import { installedExtensions } from '@ttylabs/sigil/extensions';

await main({
  name: 'mycli',
  baseDir: import.meta.dirname,
  extensions: { ...installedExtensions(extensionsDir), greeter: './tools/greeter' },
});
```

It also holds when the app and the extension each bundle their own copy of
sigil: an object built by the other copy is refused with
[`SIGIL_FOREIGN_INTERNAL`](docs/errors.md#sigil_foreign_internal), and `--quiet`
is shared through the process rather than through either copy.

`demos/extensions/01-host.js` mounts one of each kind.

### Running one command from another

Two things an app wants from its own command tree, and both are one `main()`
call with a list of tokens:

|                |                                                        |
| -------------- | ------------------------------------------------------ |
| **re-routing** | this command decides another should handle the request |
| **executing**  | this command runs another as one step of its own work  |

```js
async run(state) {
  // executing: three commands as three steps of one piece of work
  for (const step of [['clean', '--force'], ['build', 'dist'], ['deploy', 'prod']]) {
    try {
      await main({ argv: step, schema: state.schema, settings: { errorHandler: false } });
    } catch (err) {
      throw new CLIError(`step \`${step.join(' ')}\` failed: ${err.message}`);
    }
  }
}
```

`state.schema` is the schema the parse used, so a command re-enters the parser
without closing over anything.

**The argv list is the interface, and that is deliberate.** It is the one path
that applies coercion, defaults, `env` fallback, `choices`, `transform`, the
hooks _and_ a lazy load — so what gets dispatched is what you would have typed,
and a value the schema refuses is refused here exactly as it would be from a
shell. You never touch `process.argv` and you never build a _string_; you build
a list of tokens and the parser does the rest.

Two things to know before composing them:

**`errorHandler: false` is what makes a nested call composable.** Left at the
default, a nested `main()` _renders_ the error, sets `process.exitCode` and
resolves `{ ok: false, error }` — so a step that does not read it looks like it
succeeded, the caller carries on, and the message is printed by the inner call
rather than by whoever knows what the step was for. A step whose answer is wanted
is the `value` of what a successful call resolves with: returning the nested call's
result from a command returns `{ ok, value }` as that command's value.

**And `catch` it**, which is what `errorHandler: false` is asking you to do: the
caller knows what the step was for and the outer handler does not. A `beforeError`
hook fires **once per error**, however many `main()` calls the error leaves
through: an error that escapes a nested `main()` is not reported to the same hook
again by the call around it, but still reaches the hooks of a _different_ schema.
Catching and throwing your own error is a new error, so it is reported again, once.
"The same hook" is the same _function_ and "the same error" the same _object_: a
schema that builds fresh hook functions for each call, and a thrown string, number
or other non-object, are reported again.

**A nested `main()` gives the locale back.** It loads its own schema's catalog
and renders in it, and when it returns -- normally, through a handled error or
through a rethrown one -- the locale that was in effect when it started is put
back, including one set with `setLocale()` or the `locale` option. "Nested" means
another `main()` is still running, wherever the call was made from. Anything that
changes the locale while the nested call runs is discarded, its own `setLocale()`
included, so await the nested call before setting one. A `main()` with nothing
else running leaves its locale in effect as before. Which locale two top-level
calls that overlap end on is unspecified.

**A nested dispatch does not inherit the outer invocation's root options.** They
are re-read from the argv you pass, so an outer `--verbose` is `false` inside
unless you forward it:

```js
const argv = state.argv.verbose === true ? ['--verbose', ...step] : step;
```

There is **no recursion guard**: two commands that re-route to each other are an
infinite loop, and nothing reports it. **A condition does not make a route
finite** — two commands that each route to the other on a condition that stays
true recurse exactly as an unconditional pair does. What makes a route finite is
that whatever it routes _to_ does no routing of its own; a tree where two of them
might route to each other needs a depth or a visited set, and that is the app's
to carry.

### Reading the command registry

A `run()` is handed `state.contexts` — the chain, innermost first, ending at the
root — and each command carries its registry under the exported `Internal`
symbol. That is what help reads, and what a command palette or a `did you mean`
would read:

```js
import { Internal } from '@ttylabs/sigil';

const root = state.contexts[state.contexts.length - 1];
const registry = root[Internal].commands;

[...registry.values()]; // every sibling
registry.find('b'); // → the `build` command; resolves aliases
registry.get('b'); // → undefined; the raw `Map.get`
registry.default; // the `default` command, if one is declared
```

A command in `state.contexts` is an `InternalCommand`, as `state.cmd` is, and a helper that
takes one types it so. What it keeps under `Internal` is an `InternalCommandBase`: its
`aliases`, its built `args` and its registries. The same key on an option holds an
`InternalOptionBase` and on an argument an `InternalArgumentBase`, each with the `dest` its
value is written to.

`values()` yields the commands themselves and `keys()` their canonical names, so
iterating needs no lookup at all. For a lookup, use **`find()`** for a name
anybody typed or wrote, and `get()` only for one already known to be canonical —
it is `Map.get`, so it misses an alias, and passing it a command rather than a
name misses too.

**Calling a command's `run()` off the registry is a trap**, and a quiet one: it
runs, it simply runs over the wrong values.

```js
const clean = registry.find('clean');

await clean.run(state); // (a)
await clean.run({ ...state, cmd: clean, argv: { force: true } }); // (b)
```

In **(a)** the sibling is handed _your_ values, so none of its own options exist
and it does not know which command it is. In **(b)** the value you asked for
arrives, the declared `default` never does, inherited options are gone, and
`choices` is never consulted. And for a **lazily loaded** command it is not
merely wrong but impossible — the registry holds a placeholder with **no `run`**
until a parse loads it, which filesystem routing makes the common case. What the
declaration itself gave is there, so a `{ path, desc }` has its `desc` on the
placeholder and that is what help shows before the module is read; it is `run`
that nothing but a load can supply.

`demos/parser/11-dispatch.js` prints all of it side by side.

---

## Settings

Settings can live on the schema, or be passed to `main()`:

```js
export default {
  name: 'mycli',
  settings: { allowUnknownOptions: false, helpExitCode: 2 },
};

await main({ schema, settings: { allowExtraArguments: true } });
```

**If the app is built, they have to be on the schema.** `sigil build` generates the
executable and calls `main({ schema })` itself, so it carries the schema across and
never sees the settings your own `main()` call passed -- `allowUnknownOptions: false`
refuses a typo from source and accepts it built, and a custom `errorHandler` goes
missing. `sigil build` and `sigil check` warn about a `main()` call in the root `dev.*`
runner (the file `sigil new` writes, which a build never bundles) whose argument is an
object literal with a `settings` key, naming the file and line and, where it can tell, what a
built app uses instead. A `main()` call inside the schema module is not warned about: that module is
bundled, so a command composing another app keeps the settings it passes. A call
elsewhere, or one whose argument is a variable or a spread (`main(opts)`,
`main({ ...opts })`), is not seen.

When both are given the two are merged key by key, and the `main()` call wins: a
flag beats the file. A key the call leaves out, or sets to `undefined`, is the
schema's. Neither object is written to, and a nested `main()` inherits nothing from
the one running it -- it has its own schema's settings and its own call's. The
pattern in [Running one command from another](#running-one-command-from-another)
passes `schema: state.schema`, though, so that nested call picks up the outer schema's
`settings` through the schema itself, `errorHandler` and `allowUnknownOptions`
included; pass a different schema to get different settings. `settings: null` is an
error, as `schema: null` is; leave the key out. Only
the keys in the table below land on `state.settings`.

| Setting                    | Default  | Effect                                                |
| -------------------------- | -------- | ----------------------------------------------------- |
| `allowExtraArguments`      | `false`  | permit arguments after `--`                           |
| `allowUnexpectedArguments` | `false`  | permit positionals no argument declared               |
| `allowUnknownOptions`      | `true`   | undeclared options produce values instead of erroring |
| `assertCwd`                | `true`   | fail early if the working directory is gone           |
| `crashes`                  | see text | what a crash prints: `'stack'`, or `'message'`        |
| `errorHandler`             | built-in | `false` rethrows; a function replaces it              |
| `featuresEnv`              | see text | the features list variable, or `false`                |
| `helpExitCode`             | `0`      | the exit code after printing help                     |
| `suggestions`              | `true`   | offer the nearest command or option a typo missed     |

### "Did you mean"

An error about something that did not resolve offers the nearest thing that
would have, read off the registries the parse has already built:

```
$ mycli buidl
Error: Unexpected argument "buidl". Did you mean "build"?

$ mycli help buidl
Error: Unknown command "buidl". Did you mean "build"?
```

A mistyped command reaches `Unexpected argument` rather than `Unknown command`,
because commands resolve against the innermost context and an unmatched token
falls through to the positional arguments. `Unknown option` is offered too, where
`allowUnknownOptions: false` makes one an error at all.

It costs nothing until something is about to throw, and reads no files to do it.
Set `suggestions: false` where something other than a person parses the output.

---

## Features

A feature is a boolean the app declares, and a command, an option or an argument
that names it is **absent** until it is on: out of help, out of completion, out of
"did you mean", out of `schema`, and an error to type. It is how a half-built
command ships in a build and stays off for everyone until somebody turns it on.

```js
import { getFeature } from '@ttylabs/sigil';

export default {
  name: 'deployer',
  features: { newShip: { desc: 'The v2 pipeline' } },
  commands: {
    ship: { feature: 'newShip', run() {} },
    build: { run: () => console.log(getFeature('newShip') ? 'v2 build' : 'v1 build') },
  },
};
```

What decides one, highest first: the environment (`DEPLOYER_FEATURES=newShip`, named after
the app; `settings.featuresEnv` picks another variable or `false` for none), the config at
`features.newShip`, `main({ decideFeatures })`, then the declared `default`. `sigil build`
and `sigil package` can settle one for the life of a build, from `"features"` in `sigil.json`
or `--features`, and one settled off leaves no recognisable reference to itself in what they write.
[Feature flags](docs/features.md) is the full account: gating, what decides a feature,
`getFeature()`, `setFeature()`, `listFeatures()` and `useFeature()`, the types, and settling.

---

## Hooks

```js
import { main } from '@ttylabs/sigil';

await main({
  schema: {
    hooks: {
      beforeParse: (state) => {}, // before argv is walked
      afterParse: (state) => {}, // `state.argv` is written, nothing is validated yet
      afterRun: ({ cmd, result, ms }) => {}, // run() returned or threw
      beforeError: (err, ctx) => {},
    },
    commands: {
      build: {
        hooks: {
          init: ({ options, args, commands }) => {}, // when the command is built
          parse: ({ cmd, options }) => {}, // when argv matches it
          help: ({ sections, state }) => {}, // when its help is rendered
          afterRun: ({ cmd, result, ms }) => {},
          beforeError: (err, ctx) => {},
        },
        run() {},
      },
    },
  },
});
```

They fire in this order, for one `main()` call:

```
init (at build time) → beforeParse → parse (as each command matches) → afterParse
  → run → afterRun → beforeError
```

The two ends of that are conditional rather than part of every run.
`beforeError` fires only for a run that failed, so a successful one ends at
`afterRun`; and `afterRun` fires only for a command that **ran**, so a parse
that failed goes straight to `beforeError` with nothing before it.

A hook changes a command through the registries it is handed —
`await options.add({ format: '--x [v]' })`, `args.push('[entry]')`,
`await commands.add({ name: 'go', run() {} })` — each takes a declaration, and
builds it. They take effect immediately.

Each hook has a type, which is what to annotate a function of your own with. The object
under `hooks` on a command is `CommandHooks`. `init` and `parse` are a `CommandHook`, handed
a `CommandHookData`: the command's `InternalCommandBase`, with the `cmd` it is about beside it.
`help` is a `HelpHook`, handed `HelpHookData` -- the `sections` to add to, the command's
registries, the `cmd` and the `state` -- and `sections.add()` takes a `HelpSection`, a `title`
with the `options` and `args` under it, on a `HelpSections`. `afterRun` is an `AfterRunHook`
handed an `AfterRunHookData`, and `beforeError` a `BeforeErrorHook`. `beforeParse` and
`afterParse`, which only the schema has, are a `SchemaHook`: no argument, or the `ParseState`.

### `subcommandLoaded`

A `SubcommandLoadedHook` fires on the command that declared a subcommand, once that subcommand
has loaded, and is handed a `SubcommandLoadedHookData`: the `cmd` that loaded and the `parent`
that declared it. Returning nothing leaves the loaded command alone, which is how an edit in
place works; returning a command replaces it, the way `beforeError` replaces an error.
[docs/parser.md](docs/parser.md#the-subcommandloaded-hook) has the rest.

### `afterRun`

Fires once the matched command's `run()` has returned **or thrown**, innermost
command first and the schema last, before anything on the error path has
rendered. It is `finally` and `postrun` in one hook, because they are one
moment: a handle to close, a lock to release, a duration to report.

```js
hooks: {
  afterRun({ cmd, result, ms, state }) {
    if (!result.ok) {
      return report.failure(cmd.name, result.error, ms);
    }
    report.success(cmd.name, result.value, ms);
  },
}
```

`result` is a tagged union, so `ok` is what narrows it:

| field          | meaning                                                   |
| -------------- | --------------------------------------------------------- |
| `result.ok`    | `true` where `run()` returned, `false` where it threw     |
| `result.value` | what it returned, on `ok` -- `undefined` is a real answer |
| `result.error` | what it threw, on `!ok` -- anything at all can be thrown  |
| `ms`           | how long `run()` took, off `performance.now()`            |
| `cmd`          | the command that ran                                      |
| `state`        | the parse state it was handed                             |

**`result.value` is what `run()` returned**, as it returned it, and `main()` resolves
with the same `value` for a command that returned (a run can still resolve `ok: false`
where the hook saw `ok: true`, when what follows the command -- presenting its value in a
format, say -- failed) -- a command that returned nothing is `undefined` in both. (`main()`
used to substitute the parse state for it, which reported the framework's bookkeeping as
the command's answer.) `main()`'s own `error` can differ from a hook's, since a
`beforeError` hook may replace it in between and `main()` answers with what was rendered.

**It fires for a command that ran**, which is all it claims. A run answered by
`--help` or `--version`, one whose command has no `run`, and one whose parse
failed all have no result to hand over and fire nothing -- `beforeError` is the
hook for that last one.

**"Before `beforeError`" is about this `main()` call.** A command that runs
another with a nested `main()` has already let that call render its own error by
the time it returns, so the sequence a composition sees is the inner call's
`afterRun` and `beforeError`, then the outer call's. Which is each call's own
error path rather than something this ordering could reach.

**It cannot recover.** Whatever it returns is ignored and the `result` it is
handed is frozen, so a failed run stays failed and the error still reports.
`oclif`'s `catch` is a recovery hook; this is a reporting one. A hook that could
turn a failure into a success would have to answer what `main()` returns, what
the exit code is, and whether the error was ever an error -- which is
`beforeError`'s own refusal to allow suppression, one step along.

What the freeze refuses is what the framework is the author of: which case the
result is in, which value or error it holds, and the duration. It does **not**
seal the insides of your own objects -- `result.value` is the object your
command returned and `result.error` is an error a `beforeError` hook may
already mutate -- so a hook that wants to annotate either still can, and a hook
that installs a `beforeError` reaches what is rendered exactly as declaring one
would. Nothing there is a way round the refusal; it is the app's own channels,
reachable from one hook more.

**A hook that throws is reported and skipped.** The next hook still runs, the
result is unchanged, and what it threw goes to `DEBUG=sigil:run`: a failed
cleanup must not cost the user the error they actually needed.

`DEBUG=sigil` prints the pair, which is the timing a command's own body never
had:

```
[2026-01-01T00:00:00.000Z] sigil Executing command "build"
[2026-01-01T00:00:00.000Z] sigil Command "build" returned after 41.028ms
```

There is no `catch`-as-recovery hook, and that is a decision rather than a gap.
See `AGENTS.md`.

**Telemetry** is this hook on the schema, with `beforeError` for the runs that
never reached a command. **[docs/telemetry.md](docs/telemetry.md)** builds it:
asking first and honouring `DO_NOT_TRACK`, sending from a detached process so no
run waits on the network, and keeping everything the user typed out of the event.

### `beforeError`

Fires for every throw site, innermost command first and the schema last, before
the error is rendered -- and after `afterRun` where a command ran, which is not
every throw site: a parse that failed reaches this hook and no `afterRun`. A
hook may **replace** the error but never suppress it: return nothing to leave it alone, return a value to make that
value the error.

```js
hooks: {
  beforeError: (err) =>
    err.code === 'ENOENT' ? new CLIError('Run `mycli init` first') : undefined,
}
```

Each hook is **one function**, not a list. Two things that both want to happen
go in one hook, or wrap the one that is there:

```js
const previous = cmd.hooks.parse;
cmd.hooks.parse = async (data) => {
  await previous?.(data);
  // ...and yours
};
```

---

## Output formats

A command **returns data**. A serializer **presents it**. So nothing in a
command branches on whether JSON was asked for, which is the one thing a
`--json` flag usually costs: an `if (json) … else …` with two code paths that
drift apart.

```js
import { command } from '@ttylabs/sigil';

command({
  format: true,
  run: () => ({ items: ['a', 'b'] }),
});
```

```sh
mycli list                    # whatever the command drew
mycli list --json             # the return value, as JSON, on stdout
mycli list --format yaml      # ...or as anything the app registered
```

### It is per command, and that is the point

`--format` exists exactly where a command declared `format`, and nowhere else. A
full-screen dashboard has no data to serialize, so a `--format` on it would be an
option that parses and does nothing — which this framework treats as worse than
no option at all. `true` is every format the app provides; a list is the subset
this command can present.

```js
{
  format: true;
} // every format the schema provides
{
  format: ['json', 'csv'];
} // these two, and --format yaml is refused here
{
  format: false;
} // none, whatever an ancestor presents
{
  /* nothing */
} // no option of its own, inheriting an ancestor's
```

An ancestor's declaration resolves for its subcommands the way any option does,
and the **nearest** one governs: a `db` that declares `format: true` gives `db
list` the option, and a `db list` that declares `format: ['yaml']` presents only
that. Which holds wherever in the line the token sat, so `db --format json list`
and `db list --format json` are the same answer.

So `false` is how a subcommand declines that inheritance, which is the one thing
absence cannot say: the dashboard under a `db` that presents data presents none,
and `db dashboard --json` is refused rather than run and then complained about.

```sh
$ mycli db dashboard --json; echo "exit $?"
Error: The "dashboard" command presents no output formats, so "json" cannot be asked for.
exit 2
```

Refused rather than ignored, which is the same answer a name the command cannot
present already gets — presenting none is that question with the empty answer.
`Unknown option` would be a lie, because the option is declared by the ancestor,
resolves, and is on its help screen. Where no ancestor declared anything the two
spellings are indistinguishable, so absence is the one to write unless there is
an inheritance to decline.

On a command with no declaration of its own, `--format` is in no registry — so it
is on no help screen, in no generated reference and in no completion script. With
no ancestor that declared one either, there is no such option anywhere in the
chain, and what typing it anyway does is `allowUnknownOptions`' business rather
than this feature's: on by default it is swallowed and nothing is serialized, and
`settings: { allowUnknownOptions: false }` makes it `Unknown option "--format"`.

### `json` ships; everything else is the app's

`JSON.stringify` is free, so `json` is built in and the framework still has zero
dependencies. `yaml`, `xml`, `csv` and `tsv` are an app's to bring, which is the
same division the config stores draw — the framework ships the plumbing and the
one format that costs nothing, and an app that wants YAML brings the YAML library
it chose.

```js
import { stringify } from 'yaml';

export default {
  name: 'mycli',
  formats: { yaml: (value) => stringify(value) },
  commands: { list: { format: true, run: () => ({ items: [] }) } },
};
```

An entry named `json` replaces the built-in. `OutputFormat` is the type of one —
`(value: unknown) => string` — and a serializer is **synchronous**, which is
forced rather than chosen: `errorHandler()` is synchronous, and the serialized
error has to come out of the same selection the serialized result does. Returning
a promise is refused, naming it.

The built-in **refuses what JSON would silently change** rather than writing it.
Two of `JSON.stringify`'s three answers for a value it cannot hold are silent: a
function, a symbol or an `undefined` has its key dropped in an object and becomes
`null` in an array, and `NaN`, both infinities and every object JSON has no
mapping for — a `Map`, a `Set`, an `Error` — are rewritten as `null` or `{}`. So
a command returning a `Map` of results would have piped `{}` and said nothing.
Each is refused with the path. The refusal can only happen with JSON selected, so
it leaves the way every error does then, as the serialized error
([below](#errors-are-data-too)) on stderr with exit code 1, and its message
starts with the `SIGIL_OUTPUT_LOSSY` code:

```sh
$ mycli list --json; echo "exit $?"
{
  "error": {
    "message": "[SIGIL_OUTPUT_LOSSY] JSON has no mapping for Map, so it writes {} (at \"rows\")\nSee node_modules/@ttylabs/sigil/docs/errors.md#sigil_output_lossy",
    "name": "TypeError"
  }
}
exit 1
```

A class instance is written as its fields, a `Date` as its `toJSON`, a boxed
primitive as the primitive, an array as its elements, and `null` as `null` —
those are values JSON holds faithfully, so they are held. An app's own serializer
answers for its own format the same way.

What it does **not** catch is written down rather than implied, because each is
out of a replacer's reach: `-0` is written as `0`; a symbol-keyed or
non-enumerable property is dropped, which is the JavaScript convention for "not
part of the data"; an inherited property is dropped where the object has own ones
of its own; and an **invalid** `Date` is written as `null`, because
`Date.prototype.toJSON` has already turned it into one before anything here sees
it. An empty `Map` is refused and an empty typed array with it, which is the one
place the answer depends on the data: a `Map` is `{}` whether or not it has
entries, where a typed array with bytes in it is written as an object of indices.

### Control and bidi characters are escaped

`JSON.stringify` leaves `DEL`, the C1 controls and the bidi controls raw, and a
file name in a result can hold one: U+009B starts an escape sequence on some
terminals, and U+202E reverses the text drawn after it. The built-in `json`
writes U+007F to U+009F and U+061C, U+200E, U+200F, U+202A to U+202E and U+2066
to U+2069 as `\uXXXX` escapes, in keys as well as values, so what a program
parses is the same. Everything else stays as it is: a joined emoji prints whole,
and so do U+2028 and U+2029. An app's own serializer writes what it writes.

### Both spellings, and why

`--json` is sugar for `--format json`. Two spellings of one thing is something
this repository normally refuses, so the reason is written down rather than left
to look like a slip: `--json` is what everybody types and what every other tool
accepts. It is offered only where the command accepts `json`, and the last
spelling that named a format wins — so `--json --format yaml` is yaml and
`--format yaml --json` is json.

`--output` is deliberately not offered: `-o`/`--output` means an output _file_ in
gcc, curl, ffmpeg and most of what a user has ever typed. There is no short form
either, because unlike `-h`, `-v` and `-q` there is no consensus on one and `-f`
is `--force` far more often than `--format`.

### Errors are data too

A script that gets JSON on success and a rendered message on failure cannot be
scripted against. So the error leaves through the same selection, on stderr,
where an error always goes — and the exit code still carries the verdict.

```sh
$ mycli list --json; echo "exit $?"
{
  "error": {
    "message": "nothing to list",
    "name": "TypeError"
  }
}
exit 1
```

A usage error adds a `code`, which like `name` is not translated:
`{ "error": { "message": "Missing required options: --target", "name": "UsageError", "code": "missing-option" } }`
and exits `2`.

`name` is the half a script can branch on, and that is why it is there: a
**message is translated and a name is not**, so a script keyed on the message
breaks the moment `LANG` moves. It is present wherever the thrown value has one,
which is every `Error` there is; a thrown string has none. `exitCode` is absent
on purpose — the process already carries the verdict.

Which means **your serializer is handed both of a run's two answers**: the data
on success and that payload on failure. One written only for the data loses the
error without saying so — a CSV serializer reading `value.rows` gets a header row
and nothing under it. Check for `error` first, and `SerializedError` is the type
of what you find there:

```js
// `null` is a value the framework presents, so a bare `'error' in value` is a
// TypeError rather than a check
const isError = (value) => value !== null && typeof value === 'object' && 'error' in value;

// and one field, escaped the way RFC 4180 says: wrapped where it holds a comma,
// a quote or a line break, with its own quotes doubled. The interpolation this
// replaces is wrong in the direction that does not announce itself — a name
// holding a comma becomes two columns, so a row of two values parses as three
// and every consumer reads the wrong one
const csvCell = (text) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

const toCsv = (value) =>
  isError(value)
    ? // the message goes through the same escaping, because it is a field too —
      // and `JSON.stringify` is the *other* grammar: it writes `\"` where CSV
      // wants `""`
      `error\n${csvCell(value.error.message)}`
    : // and `value?.rows` for the same reason the guard above is not a bare
      // `in`: the serializer is handed whatever the command returned, `null`
      // included, so a header with nothing under it is the answer rather than a
      // throw from inside your own serializer
      ['name,size', ...(value?.rows ?? []).map((r) => `${csvCell(r.name)},${r.size}`)].join('\n');
```

Which is more than the shape, and deliberately: a serializer an app brings is the
app's to get right, and each of those mistakes is **silent** — the row still
writes, the error still writes, and a consumer reads a field that is not the one
that went in. `demos/parser/12-formats.js` ships the same two escaping helpers,
with a row named `charlie "big, loud"` to show them working.

One seam is worth knowing. A value that failed **on the way in** — `--port
eight` on an `int` — is reported as a plain message rather than as data, because
argv is still being read at that point and nothing has yet said which format was
asked for. Everything judged after the walk does serialize: a missing required
option, an unexpected argument, a value outside `choices`. Detecting the format
mid-walk would close half of it and is refused, because `--json --port x`
serializing while `--port x --json` did not is a rule nobody can reason about.

### Selecting a format implies quiet

A spinner interleaved with JSON on stdout is unusable, so asking for machine
output is asking for nothing else. `--format` records quiet process-wide for the
length of the run, which is the one fold every built-in already reads — so a
spinner the command built goes silent with nothing wired up.

### Where a command's own human form goes

The framework decides which presentation reaches the terminal for what **it**
draws. A command's own `process.stdout.write` is the command's, and stdout
belongs to the serializer once a format is selected — so a command that draws its
result as well as returning it has to say where the human form goes. Two honest
answers, and `demos/parser/12-formats.js` shows both:

```js
run({ format }) {
  // ask whether to *present* it. One answer, computed once, below
  if (format === undefined) {
    process.stdout.write(`${table(rows)}\n`);
  }
  return { rows };
}
```

```js
run() {
  // or put the human form on stderr, so both can be on screen at once and a
  // pipe still gets clean data. Which is the split `sigil check` makes
  process.stderr.write(`${table(rows)}\n`);
  return { rows };
}
```

Reading `state.format` is a question about **presentation**, not the two-answers
conditional this design deletes: the value is computed once either way. The
framework cannot make that choice for you, and the reason is measurable: it could
only suppress a command's stdout by patching `process.stdout.write`, which a
spawned child writing to the inherited fd walks straight past — so the
suppression would be partial, which is worse than none.

### What a format does not reach

`--help` still prints help, because help is the answer to the question and a
format is about how an answer is presented. `--version` still prints the version,
which is a question about the program rather than a command's answer. And
`argv.format` does not exist: the **name** is the parser's, so a command cannot
branch on _which_ format was asked for, which is the conditional this deletes.
Whether one was asked for is a different question and is `state.format`, nine
lines up.

A command that declares `format` and returns `undefined` is **refused**, naming
the command. Printing nothing leaves a script with empty stdout and exit zero, so
`jq` fails with "Unexpected end of input" and names nothing; printing `null`
claims the command's answer was `null`. `null` itself is a value JSON represents
and is presented.

## Help

`--help` and a `help` command are added to the root automatically, and only
where your app left room: declare `-h` as `--host` and you keep it, declare
`--help` yourself and you own it entirely. `schema.help: false` adds nothing.

A run that names no command gets the same screen, because a CLI that is all
subcommands has nothing to do without one. An app with a root `run` or a
`default` command has something to do and never sees it.

`schema.version` does the same for `-v, --version`:

```js
import { main } from '@ttylabs/sigil';

await main({
  schema: {
    name: 'mycli',
    version: () => JSON.parse(readFileSync(manifest, 'utf-8')).version,
    commands: './commands',
  },
});
```

A **function** is called only if `--version` is used, which is what an app
reading its own `package.json` wants — doing it eagerly is a file read on every
run, and in a bundle it is one that throws, since `../package.json` off
`import.meta.url` points wherever the bundle was written. `sigil build`
replaces it with the literal it read at build time. A plain string works too.

Leave `version` out and no flag is added. `--help` outranks it: being asked
what a program does and answering with a version string is not an answer.
Like `--help`, it is not held up by a required argument or option that argv did
not give: `mycli deploy --version` prints the version.

Help is context-sensitive — it describes the command argv actually reached:

```
$ mycli build --help
Usage: mycli build [options]

Build the project

Options:
  --target [name]  Output format (choices: esm, cjs)

Advanced options:
  --sourcemap        Emit source maps
  --tsconfig [path]  Config file

iOS options:
  --sdk [ver]         iOS SDK version
  --simulator [udid]  Simulator to run on

Global options:
  -v, --verbose  Print more output
  -h, --help     Show help for a command
```

`Advanced options` came from `group: 'Advanced'` on those two options.
`iOS options` came from a `help` hook, which is for options a command must
_describe_ without _parsing_:

```js
hooks: {
  help: ({ sections }) =>
    sections.add({
      title: 'iOS',
      options: { '--sdk [ver]': 'iOS SDK version', '--simulator [udid]': 'Simulator to run on' },
    }),
}
```

> [!IMPORTANT]
> Help wins over a **missing** required option or argument — `mycli build --help`
> answers what `build` needs instead of complaining it was not given. An
> **invalid** value still throws.

Writing your own screen for one command:

```js
{
  // a string replaces the screen outright
  help: 'Usage: mycli build <entry>\n\nSee https://example.com/docs',
}

{
  // a function receives the generated screen and adds to it
  help: ({ generated }) => `${generated}\n\nDocs: https://example.com/docs`,
}
```

The function is a `HelpRenderer`. It is handed a `HelpRenderContext` -- the `cmd`, the `generated`
screen and the `state` -- and returns a string to replace the screen, or anything else to leave
it alone. A parse that was asked for help sets `state.help` to a `HelpRequest`, which holds the
`contexts` it describes and `via`, how help was reached: `'option'`, `'command'` or `'empty'`.

---

## Shell completion

A `completion` command is added to the root, the same way `help` is. Run it with
no shell, on a terminal, and it installs one:

```
$ mycli completion
? Which shell? zsh
  It will write /Users/you/.local/share/completions/_mycli
  It will add a block to /Users/you/.zshrc

? Install zsh completion for mycli? yes
Wrote /Users/you/.local/share/completions/_mycli
Added a block to /Users/you/.zshrc

Then restart your shell.
```

Two questions and no more: a `select()` with what `$SHELL` named already
highlighted — so the detected answer is one Enter and the other shell is an
arrow key — and a `confirm()` over the plan. One confirm for two files, because
it is one install and the plan named both paths before asking. They draw on
**stderr**, because this command's stdout is the script.

This is the block it appends:

```zsh
# zsh completion for `mycli`, added by sigil.
if [[ -s '/Users/you/.local/share/completions/_mycli' ]]; then
  (( $+functions[compdef] )) || { autoload -Uz compinit && compinit }
  source '/Users/you/.local/share/completions/_mycli'
fi
# end of zsh completion for `mycli`.
```

Every line of it is doing something. The `-s` test keeps a script you have since
deleted — `npm rm -g mycli`, say — from being an error on every shell startup.
The `compdef` test is there because a sourced zsh completion registers with
`compdef`, which exists only once `compinit` has run, and whether anything has
run one is a question about your `.zshrc` that only your shell can answer: with a
framework there is often no `compinit` in that file at all, since Oh My Zsh runs
one from `oh-my-zsh.sh`. So the block asks at startup instead of guessing, and
does not run a second `compinit` where something already has. bash's block is
the same shape without that line, written in POSIX `sh` and guarded on
`BASH_VERSION`, because the file it lands in may be a `.profile` that `/bin/sh`
reads too.

It goes at the **end** of the file, which is where it has to be: `compdef` needs
`compinit` to have run already. That is also why the block is a `source` rather
than the `fpath=(...)` line earlier versions printed — that one has to run
_above_ `compinit`, so no append can place it, and one script serves both ways of
being loaded. Sourcing rather than autoloading costs 0.20 ms of shell startup per
installed app, measured in zsh 5.9.

On bash with `bash-completion` 2.8 or newer there is no block at all — the file
goes in its user directory and it loads it.

That is where a **new** install goes. Where one is already there, it is the one
that gets updated, whichever route it is on: the marker in a script's own header
is what finds it, so installing again after `bash-completion` appeared on the
machine updates the file you already have rather than writing a second one
somewhere else and leaving your `.bashrc` sourcing the first. `--uninstall`
reads it the same way, so it takes out the one that is there.

Re-running is a no-op that says so, and it reads the startup file to decide:

```
$ mycli completion
? Which shell? zsh
  /Users/you/.local/share/completions/_mycli is already up to date
  /Users/you/.zshrc already has the block

Nothing to do.
```

It does not ask there, because there is nothing to write in either file. The
script is replaced without ceremony when your app's commands change — it is
generated output, and the marker in its own header is how the installer knows one
of its own from a file you wrote. A file without the marker is one it will not
replace silently: it says whose it is, asks, and defaults to no.

`--uninstall` is the same thing backwards: it removes the script and cuts the
block out of your startup file, leaving it byte for byte what it was before the
install, the blank line included. It asks once, and never about a file that is
not its own.

### What it will not touch

What makes editing your startup file safe is that it only ever edits a block it
wrote. Both marker comments have to be there for it to recognise one, which is
what gives the block an extent — a count of lines would be a guess about which
version of sigil wrote it.

So a line **you** wrote is reported and left exactly where it is, in both
directions. A `.zshrc` that already names the script some other way is one it
adds nothing to:

```
$ mycli completion
? Which shell? zsh
  /Users/you/.local/share/completions/_mycli is already up to date
  /Users/you/.zshrc already names it

Nothing to do.
```

and on the way out it tells you rather than editing:

```
Removed /Users/you/.local/share/completions/_mycli

Remove the line naming /Users/you/.local/share/completions/_mycli from /Users/you/.zshrc yourself.
```

That includes the `fpath=(...)` line sigil itself used to print, so a machine set
up by an earlier version reads as already handled rather than getting a second
registration appended underneath a setup that works.

The write goes through the same atomic write the config stores use, which matters
most here: a `.zshrc` is the file people keep in a dotfiles repository, so its
path is very often a symlink — and that writes _through_ the link rather than
replacing it with a plain file.

### Printing it instead

Name the shell and it prints the script instead, which is the form to redirect
and is what `gh`, `kubectl`, `rustup` and `deno` all do:

```
$ mycli completion bash > ~/.local/share/completions/mycli.bash
$ echo 'source ~/.local/share/completions/mycli.bash' >> ~/.bashrc
```

```
# from zsh, where `fpath` is a real array -- in any other shell it is empty and
# the redirect lands on /_mycli
% mycli completion zsh > "${fpath[1]}/_mycli"
# or, from .zshrc after compinit, which needs no file at all:
% source <(mycli completion zsh)
```

The script's own header repeats every recipe, so the file tells you what to do
with it, and the installer writes to the paths that header names — one table,
three readers. `schema.completion: false` adds nothing, and an app that declares
its own `completion` keeps it.

With nobody to ask — a pipe, a CI job — it prints the recipes to stderr and
exits non-zero rather than installing, which is both halves of one promise:
installing into a home directory is not a thing to do unasked, and
`mycli completion > file` must not fill the file you wanted a script in.

### What it completes

Everything the schema already said, at every level of the tree:

| At                         | You get                                               |
| -------------------------- | ----------------------------------------------------- |
| `mycli <TAB>`              | the commands and the aliases help lists               |
| `mycli db <TAB>`           | `db`'s subcommands                                    |
| `mycli build --<TAB>`      | `build`'s options **and** everything above it         |
| `mycli build --mode <TAB>` | that option's `choices`                               |
| `mycli --yes <TAB>`        | `true`/`false` for a `bool`, `yes`/`no` for a `yesno` |
| `mycli completion <TAB>`   | the shells, because they are the argument's `choices` |

**Descriptions** come with them in zsh, which has a menu to put them in. bash's
`COMPREPLY` is a list of words and nothing else, so a description reaches the
screen in one of the two shells and is read off the same schema either way.

That `--yes` row is a `bool` that **takes a value** -- `'--yes [v]'`. A bare flag
takes nothing, so there is no value after it to complete and the next tab offers
the next thing on the line.

An **alias** in the name string is offered beside the name it belongs to, and
typing one still completes the right subtree: `remove, rm` means
`mycli rm --<TAB>` lists `remove`'s options. That is the one place this differs
from what a palette lists -- a palette shows one row per command, and a
completion menu is a list of tokens.

An alias in the `alias` property is **not** offered, which is the rule help
keeps: it is the name that works without being listed, and a completion menu is
a listing. It still resolves once typed, so `remove: { alias: 'del' }` leaves
`del` out of the menu and `mycli del --<TAB>` still lists `remove`'s options.

A `hidden` command is not offered, and neither is anything under it; nor is a
`hidden` option. `--help`, `--version`, `--quiet` and a command's own `--format`
and `--json` are, because they are things a user types.

Anything with no declared values falls back to your shell's own file
completion, which is what `--out <dir>` wants.

### The script is static, and what that costs

Every candidate is baked into the file, so a tab costs no process at all — the
alternative is a script that runs your app on every keypress, which measured at
33–38 ms for a small app and grows with the tree rather than with what is being
completed. What a script cannot do on its own is complete a
value your app would have to **compute**: a git branch, a running container, a
row in a database. That is what [`complete`](#values-from-live-data) is for, and
it and a mounted sigil extension are the places a tab runs your app.

Regenerate it when the commands, options or `choices` change. The command
imports every command module to read them, so generating a script runs whatever
your modules do at import time — once, when you install completion, rather than
on every tab. A mounted sigil extension is the exception: it is listed by name and
description and never imported, and below its name a tab runs your app to ask it, at every
level, the way a [`complete` source](#values-from-live-data) is asked. An extension that
cannot be loaded completes nothing, and a node program or an executable offers nothing below
its name. Print the script again after installing or removing an extension, since its name is
in the script; what is inside one never is.

### Values from live data

`choices` is a list read once, when the schema is built, so it cannot offer a
value that comes from the world. `complete` on an option or an argument is a
function that is called each time a completion is asked for, sync or async:

```js
args: [
  {
    name: '<instance>',
    complete: ({ typed, words, signal }) =>
      listInstances({ signal }).then((all) => all.map((i) => i.name)),
  },
],
```

It is handed `typed`, the value so far with its quoting taken off; `words`, the
words before it with the program's name left out, so a source can read an option
already typed; and a `signal` that aborts when the answer is no longer wanted.
There is no `argv`, because a line being typed has no parse. It returns an array:
what is neither a string nor `{ value, description }` is dropped, and so is a value
no shell could insert. It need not filter by `typed`, since the menu does.

A `description` is shown beside its value, in `commandRepl()`'s popup and in zsh's
menu, and left off in bash, which has nowhere to show one. It is never inserted.
A plain string is a value with nothing to say, so a source that returns strings is
unchanged:

```js
complete: async () => [
  'web-1',
  { value: 'db-1', description: 'us-east1-b  RUNNING' },
],
```

It **suggests and never validates**. A value it did not suggest is accepted as
usual, and a value outside `choices` is refused whatever it said. With both, what
the source says is narrowed to the choices, and when it fails the choices are
offered as they were before. Like `choices`, it belongs on an option whose format carries a hint, and `'--zone': { complete }` is refused.

A source that throws, rejects, returns something that is not an array or takes
longer than a second offers nothing, and the prompt carries on: the cause is
logged under `DEBUG=sigil:completion`. The second is for an async source -- one that
blocks the thread cannot be interrupted in the REPL, so make it async and let go
on `signal`. Both `commandRepl()`'s completer and a generated script ask it.

A script is static, so for a slot with a source it runs
`mycli completion --live=<the line typed so far>`, a hidden query that answers one
value per line. That is the one place a tab costs a process, and only at a command where a
positional or an option has a source, and inside a mounted sigil extension; every other slot is
the baked-in script it was.
What the app prints before its answer is ignored. If the app cannot
be run, or has not answered in three seconds -- its startup is slow, or a source
blocks the thread -- the script ends it and offers what it carries, which inside a mounted
extension is files. An answer with
nothing in it, or nothing that matches what was typed, is files, as it is for a
list of `choices` that matches nothing. A source that returns a very large list
should narrow it by `typed`: bash 3.2 takes about four seconds to filter 200,000
values. A script for an
app with no source and no mounted sigil extension never runs the app and is unchanged. An app with its own
`completion` command, or `completion: false`, gives no answer the script can read,
so its scripts fall back every time -- and it has no way to print one either: the
scripts come only from the built-in `completion` command, and `completionScript()`
is not exported. An app that replaces the command gives them up, so keep the
built-in one where users should have a script.

The query is a protocol between a script and the process it started, and it is
refused anywhere else: through a `commandLine()`, `runCommand()`, or a `main()`
that a command or a host started inside another one, it fails with a usage error
instead of writing to the real stdout and ending the process. So a bin
that starts a second `main()` inside its first, to forward argv to the app, gets
no live values: the script's query is refused and the script offers what it carries. A tab can be
interrupted with Ctrl-C in both shells, which ends the app at once, and the three
seconds bound the tab however deep the app's own processes run. zsh takes about
0.4 seconds over 20,000 values and the time grows faster than the list after that
(about four seconds at 100,000), which is one more reason for a source to narrow
by `typed`.

### Which shells

`bash` and `zsh`. bash is written for 3.2, which is what macOS ships, and needs
no `bash-completion` package. fish and PowerShell are not generated: a
completion script is quoted correctly or it is a shell injection, and neither
shell is installed where this was written, so either one would ship as a program
its author had never run.

### A default command

A `default` command is dispatched when argv names no command, so its own
arguments and options are typable at the level above it -- and they are offered
there. `mycli <TAB>` on a default `serve [dir]` offers `dir`'s choices beside the
commands, and `mycli --<TAB>` offers `serve`'s options beside the root's.

Where both declare one spelling, the **parent's** declaration is the one offered,
because that is the one that resolves: `mycli --mode <TAB>` takes the root's
choices and `mycli serve --mode <TAB>` takes `serve`'s. A `hidden` default
contributes nothing, which is `hidden` taken at its word.

### A required option does not stand in its way

`completion` is dispatched like any other command, but it answers out of the
schema and does no work a missing value could be missing from, so an app with a
**required** option still prints its script without one, as `--help`, `help` and
`--version` do:

```
$ rq completion bash        # prints the script, with no --token
```

Only a **missing** option or argument is let through. An option given no value, or
one whose value its type rejects, still throws, because that failed while argv was
being read, before there was a question to answer: `rq completion bash --token` is
`Missing value for option --token`.

### What it does not offer

A value your app would have to compute, which is the static script's own trade
above.

---

## Splitting a typed line

A REPL that runs commands through the parser has to turn `deploy --tag "release 1"`
into the argv a shell would have handed `main()`, and completing the word under
the cursor needs the same splitter run the other way. All three functions are on
the root entry, beside `main()`.

```js
import { quoteWord, splitWords, wordAt } from '@ttylabs/sigil';

const { words, open } = splitWords('deploy --tag "release 1" it\\ s');
words.map((w) => w.value); // ['deploy', '--tag', 'release 1', 'it s']
words[2]; // { value: 'release 1', start: 13, end: 24, quote: '"' }
open; // undefined: nothing is left open

splitWords('deploy "rel').open; // '"': the line ends inside a double quote
```

`splitWords(line)` returns a `Split`, `{ words, open }`, and `wordAt()` a `WordAt`. Each
word is a `Word` and carries `value`, which is
what a program would be handed, the `start` and `end` it was read from in the
line, and `quote`, the quote it opened with (`'`, `"` or `$'`), or `undefined`
for a bare word: a `WordQuote`, the type of the three. `open` is an `Unfinished` -- a
`WordQuote` the line ends inside, or `\` for a backslash with nothing after it -- and the last word holds what was typed of it. What to do
with an unfinished line is the caller's decision: an error, or a continuation
line. A plain argv is `words.map((w) => w.value)`.

`wordAt(line, cursor)` is the word being completed:

```js
const line = 'open "my fi';
const at = wordAt(line, line.length);
// { value: 'my fi', before: 'my fi', start: 5, end: 11, from: 6, quote: '"' }

const candidate = 'my file';
line.slice(0, at.from) + quoteWord(candidate, at.quote) + '"'; // open "my file"
```

`before` is the text up to the cursor, read the way a shell reads it, and is what
a candidate is matched against. A replacement runs from `from` to the cursor; text
after the cursor stays. When the cursor is inside the quote the word opened with,
`from` is just after it and `quote` names it, so the user's own quoting is kept.

`quoteWord(value, context)` is the inverse. With no `context` it returns a whole
word: `deploy` and `--tag=v1.2` come back as they are, and anything holding a
character outside letters, digits and `_@%+=:,./-` is single-quoted, the way
`bashQuote()` quotes. A control character, a format character such as a bidi
override or a zero-width joiner, and anything else a terminal would act on or a
reader could not see is written as `$'\xNN'` bytes and never raw. With a
`context` (what `wordAt()` reports as `quote`) it returns the text to put after
that quote, which it leaves **open**; add the closing quote when the completion
is final. `splitWords()` of the result gives back the value for any string.

The grammar is POSIX `sh` word splitting, the same on every platform, and
**nothing is expanded**. See [the parser reference](docs/parser.md#a-typed-line-split-like-a-shell-would).

---

## Describing the app to an agent

A `schema` command is added to the root, the same way `completion` is. It prints
every runnable command's input as JSON Schema, which is what an agent, an MCP
server or a tool definition reads to call your app without parsing its help:

```
$ mycli schema
{
  "commands": [
    {
      "description": "Migrate the database",
      "inputSchema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false,
        "properties": {
          "config": { "type": "string", "description": "Where the config is" },
          "dryRun": { "type": "boolean", "default": false },
          "target": { "type": "string" }
        },
        "required": ["target"],
        "type": "object"
      },
      "path": ["db", "migrate"]
    }
  ],
  "program": "mycli"
}
$ mycli schema db migrate     # that command, and anything under it
```

A property is named after the `argv` key `run()` reads, and a command's schema
holds the options of every command above it, since those reach it too. Naming a
command resolves it the way `help <command>` does, aliases, a `topicSeparator`
and the "did you mean" included, and a hidden command is printed when it is
named. A command with a `default` subcommand is left out, since naming it runs
the subcommand, which is listed under its own path, so `mycli schema db` prints
that one even when it is hidden. What the mapping says and leaves out is under
[`sigil/reference`](#sigilreference), and `sigil reference --json-schema` prints
the same document from the toolchain.

Under a `passthrough` command the schema keeps the options of the commands above it,
on purpose: "cannot be given after the name" is about where a token may stand in argv,
and an MCP call delivers `input` rather than tokens, so the call still sets them.

`schema.schema: false` adds nothing, and an app that declares its own `schema`
command, or an alias of that name, keeps it. A command resolves before a
positional value, so an app whose root reads one (`mycli <who>`) answers
`mycli schema` with this command, as it answers `mycli completion` and
`mycli help` with theirs; `schema: false` gives the word back.

With no `name` on the schema, the document names the program the way help's
usage line does: the script's own file name. A name that is more than one word,
or holds a control character, gets no `schema` command at all, since a document
that has to say what to type cannot say it.

---

## Translating

The English sentence is the key. There is nothing to invent and nothing to look
up:

```js
import { __, __n } from '@ttylabs/sigil/i18n';

throw new Error(__`Unknown option "${name}"`); // key: Unknown option "{0}"
__n(files.length, '{0} file changed', '{0} files changed'); // key: {0} file changed
```

A catalog is a flat JSON object keyed by those sentences, with `{0}`, `{1}` where
the values go. The slots are numbered rather than named because `${v}` hands the
tag the value and not the name — and numbered slots still **reorder**, which is
the whole reason interpolation beats concatenation:

```json
{
  "Unknown option \"{0}\"": "Unbekannte Option \"{0}\"",
  "Invalid value \"{0}\" for {1}": "Für {1} ist \"{0}\" ungültig",
  "{0} file changed": { "one": "{0} Datei geändert", "other": "{0} Dateien geändert" }
}
```

A plural entry is an object of CLDR categories, selected with
`Intl.PluralRules` — so Polish's four and Arabic's six work without a grammar
written for them. A plain string is taken too, for a language with one form for
every count.

A literal `{0}` in a string with values beside it is escaped `{{0}}`. With no
values it needs no escape.

### Declaring a locale

A locale is a loader on the schema, the shape `Command.load` already is:

```js
export default {
  name: 'mycli',
  locales: {
    de: () => import('./locales/de.json', { with: { type: 'json' } }),
    ja: () => import('./locales/ja.json', { with: { type: 'json' } }),
  },
};
```

A literal specifier inside a dynamic import is the one shape a bundler can see,
follow and split on, so `sigil build` gives each locale a chunk of its own: an
app shipping twelve ships twelve and loads one. A loader is a function and may
do anything, but this is the body to write — it costs about 0.1 ms, where
`node:fs` plus a read and a parse costs about 1.25 ms.

Leave `locales` out and nothing is loaded and no locale is resolved. **English
is not a catalog**: it is the literal already at the call site, so an app with no
translations reads nothing, calls nothing and constructs no `Intl`.

### Which locale

`AppOptions.locale`, then `SIGIL_LOCALE`, then `LC_ALL`, then `LC_MESSAGES`,
then `LANG`, then `Schema.defaultLocale`, then English. `C`, `POSIX` and absent
all mean English and read no catalog.

`defaultLocale` is the **bottom** of that chain, which is what makes it a
default rather than a second `AppOptions.locale`: it says what the app ships in,
and every environment variable still beats it. `sigil build` writes it from
`"locale"` in `sigil.json`, so an app configures it once:

```json
{ "locale": "de" }
```

The runtime cannot read that file — reading one at startup is what `locales`
being a map rather than a directory convention exists to avoid — so the build is
what carries it across, beside the version and the baked tree. An app that wants
its **unbundled** runs to match writes `defaultLocale` in its schema as well,
which is the same asymmetry `version` already has -- and a value the schema
states wins over `sigil.json`'s, built or not.

POSIX spellings are taken everywhere a tag is: `de_DE.UTF-8`, `pt_BR` and
`de_DE@euro` all resolve, which `Intl` itself refuses for all three. The
modifiers `@latin` and `@cyrillic` name a script and are read as one, so
`sr_RS@latin` is `sr-Latn-RS`; every other modifier is dropped. The fallback
chain truncates at `-`, so `de-DE` is served by a `de` catalog and `zh-Hans-CN`
by `zh-Hans` or `zh`.

A POSIX locale never spells a script, so before the bare language is tried the
tag's likely script is: `zh_TW.UTF-8` is served by a `zh-TW` catalog if there is
one, then by `zh-Hant`, and only then by `zh` — never by `zh-Hans`. What was
asked for always wins when it is registered, so `LANG=zh` with `zh` and
`zh-Hans` registered is served by `zh`. The likely form never changes the
language or swaps one region for another, so `pt-BR` with `pt` and `pt-PT`
registered is served by `pt`.

| Asked for     | Registered           | Served by |
| ------------- | -------------------- | --------- |
| `zh`          | `zh`, `zh-Hans`      | `zh`      |
| `zh-TW`       | `zh-Hant`, `zh`      | `zh-Hant` |
| `zh-TW`       | `zh-TW`, `zh-Hant`   | `zh-TW`   |
| `zh-TW`       | `zh`                 | `zh`      |
| `zh-CN`       | `zh-Hans`, `zh-Hant` | `zh-Hans` |
| `pt-BR`       | `pt`, `pt-PT`        | `pt`      |
| `sr_RS@latin` | `sr-Latn`, `sr`      | `sr-Latn` |
| `sr_RS`       | `sr-Latn`, `sr`      | `sr`      |

There is no `--locale` flag, and that is a refusal rather than an omission: a
parse can fail _before_ an option is read, so `mycli --porx --locale=de` throws
about `--porx` while argv is still being walked — and that message is exactly the
one that needed the locale. An app that wants a flag declares it and passes what
it read as `AppOptions.locale`.

### Changing it later

```js
import { setLocale } from '@ttylabs/sigil/i18n';

await setLocale(config.language); // after the app has read its config
```

Two calls that overlap end with the **later** one in effect, however long each
catalog takes to load; the earlier one resolves without changing anything, and
the locale in effect stays so until the later one's catalog arrives.

A string is translated **where it is built**, so a locale set here does not
reach one already rendered. In practice that means a parse error and `--help`
are always in the environment's locale, because both happen before a command
runs — which is the right answer rather than a gap: an app whose parse failed
never got to read its config.

### A description is a thunk

A `__` in the **schema's own object literal** is evaluated when that module is
imported, which is before `main()` is called at all — so a `desc` written as a
value there is always English, however well the app is translated. A `desc` may
be a **function** for exactly this, and it is resolved while the declaration is
initialized, which happens during the parse:

```js
import { __ } from '@ttylabs/sigil/i18n';

export default {
  name: 'mycli',
  desc: () => __`a tool for testing`,
  options: {
    '--where [w]': { desc: () => __`where to put it` },
  },
  args: [{ name: '<entry>', desc: () => __`the entry file` }],
};
```

The same shape `Schema.version` already takes, and for the same reason. It is
resolved **once**, not through a getter, so one declaration has one description
however many times help asks — a lazy one would answer differently after a
`setLocale()`.

An option's shorthand takes one too, since a string there _is_ a `desc`:

```js
options: { '--where [w]': () => __`where to put it` },
```

A **command module** may write either form: its own module is imported during
the parse, so a value there is translated too. The thunk is what lets `sigil
build` do both at once — it reads the key out of a `` desc: __`Build the app` ``
and emits `` () => __`Build the app` `` into the tree it bakes, so the command is
listed in root help **and** described in the user's language. Written as a value
it is still translated at run time, and `sigil build` reports it as computed and
lists the command by name alone.

### The prompts, and what a translated `confirm` accepts

The affordances translate like everything else — the key footer's descriptions
(`select`, `all`, `invert`, `confirm`, `submit`, `grab`, `drop`, `move`, `pick`,
`sort`) and its key names, the settled answers, `Choose at least one`, and the command
palette's own `Run a command`, `No commands match` and `(skip)` — and `confirm`
is the one with a twist, because its hint names the keys it reads. Translating the
hint on its own would give a prompt that displays `(J/n)` and ignores `j`.

So there is **one** catalog entry, `y/n`, and it is both:

```json
{ "y/n": "j/n" }
```

That draws `(J/n)` — the parens and the capital are the framework's, and the
capital follows `default` — and it accepts `j` for yes. A half may be a whole
word: `"ja/nein"` draws `(Ja/nein)` and the key is still `j`, because the key is
the half's first character.

Two rules worth knowing:

- **`y` and `n` keep working**, on top of whatever the entry named. A hint that
  names a subset is not a lie — `bool` accepts six spellings of true and no hint
  names them — and what gets refused is a hint naming something that does not
  work.
- **The entry wins where the two collide.** A romanized `"n/a"` makes `n` mean
  _yes_, as the reader was told, so English `n` is refused rather than giving one
  keypress both answers.

An entry that is not two halves naming two distinct keys is refused outright:
English stands, and `DEBUG=sigil:i18n` says so.

What does **not** move is `argv`. `--force=y` and `type: 'yesno'` accept
`y`/`yes`/`n`/`no` in every locale, because a value in a shell script must not
mean something different under another `LANG`. A keystroke at an interactive
prompt is the other case, which is why only the prompt's keys gain anything.

A footer's modifiers are keys, `ctrl-{0}`, `alt-{0}` and `shift-{0}`, and they
nest, so a German catalog writes `Strg+{0}` and `Alt+{0}` once each and the
multiline footer reads `Strg+d absenden` -- or `Strg+Alt+s absenden` for a
Ctrl-Alt submit key. The separator is the catalog's too. A letter on a key cap is
printed as it is, while the names that are words -- `enter`, `space`, `tab`,
`esc` -- are keys, because a footer prints them beside translated words.

### A missing translation

It renders the English sentence it was keyed on, silently. That is deliberate: a
partial catalog is the normal state of a translation, and a German build with
seven English messages in it is better than an English one — where printing
`[missing: …]` would replace a working message with a broken one, on the error
path, where the user is already being told something went wrong.

What is loud is the **build**. `sigil check` compares every declared key against
every catalog, both ways, so a key that falls back _forever_ is reported — and a
reworded English sentence shows up as one missing key and one orphan, which is
exactly the "this string changed" signal. `DEBUG=sigil:i18n` logs every miss at
run time.

`sigil check` says how many of sigil's own messages each catalog covers.

### What is not here

Number, date, currency and list formatting, and locale-aware sorting. Each
`Intl` constructor that needs ICU costs 4–7 ms in a cold process — a quarter of
a whole `--version` run — and the framework has no number to format: every
number in its own messages is a value the user typed, which has to be echoed
verbatim. `Invalid integer: 9007199254740993` must say that integer and not
`9.007.199.254.740.993`. An app that wants one constructs its own, lazily, and
pays the cost where it can see it.

Also not here: ICU MessageFormat or any mini-syntax, and right-to-left layout.

---

## Typed argv

`command()` and `options()` are identity functions that exist for the types.
Wrapping a command reads its format strings and gives `run` a narrow `argv`:

```ts
import { command, options } from '@ttylabs/sigil';

const global = options({
  '-v, --verbose': 'Say more',
  '--port [n]': { default: 8080, type: 'int' },
});

const build = command({
  options: { ...global, '--target [name]': { choices: ['esm', 'cjs'] } },
  args: ['<entry>', '[rest...]'],
  run({ argv }) {
    argv.entry; // string
    argv.rest; // string[] | undefined
    argv.target; // 'esm' | 'cjs' | undefined
    argv.verbose; // boolean
    argv.port; // number
  },
});
```

Wrapping is optional and per command. A command declared as a bare object still
parses identically — it just keeps a wide `argv`.

A command is typed at its own `command()` call, and nothing there knows where in
the tree it will be mounted, so **options inherited from a parent are not in its
types** even though they resolve at runtime. Spreading the group into the
command's own options — as above — is how you get them typed, at the cost of
shadowing the parent's and moving those rows out of `Global options`.

---

## Testing

`@ttylabs/sigil/testing` is how to test an app built with sigil, and the
**[Testing guide](docs/testing.md)** is where it is documented: what each helper
is for, the problem it solves, and recipes for a command's output and exit
code, an error, a prompt, and a full-screen app. Every example in it is run by
the repository's own suite.

- `runCommand()` runs a schema through the real `main()` and hands back the exit
  code, stdout, stderr, the parsed values and the error. Its `importModule`
  option, `(url) => import(url)`, lets vitest load a command that imports JSX.
- `runOnTerminal()` runs a program in a child process whose streams claim to be
  a terminal, because a test runner's streams are pipes. With `stdin: true` it
  types into the child and waits for what it draws.
- `createTestTerminal()`, with `KEYS`, `ctrl()`, `alt()` and `tick()`, is a
  terminal and a keyboard in-process, for driving a prompt or a full-screen app,
  and `frame()` paints an app's next frame now instead of waiting for it.
  `pressEscape()` presses a lone Escape and waits for the router to have decided
  it is one, and `settleKeys()` is that wait on its own.
- `resetEffects()` stops every effect the default scope still holds and returns how
  many it stopped, for an `afterEach()`: an effect a component or a helper made
  outlives its test and reports into the next. `0` means the test left nothing
  running. It is on the testing entry only.
- `Screen` and `screenStream()` replay what was written into a model of the
  screen, because a frame is a diff and its bytes do not say what is showing.
  `screen.mouse` is which mouse reporting modes the program has on
  (`{ buttons, motion, sgr }`), and all `false` once it has handed them back.

---

## Config files

`@ttylabs/sigil/config` presents **one merged view over an ordered stack of
layers**. `get()` reads the merged view; `set()` and `delete()` mutate one
layer, because a merged value has no single home to write to.

```js
import { createConfig, json, object } from '@ttylabs/sigil/config';
import { configHome } from '@ttylabs/sigil/paths';

const config = await createConfig({
  schema: {
    'server.port': { type: 'int', default: 8080, env: 'PORT' },
    'editor.theme': { type: 'string', choices: ['light', 'dark'] },
    plugins: { type: 'string', multiple: true, merge: 'concat' },
  },
  layers: [
    { name: 'system', readOnly: true, store: json('/etc/myapp/config.json') },
    { name: 'user', store: json(configHome('myapp', 'config.json')) },
    { name: 'runtime', store: object() },
  ],
});

config.get('server.port'); // 8080, unless a layer or PORT said otherwise
config.get('server'); // { port: 8080 } — the merged subtree
config.has('editor.theme'); // false where nothing configured it
config.set('editor.theme', 'dark'); // into 'runtime', the topmost writable layer
config.set('editor.theme', 'dark', 'runtime'); // or into a named one
config.push('plugins', 'mine');
config.delete('editor.theme');
await config.save(); // and `saveSync()` for an exit handler
```

`createConfigSync()` is the same thing without awaiting, which is the **read-in**
half of what an exit or signal handler needs — `saveSync()` above is the write-out
half, and neither can await. Every accessor is synchronous either way: the layers
are read once, at construction, so `get()` is a lookup in an object already in
memory rather than a promise per read.

`set()` mutates a layer in memory and `save()` persists it. **An app that sets
and exits without saving loses the write** — `config.layers[n].dirty` is there
so an app that wants to warn can.

### Core does not load config, and does not accept one either

Nothing in `main()` or `parse()` calls any of this or takes one. **Options and
config settings are separate, and your app decides how to mix them** — an option
is something a user types for one run, and a config setting is something that
persists, so coupling them means every option wants a config key and every
config key wants an option. Neither is true.

The mixing is one line, in either of two spellings:

```js
// in run(), the explicit version
const port = argv.port ?? config.get('server.port');

// or at schema-build time, which gives argv → env → config through the chain
// that already exists
options: { '--port [n]': { type: 'int', default: config.get('server.port') } }
```

The second works because you load config before you build your schema. What
that gives up, plainly: there is no automatic "this option falls back to this
config key."

It also means there is no `--config` flag in your namespace, and no convention
for what it would be called — the ecosystem does not agree either (`--config` in
eslint, prettier, webpack, rollup and vite; `--config-file` in babel; a
_directory_ in docker; a path **or** a JSON blob in jest). Declare whichever one
your app wants and hand it in as a layer. A file and an inline blob are then not
a conflict at all but two layers, with the inline one on top for the same reason
argv beats the environment.

### The layers

Array order, bottom first, so **later layers win** — the last entry is on top.

A layer is a name, a store, and optionally `readOnly`:

| store           | what it is                                                                        |
| --------------- | --------------------------------------------------------------------------------- |
| `json(path)`    | a JSON file, read as JSONC: `//` and `/* */` comments and trailing commas         |
| `object(value)` | a value your app already has                                                      |
| `object()`      | the in-memory override layer: a run that overrides a setting for its own duration |

Both write. `json()` writes by **editing spans**, so a `save()` changes the
bytes it was asked to and nothing else; `object()` replaces the value it holds,
so a layer over one persists nothing.

A file that is not there reads as an empty layer, which is the ordinary state of
a config file. A file that holds nothing but whitespace reads the same way.
Every other reason a read can fail — a directory where a file was named, a
permission error — is reported.

`readOnly: true` says _this one is not mine to write_, which is a different
statement from a store that cannot be written at all. Both are real: an `/etc`
file your app reads and must not touch is the first, and a format with no writer
is the second. `isWritableStore(store)` is the type guard for the second.

Both are refusals a named mutator or a named `save()` reports, and `save()` with
no name skips a read-only layer rather than refusing it — because "save what
changed" over a stack that holds an `/etc` file is an ordinary thing to ask.

### There is no `.js` layer

Reading one cannot be done synchronously — `import()` is async and there is no
synchronous ESM loader — and one store kind like that forces the whole interface
to carry optional methods and every caller to branch on which half a store
speaks. So an **object layer** takes its place:

```js
const mod = await import('./app.config.js');

const config = await createConfig({
  schema,
  layers: [
    { name: 'defaults', store: object(mod.default) },
    { name: 'user', store: json(configHome('myapp', 'config.json')) },
  ],
});
```

Nothing is lost in capability, only in convenience — and what you gain is control
over _how_ your module is loaded: TypeScript, with arguments, conditionally, or
not at all. It also puts the ESM module cache where the only party that knows
whether it matters can see it: a `.js` layer could never be reloaded, because the
loader caches a module for the life of the process and a cache-busting query
string leaks one per reload. Re-import with a buster if you want to; that is your
leak and your decision.

### `apply()` is how a reload works

```js
config.apply('user', await readMyConfigAgain());
```

**Replace, not merge.** A merge _inside_ a layer would be a second merge
semantics sitting beside the cross-layer one, and the two would then have to
agree about depth and about arrays. Two objects that should merge are two
layers: the stack _is_ the merge.

It works on a read-only layer, because re-reading one is not writing it.

### Watching a config file

A long-running CLI — a dev server, a TUI, a watch mode — wants to know when its
config changed. `config.watch()` is that, in two forms:

```js
// one setting, which is almost always what "reload when config changes" means
const stop = config.watch('server.port', ({ previous, value }) => restart(value));

// or everything that moved
const stopAll = config.watch((changes) => {
  for (const { path, previous, value } of changes) {
    log(`${path}: ${previous} -> ${value}`);
  }
});
```

Each returns a disposer, safe to call more than once. The file watchers start
when the **first** handler registers and stop when the last one goes, so a
config nobody watches opens no file descriptor — and under `fs.watch` it is one
watcher per directory, so two layers in one directory share it. Under `poll` it
is one `watchFile` per file, because that is the whole of what polling has to do.

What a handler is handed is a **diff rather than the fact of a change**, which is
the half that makes this worth having over `fs.watch` plus a re-read of your own.
`config.get(change.path)` always equals `change.value`. And because the merge is
layered, a change in a lower-precedence layer that a higher one **shadows
publishes nothing** — which is the one thing a per-file watcher can never tell
you:

```js
// a system file and a user file, and the user's wins
config.watch('theme', ({ value }) => repaint(value));
// somebody edits the system file's `theme`: nothing fires, because nothing
// an app can see has changed
```

Every layer whose store reports a `source` the watcher can read as a file path
is watched. An **object layer** has no file, so it is not watched — and `apply()`
is how it participates in the diff, which makes `config.watch()` worth calling on
a config of nothing but object layers. A layer whose source is a **URL** is not
watched either, and says so through `onError`.

A **symlinked** config is watched through the link, because that is where the
writer writes: the directory watched is the real file's rather than the link's,
which is what makes a `stow`-style layout work. What that gives up is the link
itself being re-pointed while the app is running.

#### It survives an atomic write, which is the whole point

`fs.watch(file)` is the obvious implementation and it is a feature that works
until the first save and then stops, silently, for the life of the process. A
rename swaps the inode, so a watch registered on the path is watching a file
nothing will ever write to again — which is why an editor that saves atomically
is the known case that breaks `fs.watch`, and `save()` is one. Measured on
macOS over a real temp-plus-rename:

| what was watched             | first rename | second rename |
| ---------------------------- | ------------ | ------------- |
| the **file**                 | one event    | **nothing**   |
| the **directory** holding it | three events | three events  |

So the directory is watched and the event itself is never read — not
`eventType`, not `filename`, both of which differ by platform. Any event means
re-read and compare, which is what makes those differences stop mattering.

Four more things fall out of that, and each is a way a naive watcher fails:

- **A file that does not exist yet** is the ordinary case on a fresh install, and
  `fs.watch` on a missing path throws. So the watcher climbs to the deepest
  existing ancestor and re-targets downward as the directories appear.
- **One logical save is two to five events** — vim writes a backup, truncates and
  renames — so a reload per event reads a truncated file and clobbers a good
  config with nothing. Reloads are debounced (50ms), and more importantly
  **compared**: a reload that produces the value already held publishes nothing.
- **A read that fails mid-write is expected**, so it retries and only a failure
  that persists past another window is reported — with the last good value kept.
- **Your own `save()` fires the watcher**, and the compare handles it: the value
  read back is the one just written, so nothing is published. Which is better
  than suppressing events for a window after a write, because that also swallows
  somebody else's write that landed in the same window.

#### A reload overwrites an unsaved `set()`

**A reload is a reload.** An unsaved `delete()` is restored by one, so an unsaved
`set()` is overwritten by one — two rules there would mean a reloaded layer is
neither what the file says nor what you set. An app that wants its writes to
survive a reload calls `save()` first. The compare means the ordinary case never
arises, and when it does arise the change is dispatched, so an app holding
unsaved values is told.

#### Where a failure goes, and polling

```js
const config = await createConfig({
  layers: [...],
  watch: {
    debounce: 50, // how long to wait for a write to settle
    interval: 1000, // how often to stat, under `poll` and during a climb
    onError: (e) => myLog.error(e), // a handler that threw, or a read that kept failing
    poll: false, // stat instead of using filesystem events
  },
});
```

There is no default for `onError` that can be right — `console.error` from a
library corrupts a full-screen app's screen, and throwing from a timer callback
is an uncaught exception — so the floor is the `sigil:config` debug log, which is
silent unless somebody asked. **An app that watches config should pass
`onError`**, because a config file the user broke is exactly the thing they need
telling about.

`poll: true` is the answer for a **network filesystem or a container bind
mount**, where inotify does not propagate and `fs.watch` silently never fires —
works in dev, dead in Docker, nothing to point at. It is opt-in rather than
guessed at, because nothing in a process can tell a filesystem that will deliver
events from one that will not.

Two limits worth knowing, both named rather than guarded. A change that lands
between the config's own read and your `watch()` call is not delivered **on its
own** under `poll` or a custom source, because nothing was watching yet — it is
not lost, though: the next event diffs against the value the config is still
holding, so that earlier change arrives merged into the next publish. Under
`fs.watch` the watcher re-reads once, about 150ms after it starts, so the change
is published then (a layer holding an unsaved `set()` is left alone by that
read, where an event would overwrite it). And a filesystem event can be **dropped** —
measured at about 3% for a watcher written to immediately after it is created,
under heavy parallel load — which in the steady state costs latency and recovers
on the next write. During a climb it would be permanent, so while the watcher is
not on the directory it wants it re-checks every `interval`. (`interval` has two
jobs: that re-check under `fs.watch`, and how often the file is stat'd under
`poll`. A debounce `setTimeout` runs on every event, a one-shot re-read follows each `fs.watch` the source opens or closes, and under `poll` a
`watchFile` runs for as long as you are watching; all of them are unref'd, so
none holds the process open.)

#### A watcher of your own: `config.recheck()`

On macOS every `fs.watch` in an event loop (a worker thread has its own) is served by
one stream, which Node restarts whenever **any** watcher is added or closed, and an event that was in
flight under every other watcher at that moment is dropped — measured at about
-5 to +10 ms around the change, and never delivered late. The watcher re-reads
after the watches **it** opens and closes, so that is a delay rather than a
loss. One your app opens — a file-tree pane, a log tail, a dev reload, or another
`Config` — it cannot see, so tell it:

```js
const tail = fs.watch(logFile, onLog);
config.recheck(); // after the fs.watch() ...

tail.close();
config.recheck(); // ... and after the close()
```

`recheck()` schedules what the watcher's own restarts schedule, through the same
timer: one re-read of each watched layer, asked about 100ms after the last call and
read one debounce later, so calls close together are one read. It is the quiet kind of re-read — a layer holding an
unsaved `set()` keeps it, and a read that fails says nothing — and it does
nothing at all while nothing is being watched, under `poll: true` (a poll stats
the file on a timer and loses nothing to a restart) or over a custom `source`
without a `recheck()` of its own. **The limit, plainly:** it narrows the window
for watchers you tell it about and does nothing for ones you do not. Calls
that keep arriving closer than 100ms apart keep postponing the read, but never
past half a second from the first of them: it is read then, and the next call
starts a new wait. An app that
cannot accept a lost edit while it churns watchers it cannot name passes
`poll: true`.

A custom `source` takes part by carrying a `recheck()` property, a function that
does what it does after changing what it watches: `onEvent(true)` for each
listener, once, a moment from now.

### The schema

Config's own schema, declared by dotted path, in the parser's own type
vocabulary:

```js
{
  'server.port': { type: 'int', default: 8080, env: 'PORT' },
  'editor.theme': { type: 'string', choices: ['light', 'dark'] },
  plugins: { type: 'string', multiple: true, merge: 'concat' },
}
```

| property   | what it does                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `type`     | one of `auto`, `bool`, `date`, `int`, `json`, `number`, `string`, `yesno`. `string` when omitted     |
| `choices`  | the values it accepts, of its `type`; one the type cannot produce is refused when the schema is read |
| `default`  | what `get()` answers when no layer and no variable did                                               |
| `desc`     | a one-line description, for an app that lists its own settings                                       |
| `env`      | environment variables that fill it, tried in order                                                   |
| `merge`    | `'replace'` (the default) or `'concat'`                                                              |
| `multiple` | whether it holds a list                                                                              |

Both declarations mean the same thing by `int`, by `bool` and by a `choices`
list, because both go through the same `transformValue()` and `assertChoices()`
the parser uses. So a config setting and an option that happen to cover the same
thing cannot come to disagree about what `on` means.

What it does not give is nested object shapes, whole-subtree requiredness or
`oneOf`. For CLI config that is probably not missed, and saying so is better than
a half-built JSON Schema. A path the schema does not declare is readable and
untouched — a config file legitimately holds things your schema has nothing to
say about, so the schema is a partial typing over a free-form document.

### The one precedence chain

**A setting's environment variable, then the layers from last to first, then the
setting's `default`.**

The environment is on top because a variable is a statement about one run and a
file is a persistent one. The default is underneath everything because it is what
your app ships rather than what anybody configured. Both are materialized into
the merge, so `get('server')` holds a defaulted `server.port`.

A variable is read by the same rule an option's `env` is: `PORT=` is **unset**,
while `PORT=0` and `PORT=' '` are values, because only the empty string is falsy
among the values a variable can hold. A `multiple` setting's variable is wrapped
into a one-element list, because a variable can only hand over one value at a
time.

The file's own version of that rule: **a key absent and a key set to `null` are
both "not configured"; a key set to `""` is an empty string.** A `null` is
removed rather than kept, so writing `"theme": null` falls back to the layer
under it rather than shadowing it to `null`. `undefined` goes with it — no
text format can write one, and `config.set('x', argv.x)` with no `--x` is the
ordinary way an app reaches it, so `set()` of either removes the key from that
layer. Where that layer has nothing there it does nothing at all — it never
throws the way `delete()` does over a value that lives in a read-only layer, so
the ordinary spelling is safe over system defaults under a user file. A `null`
_inside_ an array is data and is kept.

### Values arrive already typed, and a string is still coerced

A JSON or YAML file hands back `true`, `8080` and `{...}` already typed, so
`transformValue()` — which turns a _string_ into a value — is the wrong function
for it. `checkValue(value, type)`, which the package keeps to itself, sits beside it and
reads the same vocabulary: a string goes straight to `transformValue()`, and anything else is validated
against the type.

Coercing the string is what makes a format with no scalar kind but a string work
at all, and it is what stops `--shake=off`, `SHAKE=off` and `"shake": "off"`
meaning three different things. The vocabulary is strict and symmetric, so
`"nope"` throws rather than becoming a setting nobody chose.

### Arrays

**Replace by default.** A user writing `exclude: [...]` in their own file means
"this is my list", not "append mine to whatever shipped". And `concat` has no
ordering or de-duplication story without further decisions, so defaulting to it
would import those decisions silently.

`merge: 'concat'` is opt-in per key and concatenates in stack order, bottom
first, without de-duplicating.

`push`, `pop`, `unshift` and `shift` exist because `get('x')` hands back a
_merged_ array: mutating it in place would be writing to a computed value rather
than to a store — and the merged view is frozen, so the attempt is loud rather
than silent.

```js
config.push('plugins', 'mine'); // into the topmost writable layer
config.push('plugins', 'mine', 'user'); // or a named one
config.pop('plugins'); // the value removed
```

They append to **that layer's** array rather than to the merged one. With
`merge: 'concat'` that reads as appending to the merged list; with the default
`replace` it appends to that layer's own list, which then replaces what is
underneath. Seeding from the merged value instead would copy a lower layer's
values into this one, after which a change to your defaults never reaches the
user again.

One value per call, so that every mutator has one shape — a path, maybe a value,
maybe a layer. A trailing layer name and a trailing string value cannot be told
apart.

A dotted path does not reach into a list: `get('items.0')` is `undefined`, and
`set('items.0', 9)` throws rather than writing an element — whichever layer the
list is in. Writing the element would mean copying the whole merged list into
your layer to change one entry, which is the seeding `push` refuses. Set the
whole list, or use the array methods.

### What `get()` hands back is frozen

It is a computed value you hold a live reference to, so mutating it would change
what a later `get()` answers while changing no layer. `structuredClone()` is how
to take a mutable copy.

Only the structure is frozen, and only the structure is copied on the way in: a
`Date`, a class instance, a `Map` and a function are carried by reference, which
is what lets an object layer hold a plugin.

### Deleting a value that lives in a read-only layer

An explicit `delete()` throws, and the message names the layer and both ways
out:

```
Cannot delete "editor.theme": it is set in <system defaults>, which is read-only.
  Set it in ~/.config/app/config.json to override the value, or
  remove it from /etc/app/config.json.
```

Not a tombstone. TOML cannot represent one, it is a new value concept every store
must support, and it needs a sentinel that can collide with a `null` the user
wrote. The useful half already works without it: `set()` on a writable layer
**shadows** a read-only value. What cannot be expressed is shadowing to _absent_.

`set(path, undefined)` and `set(path, null)` do not throw here: they remove what
the writable layer holds, and where it holds nothing they do nothing, because
"this layer does not configure it" is already true.

### Dotted paths and prototype pollution

`__proto__`, `constructor` and `prototype` are refused as path segments and as
keys anywhere in a document. A dotted path is a _string_, and a string can arrive
from a file in a repository somebody cloned — `set('__proto__.x', 1)` on a plain
object goes through `Object.prototype`'s own accessor and changes the target's
prototype rather than writing a property.

`JSON.parse` puts `__proto__` on an object as an own property rather than through
the accessor, so a file holding one is read without incident — and then the first
`Object.assign({}, config.get('x'))` triggers the setter. A file that holds one is
either a mistake or an attack, and in both cases your app should not start
quietly.

### Writing a file back without destroying it

```js
config.set('server.port', 9090);
config.push('plugins', 'mine');

await config.save(); // every layer that changed
await config.save('user'); // or one of them
config.saveSync(); // which is what an exit handler needs
```

`save()` answers with the layers it wrote, in stack order, and writes nothing
for a layer nothing touched. A write whose text comes out identical touches no
file at all, so the mtime a watcher is reading survives a save that changed
nothing.

**It edits spans rather than reprinting.** To change a value it replaces the
span that value occupies; to add a key it splices one in after the last. So a
comment, a trailing comma, your indentation style, your key order, your line
endings and a missing final newline all survive — not because each is handled
but because the bytes holding them are never rewritten:

```jsonc
// what this app is configured with
{
  "server": {
    "port": 9090, // not 80, which needs root
  },
}
```

That file went through a `set('server.port', 9090)` and `8080` is the only thing
in it that moved.

What it cannot keep is a comment nobody can attach to anything: delete the key a
comment sits above and the comment stays where it was, orphaned, because the
alternative is guessing which comments are about which key.

### The write is atomic, and it keeps what the file was

A temp file beside the target, flushed, and `rename()`d over it — so a crash
mid-write leaves the old file rather than half of either. The temp file goes in
the target's **own directory**, because `rename()` is only atomic within one
filesystem.

The target's permission bits are preserved, or a `600` config comes back `644`.
Its setuid, setgid and sticky bits are not, because re-creating one on a file
this just wrote is a privilege decision a config writer has no business making.
Under `sudo` the file is chowned to the target's own owner, or to the containing
directory's where the file is new — so `sudo mycli config set` does not leave a
root-owned config in somebody's home directory. Both are set on the open file
rather than on its path, so a link swapped in at the temporary name is not
followed. A config file that is **itself** a symlink is followed, as it is
without `sudo`: whoever controls that directory can have a `sudo` run write the
config over the file the link names. Under `sudo`, a save also fails with
`ESTALE`, writing nothing, where the directory is moved or re-linked while it is
being written. On Linux, where `/proc` is mounted, that save holds the directory
open, so what it writes and renames stays in the directory it took the owner
from whatever the path leads to meanwhile.

The directory is created if it is not there, with the same
parent-directory-owner rule.

### It re-reads before it writes

Each layer's store is read again and **your changes are applied over what it
finds**, so two invocations setting two _different_ keys both survive where a
blind write loses one of them. The paths you changed are what the store is told
are yours — every other key in the file is left exactly as the file has it, even
one another process wrote while the save was running.

The residual race is **last-writer-wins on the same key**, documented rather
than guarded: a lock is the only real fix, nothing has asked for one, and a
half-guard here would read as safety and not be.

A store you write to directly gets the same thing through `WriteOptions.paths`:

```ts
await store.write({ port: 9000 }, { paths: ['port'] });
```

Without it a write is total, which is the only thing `write(value)` can mean on
its own. `apply()` passes nothing for that reason — it replaces a layer rather
than merging into it, so the file is written wholesale.

What follows is worth knowing: a layer the save re-read may come back holding
keys it did not hold before, so `get()` can answer differently after a `save()`
than before it. That is the file being right about itself.

The layer is what **you** read plus what you changed, which is not quite the
bytes: the file is what the store read plus the same changes, so the two differ
for exactly the keys another process wrote in the window — `get('b')` can answer
`1` over a file that says `99`. Closing that needs a third read to re-stage from,
and a third read only moves the window; the next run is where the file is read
again.

### There is no `autoSave`

A `set()` that schedules a write is a `set()` that cannot say the write failed,
which is the silent-loss class every other decision here refuses. `set()` is
synchronous and a store's `write()` may not be, so the two cannot be one call.

What you get instead: a run that sets five keys writes once, and the
temp-plus-rename and the re-read are one operation rather than five.

### A write that would lose something refuses

The thing to guard is not comments, it is **loss** — key order, an anchor, an
indentation style, an XML attribute that was spelled as an attribute. Each is
silent in exactly the same way, and a guard that greps for comments protects
the one people notice and leaves the rest. So:

**A write either preserves everything it was not asked to change, or it names
what it would lose and refuses.**

```
Refusing to write user: comment:4, comment:11, anchor:22 (&defaults) would be lost.
  Pass lossy: true to write anyway, or use a store that can keep what is there.
```

It is asked of the **document** rather than of the store, which matters: a
reprinting store writing a file that has no comments in it loses nothing, and
refusing that write would be a guard firing on correct code. A span store
answers for free because it already parsed the file.

So the file stores in here never trip it — the guard is mostly for a store that
reprints, which a YAML or XML sibling is. `lossy` is per call and per layer and
deliberately never global:

```js
await config.save({ lossy: true }); // this call
layers: [{ name: 'generated', lossy: true, store: reprinting(path) }]; // this layer
```

`reprinting(path)` stands for a store that reprints — the two file stores in
here answer with no loss at all, so `lossy` on a `json()` layer is a flag
nothing ever reads.

Per layer is the legitimate case — this file is generated, so clobber it freely.
A global "allow clobbering" is set once in a scaffold and never thought about
again, which defeats it.

### A value JSON cannot hold is refused where it was written

```js
config.set('server.retries', Infinity);
// user cannot hold the value at "server.retries": JSON has no Infinity
```

`JSON.stringify` has three answers for a value it cannot represent and only one
is loud: it throws for a `BigInt`, answers `undefined` for a function or a
symbol, and **silently rewrites** `NaN` and `Infinity` as `null`, a `Map` or a
`Set` as `{}`, and a class instance as whatever its own enumerable keys happen
to be. The third is why `canRepresent()` exists.

A `Date` passes, and so does anything else with a `toJSON` — `JSON.stringify`
calls that first and never looks at the rest, so an object that said what it is
in JSON has said it.

### `.json` and `.jsonc` are read the same way

```js
json('config.json'); // comments and trailing commas: fine
json('config.jsonc'); // the same reader, the same answer
```

One reader rather than one per extension, so you never have to rename a config
file to put a comment in it. `tsconfig.json` is JSONC under a `.json` name and
so are VS Code's own settings: an extension is a file name rather than a
declaration about the bytes, and a config file is the file people most want to
annotate.

What that gives up is a `Comments are not allowed in ...` message naming the
line. It bought strictness nobody asked for — `json()` never _writes_ a comment,
so reading one strictly could only refuse a file every other tool accepts. If a
file has to stay strict JSON, the thing that says so is whatever consumes it.

### Writing your own store

`ConfigStore` is public API rather than an internal seam, which is why it is
drawn whole:

```ts
interface ConfigStore {
  readonly format: string;
  readonly source?: string;
  read(): Promise<ConfigDocument>;
  readSync(): ConfigDocument;
  canRepresent?(value: unknown, path: string): true | string;
}

interface WritableConfigStore extends ConfigStore {
  write(value: unknown, opts?: WriteOptions): Promise<void>;
  writeSync(value: unknown, opts?: WriteOptions): void;
}

interface ConfigDocument {
  value: unknown;
  wouldLose?: readonly Loss[];
}

interface Loss {
  kind: 'comment' | 'anchor' | 'formatting' | 'declaration' | (string & {});
  line?: number;
  detail?: string;
}

interface WriteOptions {
  lossy?: boolean;
  paths?: readonly string[];
}
```

A `write()` is handed the **whole** value the layer should hold rather than a
list of changes, which is what lets a store choose how to get there: the JSON
stores diff it against the bytes they already hold and splice, where a store
with no editing model reprints and says so through `wouldLose`.

`WriteOptions.paths` is what says which of that value is the caller's. A store
may ignore it and be total, which is a coarser answer rather than a wrong one —
and a store that honours it leaves every key the caller did not claim exactly as
it found it, which is the only way a `save()` can re-read the file and not revert
what another process wrote in the window. `WriteOptions` is in the fence above
for that reason: a store copied from it that stopped at `lossy` would have that
defect back.

`Loss.kind` is open rather than a closed union, because a format this package
has never heard of has trivia this package cannot enumerate.

Both read halves are **required**, and they are two real implementations over one
shared parse rather than one wrapping the other:

```ts
async read() { return this.#parse(await readFile(this.#path, 'utf8')); }
readSync()   { return this.#parse(readFileSync(this.#path, 'utf8')); }
```

A store that genuinely cannot do sync — a remote one — throws from `readSync()`
with its own message saying so. That is strictly better than an optional method:
the failure is localized to the store that has it and worded by the author who
knows why, and no caller branches.

A store has **two refusals and they are different shapes**. _Will not write_ is
the separate interface, so TypeScript enforces it and a type guard narrows.
_Cannot represent this value_ is `canRepresent()`, and it is synchronous because
`set()` is — so a value the format cannot hold is refused at the call that wrote
it rather than discovered by a `save()` in an exit handler. TOML and `null` is
the case it exists for.

For a store whose format follows `toJSON`, `resolveToJson(value, path, { json,
maxDepth })` asks every one in a value once and answers with `{ value }`, to be
checked and written, or `{ refusal }` for a cycle or a method that throws. The
`ResolveOptions` say whose calls to make: `json: true` as `JSON.stringify`
does, otherwise as `yaml` does, with no key. A stack overflow is thrown rather
than answered, one out of a `toJSON` included. The value in a `Resolved` is the
one handed over where nothing in it has a `toJSON`. A check that recurses goes
inside `answerWithinStack()`, which answers that a value too deep to walk is
nested too deeply, and `isStackOverflow()` says whether an error is that one.
`rewrite()` and `rewriteSync()` already name the file where a render runs out
of stack.
A store that finds a file too deeply nested to read throws what
`readTooDeeply()` answers, given the file's escaped path. `Config` refuses a
layer its own walks cannot finish in the same words, naming the layer where the
store has no file.

`wouldLose` is what this store could not carry through a write. It is **absent**
where nothing would be lost — the field is optional, so a store that edits spans
omits it even over a comment-rich file rather than answering `[]` — and populated
by one that reprints. So read it as `layer.wouldLose?.length`, not
`layer.wouldLose.length`. It reads back on `config.layers`, and `save()` is what
refuses over it.

### JSONC, and what it is not

`//` and `/* */` comments and trailing commas. The flavour `tsconfig.json` and
VS Code's settings are written in -- which is also why `json()` reads a `.json`
this way: those two are JSONC under a `.json` name.

Not JSON5: no single-quoted strings, no unquoted keys, no `+1`, no hex, no `NaN`.
Widening it would be inventing a dialect other tools cannot read.

It strips rather than parses — each comment and trailing comma is replaced with a
space, every newline is kept, and the result goes to `JSON.parse`. So the JSON
value grammar is the reference implementation's rather than a second one here,
and a parse error still points at the character it was about.

A `.json` holding a comment is _reported_ as a comment, naming the line, rather
than reaching `JSON.parse` as `Unexpected token /`.

---

## Extensions in a packaged app

A binary made with `sigil package` never contains its extensions: they are installed
beside it, on disk, like any other. What such a binary can mount from there depends
on the kind of extension, and on which runtime `sigil package` put inside it.

| Kind                | In a binary                                                                           |
| ------------------- | ------------------------------------------------------------------------------------- |
| A native executable | Supported, on both runtimes. It is spawned like anywhere else.                        |
| A Node.js program   | Supported, on both runtimes, if the machine has a `node` on its `PATH`.               |
| A sigil app         | Supported, on both runtimes: bundled with a literal path, otherwise loaded from disk. |

**A Node.js program is run by the `node` that `which('node', { excludeCwd: true })` finds, never by
`process.execPath`.** In a packaged binary `process.execPath` is the binary itself, so
spawning it with the program's path runs the app again rather than the program:
the path arrives as one more argument and, in the probe, the app answered `Unexpected argument` (an app with a root `run` would
run it instead). With no
`node` on the `PATH` `which()` answers `undefined`, which is a better thing to report
(that Node is needed) than the `ENOENT` a spawn raises. The `node` found is
whichever one the machine has, which need not be the version the binary embeds.

**Spawning needs nothing special from the runtime.** The child gets the terminal when it is
given `stdio: 'inherit'`, and its exit code and its signal come back from either runtime
exactly as they do outside a binary. A host that spawns synchronously, or
asynchronously with no `SIGINT` handler, is killed by the first Ctrl-C while the child is
still running: spawn asynchronously and hold a `SIGINT` handler while the child runs.
To pass a child's signal on, remove those handlers and signal yourself.

**A sigil app the app installs or computes is loaded from disk, by `importModule`.**

- **A Bun binary** uses `import()` as an unpackaged app does, a top-level `await` included.
- **A Node binary** cannot: on Node 25.9.0 and later `import()` of a file fails with
  `ERR_UNKNOWN_BUILTIN_MODULE`. In a Node single executable the default is
  `createRequire(process.execPath)(file)`, which loads ESM, CommonJS and TypeScript with
  their own imports. The module has to have **no top-level `await`**
  (`ERR_REQUIRE_ASYNC_MODULE`): an extension that has one is refused with a message naming
  the file, and `sigil build` writes one with none.

---

## What semver covers

From 1.0, a breaking change to anything below is a major release.

- **Every subpath in the package's `exports` map is covered, except `./internal/*`.**
  That is the root and each `@ttylabs/sigil/<name>` in the map, the per-component
  ones included; [Subpath modules](#subpath-modules) describes them. The names are the values it exports and
  the types its declarations export.
- **That includes every name a component copied by `sigil add` imports.** Copied code
  becomes the app's own code, so what it imports is the app's API too: such a name
  is never moved to `./internal/*` or unexported within a major.
  `sigil add` copies from `registry/` in this package, so what a component imports
  is the list.
- **That includes the names `sigil build` writes into an app.** The generated entry
  and the compiled templates import them from the app's own installed runtime, so
  they are a protocol between the two packages: `main`, `errorHandler` and
  `CLIError` from the root; `box` and `text` from `@ttylabs/sigil/element`; `__` and
  `loadMountedCatalog` from `@ttylabs/sigil/i18n`; and the template helpers
  `rootElement`, `applyProp`, `applyRef`, `applyText`, `appendValue`, `rawElement` and
  `runComponent` from `@ttylabs/sigil/template`. Changing the signature or the meaning
  of any of them is major for `@ttylabs/cli` as well, which declares the range of
  runtimes it writes code for.
- **`./internal/*` is for `@ttylabs/cli` only, and an app gets no promise there.** Under
  pnpm the toolchain runs on the app's copy of the runtime, so a change there still
  must not break an older toolchain within a major. That is why `internal/*` is kept
  small, and why no copied component may import it.
- **A type that is inferred may become more precise in a minor release.** A type the
  framework works out from a declaration, such as the type of `argv` for a schema, can
  narrow from a wide type to an exact one. Code that relied on the wide type can stop
  compiling, and that is not a breaking change.

What keeps it true is a test over the built package, `packages/cli/test/api-surface.test.ts`.
It fails when a public subpath exports a value that nothing documents: a name has to
appear as code in the part of this README or of a page of `docs/` that is about that
subpath, be imported by a copied component, or be on a short list of exceptions with the
reason. A name written under a different subpath does not count. The names that were already
exported when the test was written are on a second list, of names still to be decided, which
only shrinks, and is meant to be empty by 1.0. The test also fails when a built entry's
declarations and its runtime exports disagree, or when a copied component imports from
`internal/*`. A new export therefore costs a line of documentation, or a decision not to
export it.

**Types are covered the same way.** Renaming or removing an exported interface or type alias
breaks an app's type check as surely as removing a function breaks its run, so
`packages/cli/test/api-surface-types.test.ts` reads each entry's published `.d.mts` and asks
of every name it declares as a type what the test above asks of a value: documented for that
subpath, imported by a copied component (as a type, which is how a component imports one),
on a list of exceptions with the reason, or on a list of types still to be decided, which
only shrinks. A name that is both a type and a value is a value, and is asked about once.

---

## Subpath modules

Each is independently importable and has no dependencies.

### The layers under the renderer

sigil is built in layers, and every one under the renderer is public API: you can use any of
them without the ones above it.

| Layer                              | What it owns                                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| [`sigil/canvas`](#sigilcanvas)     | A grid of cells, a style for each, and the diff that writes only what changed to a terminal                                   |
| [`sigil/style`](#sigilstyle)       | Properties, selectors, stylesheets and the cascade; what a change restyles; colour depth, light and dark, and motion          |
| [`sigil/layout`](#sigillayout)     | The flexbox subset, over whole cells                                                                                          |
| [`sigil/element`](#sigilelement)   | The element tree, and the three passes that put it on a canvas: settle the styles, `arrange()` the boxes, `paint()` the cells |
| [`sigil/renderer`](#sigilrenderer) | The frame loop: signals, the owner tree, animation and input, around the passes above                                         |

A layer imports nothing above it. The canvas knows nothing about styles, so a program that only
wants to draw cells and have them diffed needs nothing else; the style layer matches a selector
against anything with a `type`, `classes` and `states` (a `StyleNode`), so a plain object works as
well as an element; and the element layer has no frame loop, so nothing redraws until you ask.
`@ttylabs/screenshot` is built on the canvas and style layers alone, and `sigil build` reads the
property table without drawing anything.

Use the highest layer that does the job: an app is `runApp()` or `render()`, and that is the whole
of this section for most of them. Go lower to do one layer's work by hand. This is every layer
except the frame loop, drawing once into the bottom of the scrollback:

```js
import { createInlineCanvas } from '@ttylabs/sigil/canvas';
import { arrange, box, createTree, paint, resolveStyles, text } from '@ttylabs/sigil/element';
import { Cascade, parseStylesheet, Restyler } from '@ttylabs/sigil/style';

const sheet = parseStylesheet(`
  .panel { border: round; padding: 0 1 }
  .title { color: cyan }
  .done { color: green }
`);

const root = box({ class: 'panel' }, text('sigil', { class: 'title' }));
const tree = createTree(root); // records what changes from here on
const restyler = new Restyler(new Cascade([sheet]));
const backend = createInlineCanvas({ height: 3, width: 20 });

const draw = () => {
  resolveStyles(root, restyler); // the cascade, written onto each element
  arrange(root, { height: backend.height, width: backend.width }); // the boxes
  backend.render((painter) => paint(root, painter)); // the cells, diffed onto the terminal
};

draw();
root.children[0].setProp('class', 'done'); // nothing redraws by itself...
for (const element of tree.take().classes) restyler.touchClasses(element); // ...the tree says what changed
draw(); // ...and a frame loop acts on it, here by hand
backend.done();
```

What the renderer adds to that is deciding **when** to draw: it settles only what the tree's marks
reach, coalesces frames, runs transitions and keyframes between them, and routes input. The pieces
it uses between layers (the settle steps, the animator, the hit test the input router runs) are
not exported, because calling one outside a frame loop has no meaning; `render()` is how a program
gets them. Everything a layer does export is covered by the same promise as the rest of the
package. The sections for [`sigil/canvas`](#sigilcanvas), [`sigil/style`](#sigilstyle) and
[`sigil/element`](#sigilelement) say what each is for.

### `sigil/ansi`

```js
import {
  ansi,
  createAnsi,
  strip,
  hasAnsi,
  hasIntroducer,
  stripWellFormed,
  supportsColor,
} from '@ttylabs/sigil/ansi';

ansi.bold.red('error'); // chainable, cached
ansi.hex('#ff8800')('warn');
ansi.bgRgb(0, 0, 255).white(' info ');
ansi.blue(`a ${ansi.red('b')} c`); // nesting restores the outer style

strip(ansi.bold.red('error')); // 'error'
hasAnsi('x'); // false
hasIntroducer('a\tb'); // false: strip() leaves it, and every slice of it, alone
stripWellFormed('caf\x9f rest', '?'); // 'caf? rest': strip() would answer 'caf'
stripWellFormed('\x9dquoted\x9c rest', '?', { c1: 'text' }); // '?quoted? rest'

ansi.level; // 0-3, detected from the terminal
const forced = createAnsi({ level: 3 });
```

Color support is detected from `TERM`, `COLORTERM`, `FORCE_COLOR`, `NO_COLOR`,
CI variables, and whether the stream is a TTY. `strip()` removes SGR, OSC, DCS,
and CSI sequences, not just colors. `CSI` is the single-byte form of `ESC [`,
the C1 character U+009B. `hasIntroducer()` asks whether a string
holds an `ESC` or a C1 character, which every sequence starts with: unlike
`hasAnsi()`, a `false` holds for every slice of the string too, which is what
code measuring a string piece by piece needs. `stripWellFormed(str, mark)` is
`strip()` for text a person wrote: it removes only a sequence that is whole -- a CSI with its
final byte, an OSC, DCS, SOS, PM or APC with its terminator, an `ESC` and the byte it
escapes -- and replaces a lone `ESC` or C1 character, or a sequence cut off before its end, with
`mark`, keeping the text after it. `strip()` reads a lone introducer the way a terminal does,
as the start of a sequence that never ends, and takes the rest of the string with it.
A C1 introducer that something later ends is still a whole sequence there, so Latin-1 text with
a pair of curly quotes (U+009D, U+009C) loses the words between them. `{ c1: 'text' }` reads
only the `ESC` form as a sequence and replaces every C1 character, U+0080 to U+009F, that is not inside one of those with
`mark`, so no C1 character takes text and an `ESC ]` string is closed by `BEL` or `ESC \`
alone. The default is unchanged.

`ansiMatcher()` is the pattern `strip()` removes, for code that has to find the
sequences rather than drop them -- to keep them out of a column count, or out of the
middle of a word it is cutting. It returns a new global `RegExp` each time, because
a `g` flag carries `lastIndex` and a shared one answers `test()` differently
depending on what ran before it.

```js
import { ansiMatcher } from '@ttylabs/sigil/ansi';

[...'\x1b[31merror\x1b[39m'.matchAll(ansiMatcher())].map((match) => match[0]);
// ['\x1b[31m', '\x1b[39m']
```

`hexChannels(digits)` is the hex reader `ansi.hex()` is built on, without the
`#` and without the throw: three or six hex digits in either case become
`[r, g, b]` on 0-255, with `abc` read as `aabbcc`, and anything else is
`undefined`. Four and eight digits are not hex here, since nothing in the
package has an alpha channel to put the fourth in. Whether a `#` is required,
whether the text is trimmed, and what to say when it is wrong are the caller's:
`ansi.hex()` takes the `#` or not, while a stylesheet colour requires it.

```js
import { hexChannels } from '@ttylabs/sigil/ansi';

hexChannels('5f87af'); // [95, 135, 175]
hexChannels('#5f87af'.slice(1)); // the same
hexChannels('f00'); // [255, 0, 0]
hexChannels('ff00'); // undefined
```

**Style names and the level.** The properties of a chain are the modifiers (`reset`, `bold`,
`dim`, `italic`, `underline`, `inverse`, `hidden`, `strikethrough`, `overline`), the eight
colors `black` to `white`, their `Bright` forms (`redBright`, with `gray` and `grey` for
`blackBright`), and a `bg` form of each of those (`bgRed`, `bgRedBright`, `bgGray`). `hex()`
and `bgHex()` take `#rgb` or `#rrggbb`, with or without the `#`, and throw
`Invalid hex color "zz"` for anything else. `ansi.level` is `0` for no sequences at all, `1`
for the basic 16 colors, `2` for the 256-color palette and `3` for truecolor. It is read
when text is rendered, so a color written at a level the terminal cannot show is downsampled
rather than written: `rgb(255, 0, 0)` is `ESC[38;2;255;0;0m` at level 3, `ESC[38;5;196m` at 2
and `ESC[91m` at 1, and at 0 the text comes back unchanged. Assigning a level overrides
detection, assigning `undefined` restores it, and any other value than 0 to 3 throws
`Invalid color level "7"; expected 0, 1, 2, or 3`. `ansi` is bound to `process.stdout`; for
output going to `process.stderr` build a styler of its own with `createAnsi({ stream })`.

`ESC` and `CSI` are the two introducer characters as strings: `ESC` is U+001B and `CSI` is
the single-byte C1 form of `ESC [`, U+009B. `supportsHyperlinks()` is `supportsColor()`'s
counterpart for OSC 8 links, and takes the same options. This module only detects: a link is
written by a `text()` element's `href` (see `sigil/element`) or by `markdown()`.
`FORCE_HYPERLINK` decides it
outright (`0` or `false` is no, anything else is yes); otherwise it is no for a stream that
is not a TTY, under `TERM=dumb`, inside tmux or screen and in CI, and yes only for a
terminal known to draw them, such as iTerm2 3.1 and later, WezTerm, Ghostty, kitty, Windows
Terminal, VS Code 1.72 and later, foot and the VTE family. An unknown terminal is a no.

```js
import { supportsHyperlinks } from '@ttylabs/sigil/ansi';

supportsHyperlinks({ env: { FORCE_HYPERLINK: '1' } }); // true
supportsHyperlinks({ env: { TERM_PROGRAM: 'ghostty' }, isTTY: true }); // true
supportsHyperlinks({ env: {}, isTTY: true }); // false: an unknown terminal
```

**The types.** `Styler` is what `ansi` and every link of a chain is: callable with the text
to style, with a method for each color that takes arguments (`hex()`, `rgb()`, `ansi256()` and
their `bg` forms) and a property for every `StyleName`, each of them another `Styler`; `Styles` is that map of
properties on its own. `StyleName` is the union of those names, `'bold' | 'red' |
'bgBlue' | ...`, for a function that takes a style by name and wants the compiler to check
it. `createAnsi()` takes `CreateAnsiOptions`, which is `ColorSupportOptions` -- `env`,
`isTTY`, `platform` and `stream`, the same four `supportsColor()` and `supportsHyperlinks()`
read, so a test can ask about a destination it does not have -- and a `level` to render at in
place of detecting one. `stripWellFormed()` takes `StripWellFormedOptions` as its third
argument, which is `{ c1?: 'sequence' | 'text' }`.

```ts
import {
  createAnsi,
  type CreateAnsiOptions,
  type StyleName,
  type Styler,
} from '@ttylabs/sigil/ansi';

const options: CreateAnsiOptions = { level: 1, stream: process.stderr };
const name: StyleName = 'bold';
const err: Styler = createAnsi(options)[name];
```

### `sigil/wrap`

```js
import { wrap, terminalWidth, DEFAULT_WIDTH, MAX_WIDTH } from '@ttylabs/sigil/wrap';

wrap('The quick brown fox jumps over the lazy dog and keeps on going', 24);
// The quick brown fox
// jumps over the lazy dog
// and keeps on going

wrap('one two three four five six', { width: 16, indent: '> ' });
// > one two three
// > four five six

terminalWidth(); // COLUMNS, then stream columns, then 80
terminalWidth({ env: { COLUMNS: '72' } }); // 72
```

`COLUMNS` is read first, since it is how a caller states a width the stream
cannot be asked for. The result is capped at `MAX_WIDTH` (100) — long lines are
harder to read than narrow ones — and `opts.max`, `opts.fallback`, `opts.env`,
and `opts.stream` each override a step. `opts.streamFirst` swaps the first two
for a stream that is a live terminal: its width is read before `COLUMNS`, which
is then only what is used when it reports none. `Terminal.width` does that for
a TTY, so an exported `COLUMNS` cannot freeze a full-screen app at a width the
window has since left.

**The types.** `wrap()` and `wrapRows()` take `WrapOptions`, or a bare width:
`{ width, indent, hangingIndent, hard, continued }`. `wrapRows()` answers with
`WrappedRows`, `{ rows, ends }`. `terminalWidth()` takes `TerminalWidthOptions`, which
is the `env`, `fallback`, `max`, `stream` and `streamFirst` described above.
`truncate()` takes `TruncateOptions`, `{ ascii?: boolean }`, as does `cutAt()`, which
answers with a `Cut`: `{ head, marker, tail }`, the columns kept from each end of a line and
what goes between them, for a caller that draws by cell and cannot hand `truncate()` a string.
`tokenize()` returns a list of `Token`, `{ text, type, width }`, and `createSgrState()` returns the
state the styling is kept in, an `SgrState`: `apply(sequence)`, `open()`, `close()`, `reset()`
and `active`.

Wrapping is ANSI-aware and grapheme-aware: a style open at a line break is
closed and reopened, so a background color never bleeds into the margin.

A few rules the options leave implicit. `indent` goes in front of every line and counts
against `width`; `hangingIndent` is added to every line after the first line of the output
(not of each paragraph), which is what a term and its wrapped definition need. A word too
long for a line is broken across lines unless `hard: false`, which lets it overflow a line of
its own. Newlines already in the text are kept and each line is wrapped on its own, a tab is
treated as one space, and trailing blanks are dropped from every line while leading ones are
kept as indentation. A width that is `NaN`, zero or negative holds nothing and gives `''`, and
`Infinity` wraps nothing.

```js
wrap('see /very/long/path/name/here ok', { width: 10, hard: false });
// see
// /very/long/path/name/here
// ok
wrap('term: some definition words here', { width: 14, hangingIndent: 2 });
// term: some
//   definition
//   words here
```

`isBreakSpace(text)` says where `wrap()` breaks, for code that lays out cells of
its own. A line breaks at U+0020 and a tab and nowhere else, so
a no-break, figure, narrow no-break or ideographic space belongs to the word beside
it:

```js
import { isBreakSpace } from '@ttylabs/sigil/wrap';

isBreakSpace(' '); // true
isBreakSpace('\u00a0'); // false
```

`wrapRows(text, opts)` is `wrap()` that also says where each row ended, for text
that arrives in pieces. It returns the rows, which join to what `wrap()` returns,
and `ends`: for each row, the offset where the next one's text begins, past the
blanks the break dropped. Every row but the last is final however much follows
it, so what is before its end can be dropped and the rest wrapped as the rest of
the same wrap, with `continued: true` and the styling the dropped text left in
effect put back in front:

```js
import { wrapRows } from '@ttylabs/sigil/wrap';

const { rows, ends } = wrapRows('aaa bbb ccc ddd', 7);
// rows: ['aaa bbb', 'ccc ddd']; ends: [8, 15]
// the rest is 'ccc ddd', from ends[0]
```

An end can be started again from, with two exceptions. A row after a newline is a
paragraph of its own: its leading blanks are indentation, so wrap it without
`continued` -- which is exact when there is no `hangingIndent` (apart from a
line of only blanks, or nothing, while a style is open, which comes out as the
style), and with one neither spelling is, so wrap the whole text or cut inside a paragraph. And a row
that begins with a sequence in the middle of a word can only be made by a
character wider than the room (`日` where there is one column), and starting there
reads the sequence as indentation. See `createStreamWrapper()`, from `sigil/components`, for the caller this
is written for.

`truncate(text, width, mode, { ascii })` cuts a line to a width and marks the cut with
`ELLIPSIS`, `…`, or with `ASCII_ELLIPSIS`, `...`, when `ascii` is set, for a component
drawing where `…` cannot be trusted. The three dots are kept back from the width the way
the one column of `…` is, so a width of three is the dots alone and a narrower one is
clipped. `mode` is where the mark goes -- `'ellipsis'` (the default), `'ellipsis-start'`,
`'ellipsis-middle'`, or `'clip'`, which cuts and marks nothing -- and the result is never
wider than `width`, though a wide character that would straddle the edge is dropped, so it
may be a column narrower.

```js
import { ASCII_ELLIPSIS, truncate } from '@ttylabs/sigil/wrap';

truncate('a long file name', 8); // 'a long …'
truncate('a long file name', 8, 'ellipsis', { ascii: true }); // 'a lon...'
ASCII_ELLIPSIS; // '...'
```

The pieces `wrap()` and `truncate()` are made of are exported for code that has to do the
same to styled text. `tokenize(text)` splits it into tokens that nothing may break
inside: a `sequence` takes no columns and has to survive whole, and a `cluster` is one
thing the terminal draws, of a known `width` and the smallest piece a line can be broken
between. Segmenting the raw text would count the `[`, `3`, `1` and `m` of a color as
characters, and stripping first would lose the styling the output is meant to keep.
`createSgrState()` and `isSgr()` are the other half, for putting the styling back after a
break. A state holds what a stream of SGR sequences leaves in effect -- one entry per
slot, because `ESC[31m` followed by `ESC[32m` leaves green and not both -- and
`isSgr(sequence)` says whether a sequence is one the state models, so that a caller
dropping text knows which sequences are safe to drop with it and which survive only by
being written out.

```js
import { createSgrState, isSgr, tokenize } from '@ttylabs/sigil/wrap';

tokenize('a\x1b[31m日');
// [{ text: 'a', type: 'cluster', width: 1 },
//  { text: '\x1b[31m', type: 'sequence', width: 0 },
//  { text: '日', type: 'cluster', width: 2 }]

const state = createSgrState();
for (const token of tokenize('\x1b[1m\x1b[31mhello')) {
  if (token.type === 'sequence' && isSgr(token.text)) state.apply(token.text);
}
state.open(); // '\x1b[1;31m': what the next line starts with
state.close(); // '\x1b[22;39m': what this one ends with
```

### `sigil/width`

```js
import { stringWidth, graphemes, graphemeWidth, unicodeVersion } from '@ttylabs/sigil/width';

stringWidth('日本語'); // 6  — East Asian Wide
stringWidth('á'); // 1  — combining mark
stringWidth('🇯🇵'); // 2  — regional indicator pair
stringWidth('👨‍👩‍👧‍👦'); // 2  — one ZWJ cluster
graphemes('á日🇯🇵'); // ['á', '日', '🇯🇵']
unicodeVersion; // '17.0.0'
```

`stringWidth()` strips escape sequences before measuring, so styled text measures as its
visible text, and it counts a tab and a newline as zero: they have an effect rather than a
width, so measure one line at a time and expand tabs first. `graphemeWidth(cluster)` measures
one cluster as `graphemes()` splits it, and pass it exactly one: a string of several is read as
a whole, so `'ab'` is 2 and a joiner and a pictograph anywhere in it make it an emoji. An emoji
cluster is two columns however many characters it holds; anything else is the sum of its parts,
so a spacing vowel sign takes a column of its own and `का` is two columns.

`charWidth(codePoint)` is the lookup under `stringWidth()`: how many columns one
code point takes on its own, 0, 1 or 2. It knows nothing about the cluster the code
point may belong to -- each part of a joined emoji measures by itself, and
`graphemeWidth()` is the one that sees the whole -- so measure text with
`stringWidth()` and reach for this only to classify a single code point, as a
terminal emulator does for each character it is written.

```js
import { charWidth } from '@ttylabs/sigil/width';

charWidth('e'.codePointAt(0)); // 1
charWidth('日'.codePointAt(0)); // 2
charWidth(0x0301); // 0: a combining acute accent
```

`maxOf(values, floor)` and `minOf(values, ceiling)` are the largest and the
smallest of a list of numbers, for a list of any length. `Math.max(...values)`
puts every element on the call stack, so past about 124,000 of them it throws
`RangeError: Maximum call stack size exceeded`; these walk the list instead. The
answer is exactly `Math.max(floor, ...values)` and `Math.min(ceiling, ...values)`,
`NaN` and an empty list included, and `floor` and `ceiling` default to
`-Infinity` and `Infinity`. Components that `sigil add` copies into an app
import both, so they are API like the rest of the subpath.

```js
import { maxOf, minOf, stringWidth } from '@ttylabs/sigil/width';

maxOf(
  lines.map((line) => stringWidth(line)),
  0
); // the widest line, or 0 for none
minOf(values); // Infinity for an empty list, as Math.min() is
```

### `sigil/element`

The element tree the components and the help screen are built from -- `box()`,
`text()`, `raw()` and `renderToString()`. Two of its functions are worth
reaching for on their own when you lay text out by hand: `toDisplayText(s)` is
what a `text` element will draw for a string, which is what to measure, since a
tab measures nothing and draws a space; and `toDisplayLine(s)` is the same on
one line, each line break a space, which is what a table cell or a prefix
beside a message wants -- a cell two lines tall pushes every row after it down
by one.

`renderToString(root, { width })` lays a tree out and reads it back as one string of styled
lines, joined by newlines with no trailing one; `renderToLines()` takes the same options and
answers with the array. It needs no terminal, so it is how to draw an element tree into a
log, a file or a test. `width` is required and `height` defaults to what the tree measures.
`colorLevel` defaults to truecolor, so pass `0` when writing to something that is not a
terminal, and `cascade` and `colorScheme` bring stylesheets and a light or dark background
(with none, only props and inheritance apply).

```js
import { box, renderToString, text } from '@ttylabs/sigil/element';

renderToString(box({ border: 'round' }, text('hi')), { colorLevel: 0, width: 8 });
// ╭──────╮
// │hi    │
// ╰──────╯
```

For a clipping box (`overflow: scroll`), `scrollRange(viewport)` is the largest `{ x, y }`
offset it may take, read off the arranged tree, so it is `{ x: 0, y: 0 }` until something has
been laid out. `scrollBy(viewport, dx, dy)` scrolls by a relative amount clamped to that range
and answers whether the offset moved. `scrollIntoView(element, { margin })` scrolls every
clipping ancestor until the element is on screen, keeping `margin` cells visible past it, and
answers whether anything scrolled right then; it reads where the element is from the last
arrange, so it also asks the frame to look again after the next layout.
`noSize()` is the `measure` of a `raw` element that takes no room of its own.
`finiteSize(size)` answers the size if it is finite and `undefined` if it is not, so a
component's default answers for `Infinity` and `NaN`.

`paragraph(runs, props?)` is one block of prose. A `text` wears one style, so
three of them in a row wrap as three boxes; a paragraph is a wrapping row of
words, and each word may carry its own class. A string in `runs` is an unstyled
run. A newline in a run is a break that stays where it was written.

`printable(s, keep?)` draws every control character in a string as `�` (U+FFFD)
instead. A `text` element drops one before it paints, so none reaches the
terminal either way -- but dropped, a file named `bad<ESC>[31mname` is drawn as
`bad[31mname`, which is not the name on disk. Each character is replaced by one,
so an offset into the result is the same offset into the original, which is what
a highlighter reads. The set is the one a `text` decides about: C0, `DEL` and
C1, all of which it drops but the newline and the tab. It also marks a short list
of invisible format characters, which a `text` draws as nothing, so two names
that differ only by one would look identical: the bidi controls (U+061C, U+200E,
U+200F, U+202A to U+202E, U+2066 to U+2069), the zero-width space and the no-break
marks (U+200B, U+2060, U+FEFF), the invisible operators (U+2061 to U+2064), the deprecated
format controls (U+206A to U+206F) and the unassigned U+2065, the soft hyphen (U+00AD), the Hangul
fillers U+3164 and U+FFA0, the interlinear annotation characters (U+FFF9 to U+FFFB) and the unassigned U+FFF0 to U+FFF8,
the Khmer inherent vowels (U+17B4, U+17B5), the musical beams, ties, slurs and phrases (U+1D173 to U+1D17A),
and the tag block (U+E0000 to U+E007F) with the unassigned code points around it (U+E0080 to
U+E00FF, U+E01F0 to U+E0FFF). The tag characters are left where they spell the England,
Scotland or Wales flag (a black flag, the tag letters `gbeng`, `gbsct` or `gbwls` and the cancel
tag), so those draw as they always did, and a made-up subdivision is marked. The braille blank
(U+2800) is left, since a file of braille art holds it for every empty cell. U+034F, U+115F and U+1160 are marked only
when nothing that draws shares their grapheme cluster, so they stay inside a letter or a Hangul
syllable. A character above U+FFFF takes two code units, so it is marked with two `�`.
The joiners U+200D and U+200C, which emoji sequences and Persian words need, the
variation selectors and U+180E are left alone, so an emoji or a Persian word
passes unchanged. `keep` names characters to leave alone, such as `'\n\t'` for a
file's contents, which a `text` lays out in lines and draws a tab of as a space.

```js
import { printable, text } from '@ttylabs/sigil/element';

printable('bad\u001b[31mname'); // 'bad�[31mname'
printable('one\ntwo\tthree', '\n'); // 'one\ntwo�three'
printable('file\u200B.txt'); // 'file�.txt', not the same name as 'file.txt'
text(printable(entry.name)); // a name, as it is on disk
```

A `raw` paints its own cells, and neither its paint nor its measure is
**tracked**: a signal either reads is not a reason to paint or measure again.
`trackedRaw(options, props)`, from `@ttylabs/sigil/renderer`, takes what `raw()` takes and repaints the
element whenever a signal its last paint read changes, and lays it out again
whenever a signal its measure read changes, with nothing to list twice and no
effect beside it. Build it in a component: the listening is let go with the owner
it was built under, which is what a `Show` closing or a `For` row leaving
disposes. A tracked paint or measure may not write a signal -- it is a derivation
of what it read.

```js
import { trackedRaw } from '@ttylabs/sigil/renderer';

// a component, so the owner it runs under lets the meter's listening go
function Meter(props) {
  return trackedRaw(
    {
      measure: () => ({ height: 1, width: 10 }),
      paint: (painter, at) => painter.text(at.x, at.y, '#'.repeat(props.level.get())),
    },
    { height: 1, width: 10 }
  );
}
```

A hook is a prop too. `onKey`, `onMouse`, `onPaste`, `onFocusChange`, `onScroll`,
`onResize` and `onLayout` can be given to `box()`, `text()` and `raw()` as well as
assigned afterwards -- `box({ onKey: (event) => ... })` -- and a template writes
them the same way. `HANDLER_PROPS` is the list, `isHandlerProp(name)` asks it,
`HandlerProp` is the name of one, `HandlerProps` is the object of them typed by
the fields they set, and `HandlerValue` is what any one may be (a function, or
`undefined` to clear it). `isReservedProp(name)` asks whether a name is one an
element takes that is not a style property: `class`, `href`, `id`, `key`, the focus
props and the hooks. `ElementPropsWithout<'onKey'>` is `ElementProps` with
some hooks pinned to `undefined`, which is the type of a built-in component's
`props` where the component sets that hook itself: a component refuses a handler
for a hook it owns, at run time as well as in the type, rather than replace it
without a word. `TextField` owns `onKey`, `onPaste`, `onFocusChange` and
`onResize`; `TextArea` `onKey`, `onMouse`, `onPaste` and `onFocusChange`; `ScrollBox` `onKey` and `onMouse`; `createPager` `onKey`;
`tabRowView` `onKey`, `onFocusChange` and `onResize`; `openModal` `onPaste`;
`showToast` `onMouse`; `attachTooltip` `onLayout`; `LineChart` with a `crosshair` `onKey`; `Dropdown` `onKey`, `onMouse`
and `onFocusChange`. Put a handler for those on an
element around the component -- except `onFocusChange`, which is told only to
the element whose own focus changed, so one around the component never hears
it; style on `:focus-within` there instead. A wrapper that forwards `props` types them as
`ElementPropsWithout<...>` with the same hooks: a value typed plain `ElementProps`
no longer fits, because it may carry a handler the component would replace.
`refuseOwnedHooks(who, props, hooks)` from
`@ttylabs/sigil/components/owned-hooks` is the check they share, for an ejected or a
hand-written component that spreads `props` into its host and sets a hook there.

`holdsControl(value)`, `controlFault(what, value)` and `refuseControl(what, value)`
from `@ttylabs/sigil/components/control-character` are the check every configured glyph shares: a
spinner frame, a progress bar's `filled` and `empty`, a page indicator's dots, an
outline marker, a toggle's state names and a text area's `gutter`. A control
character is `\p{Cc}`, and a glyph that holds one is refused where it is configured
rather than drawn one column short. Call it from a component of your own that
takes a glyph.

#### The tree, and the passes that draw it

This is the layer above [`sigil/style`](#sigilstyle) and [`sigil/layout`](#sigillayout) and
below the frame loop: see [The layers](#the-layers-under-the-renderer). An element is the one object each of them
reads, and four functions are the whole of putting a tree on a canvas by hand.

`createTree(root, onMark?)` wraps a root so that mutations are recorded, and returns a `Tree`:
its `root`, the `marks` of what has changed, and `take()`, which drains them. A frame does that
before it settles, so that a mutation made _while_ it is settling lands in the next set. The
marks are sets of elements -- `children`, `classes`, `layout`, `paint`, `props`, `removed`,
`scrolled` and `within` -- and `onMark` is called whenever one is added to, which is how a
frame loop learns it has work. An element that is not in a tree records nothing, so a subtree
built up before it is attached costs nothing, and the first frame is handed one root rather than
a mark for every `append()`.

`resolveStyles(root, restyler?)` runs the cascade over the tree and writes each element's
resolved style onto it, in document order, since a child inherits from its parent's _resolved_
style. It returns the `Restyler` so a caller can keep it for the next frame (see
[Restyling a tree](#restyling-a-tree-restyler)); with none given it builds one over no
stylesheets, which is props and inheritance and nothing matched, and is why
`box({ padding: '1' })` lays out padded with nobody having written a sheet.
`arrange(root, { width, height? })` runs the layout engine and writes each box back onto its
element, and `paint(root, painter)` walks the result in paint order (`z-index`, then document
order) and draws it through a canvas's `Painter`. `cellStyle(style)` is the one step between: the
cell style a resolved style paints with.

```js
import { createCanvas } from '@ttylabs/sigil/canvas';
import { arrange, box, createTree, paint, resolveStyles, text } from '@ttylabs/sigil/element';

const root = box({ border: 'round', padding: '0 1' }, text('hello'));
const tree = createTree(root);
resolveStyles(root);
arrange(root, { width: 11 });

const canvas = createCanvas({ width: 11, height: 3 });
canvas.paint((painter) => paint(root, painter));
canvas.toString(); // the box, drawn

root.children[0].setText('goodbye');
tree.take().layout.size; // 1: the text is marked, and taking the marks empties them
```

`arrange()` also takes two collectors a frame loop passes -- the elements to tell they were
resized, and the viewports that moved. A caller drawing once leaves them out.

#### The types

Each shape above is exported as a type.

- `ElementType` is the three host types an element is made as: `'box'`, `'text'` and `'raw'`.
  Everything else a template names, a component included, resolves to one of them.
- `PropValue` is what a style prop or an attribute may be set to: a `boolean`, a `number`, a
  `string` or `undefined`. `setProp()` takes one, and `element.props` holds them.
- `TextRun` is `{ text, class? }`, one run of a `paragraph()`: the words, and the class they wear.
  A bare string in `runs` is a run with no class.
- `WrappedText` is what `element.wrapped(width)` returns: the `lines` a text wraps to at that
  width, each line's display `widths`, and the `measurement` they add up to.
- `RawOptions` is what `raw()` takes before its props: `measure(availableWidth)` to say how big
  it is, `paint(painter, box, element)` to draw into the cells the layout gave it, and
  `drawsText`, which says whether those cells are text and so may be selected.
- The hooks an element carries are one function each, and each has a type. `ScrollHandler` is
  `onScroll`, `(viewport) => void`; `FocusChangeHandler` is `onFocusChange`,
  `(element, focused) => void`; `ResizeHandler` is `onResize` and `LayoutHandler` is `onLayout`,
  both `(element) => boolean`, where the boolean is whether the handler changed the tree -- `false`
  is what keeps a frame at one layout.
- `Marks` is what a `Tree` records between frames: eight sets of elements, by the question each
  one answers -- `classes`, `within`, `children`, `layout`, `paint`, `props`, `scrolled` and
  `removed`. `tree.marks` reads them and `tree.take()` returns them and empties them, as above. A `setText()` that every width a layout
  asked about measures the same is marked `paint` and not `layout`, and what `take()` returns for
  a tree nothing was marked on is one shared empty answer whose sets refuse `add()`: read it, do
  not write to it.
- `Placed` is `{ box, clip }`, where a viewport was before a layout moved it: the type of the
  `shifted` map that `arrange()` fills in.
- `RenderStringOptions` is what `renderToString()` and `renderToLines()` take: `width`, which is
  required, and the optional `height`, `cascade`, `colorLevel` and `colorScheme`.
- `ScrollIntoViewOptions` is `{ margin? }`, how many cells `scrollIntoView()` keeps visible past
  the element on every side.

### `sigil/template`

The `ui` tag: a template written as a tagged string, which builds the same element tree the JSX
frontend does and needs no build step. It is what `sigil new --tui --syntax ui` writes;
`--syntax` defaults to `jsx`.

```js
import { ui } from '@ttylabs/sigil/template';

const view = ui`<box class="row"><text>${() => count.get()} items</text></box>`;
```

The syntax is the JSX one, with `${}` as the only interpolation. A **function** under a prop or
as a child is reactive and a value is static: `${() => count.get() * 2}` follows `count`,
`${count.get()}` is a snapshot, and a `State` itself is neither (it is an object, and is written
out as `[object Object]`). A host element is written bare, `<box>`, `<text>`, `<raw>`; a
component is interpolated, `<${Panel} title="hi" />`, because a tag function has no scope to
look a name up in. Whitespace follows JSX: each line loses the indentation that is only there
because the template spans lines, blank lines go, and what is left joins with one space, so
`hello` and `world` on two lines read `hello world`. In a `<text>`, `false`, `true`, `null` and
`undefined` draw nothing and `0` draws `0`, so `${ready && 'ready'}` is empty when it is false.
An element inside a `<text>` and any child of a `<raw>` are refused with `SIGIL_NO_CHILDREN`.
JSX is the canonical syntax, since an editor can check its props; the tag exists because Node's
type stripping does not read JSX, so a command module can use it with no build step.

`sigil build` compiles these templates ahead of time, and the compiled code calls seven helpers
that this entry also exports. They are listed [at the end](#used-by-compiled-output) and an app
never calls one. What only the build emitter reads -- `parse()`, the IR types and the rules the
two emitters share -- is the toolchain's own and an app gets no promise about it.

A host element takes the seven hooks as props -- `onKey`, `onMouse`, `onPaste`,
`onFocusChange`, `onScroll`, `onResize` and `onLayout` -- in JSX and in the tag,
spelled the same way (`onKey={fn}`, `onKey=${fn}`) and typed as the `Element`
fields they set, so a handler with the wrong signature is a type error. A
function under one of those names is **the handler**, never a reactive thunk: it
is assigned once, and is not called while the template builds. Swapping a
handler through a signal is not supported; a handler reads the state it needs
when it runs. A value that is not a function (`onKey="x"`) is a template error.
`box({ onKey })` and a template are one path.

```jsx
let list;
<box onKey={(event) => event.key.name === 'q' && app.exit()} ref={(el) => (list = el)}>
  <text>press q</text>
</box>;
```

A `<text>` takes `href`, a link over the words it draws, written as an OSC 8
hyperlink -- in JSX, in the tag and in what `sigil build` compiles, and in
`text('docs', { href })` and `setProp('href', url)` on the element. A function
under it is reactive like `id`, and `undefined`, `false`, `null` and `''` take
the link off, so `href={cond && url}` toggles one. Any other value is written as
a string, as `id` is. It is the
`<text>`'s own and is not inherited, so a `<box>` or a `<raw>` refuses it, in the
type and when the template is built. A URL holding a control character is
refused with a `TypeError`, because it would end the sequence early and let the
rest reach the terminal as commands. Whether the terminal draws a link is
`supportsHyperlinks()`'s question, and a string rendered at colour level 0
leaves the link out with the colour.

```jsx
const url = new State('https://example.com/docs');
<text href={() => url.get()}>documentation</text>;
```

A `<raw>` takes `measure` and `paint` as props, and builds a plain `raw()`: a
signal its paint reads is not a reason to paint again. Write `tracked` on it to
build it with `trackedRaw()` instead, so the element repaints when a signal its
paint read changes and lays out again when one its measure read does -- in the
`ui` tag, in JSX and in what `sigil build` compiles, with no effect beside it.
`tracked` is a flag read once, when the element is built: bare is `true`,
`tracked={false}` is plain, and a string or a function is a template error. Build
it in a component, so the listening is let go with the owner.
A prop a `<raw>` does not take -- `<raw Tracked>`, `<raw trackd>` -- is a template error that names it, in the tag, in JSX and at `sigil build`, rather than a plain `raw` with the option quietly missing. The same goes for a `<box>` or a `<text>`: `<box padddding>` is refused with its name where it is built, in the tag, in JSX and at `sigil build` and `sigil check`, rather than as a style error on the first frame.

```jsx
const level = new State(3);
<raw
  tracked
  measure={() => ({ height: 1, width: 10 })}
  paint={(painter, at) => painter.text(at.x, at.y, '#'.repeat(level.get()))}
/>;
// level.set(5) repaints it on the next frame, and nothing else has to change
```

`ref` is a callback and nothing else, `ref={(el) => ...}`. It is called once with
the element, after its props and children are built and before it is attached
to its parent -- so layout has not run (`onLayout` is the hook for sizes). It is
not called again on removal; cleanup goes through the owner (`onCleanup()`). A
`State` holds an element as `ref={(el) => node.set(el)}`. Like a handler, a
function under `ref` is never a thunk. `RefProps` is its type, which `HostProps`
(from `@ttylabs/sigil/jsx-runtime`) already includes.

`ref` and the hooks are props of a **host element**, `<box>`, `<text>` and
`<raw>`. On a component, `<${Panel} ref=${fn} />`, they are props like any other:
the template hands them to the component and does nothing with them, so a
`ref` is called only if the component reads it and forwards it to a host. That is
deliberate -- a component may take a `ref` on purpose -- and it means a `ref` on a
component that ignores it is silently unused.

A name that nearly spells a hook is refused rather than treated as a style
property: `on-key`, `onkey` and the like say which name to write, and any other
`on`-prefixed name given a function (`onClick=${fn}`) is "not an event this
element has". No style property starts with `on`.

#### Used by compiled output

`sigil build` writes calls to these seven into an app, and **an app never calls one**. A compiled
template is a call to each of them wherever the compiler could not settle the answer at build time,
so they are in the app's built code and in an older `sigil build`'s output. They stay exported
exactly as they are, and they are covered by semver ([What semver covers](#what-semver-covers)):
the signature and the meaning of each is the contract between a toolchain and the runtime an app
installs, so a change to one is a major release of both packages, and an app that upgrades the
runtime does not have to rebuild to keep working.

| Export                                               | What the generated code asks it                                                                                                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `rootElement(value, loc?)`                           | whether what a template's root slot produced is an element; throws `SIGIL_TEMPLATE_ROOT` when it is not                           |
| `applyProp(element, name, value, loc?)`              | write one prop: a function is a reactive thunk and gets an effect of its own, except the seven hooks, which are assigned once     |
| `applyRef(element, value, loc?)`                     | call a `ref` with the element, after its props and children are built and untracked                                               |
| `applyText(element, parts, loc?)`                    | set a `<text>`'s content from its pieces, reactive if any one of them is a thunk                                                  |
| `appendValue(parent, value)`                         | append what an interpolated child produced: an element, text, an array of either, or nothing for `null`, `undefined` and booleans |
| `rawElement(measure, paint, loc?, props?, tracked?)` | build a `<raw>`, plain or tracked                                                                                                 |
| `runComponent(component, props)`                     | call a component under an owner of its own that records its name, which is what an error's `in <App> > <Item>` path is made of    |

`loc` is the `SourceLocation` of where the template was written, `{ line, column, file? }`,
which is what a template error points at. It is the one type this entry exports, because it is in
the signature of six of the seven. These are written from `@ttylabs/sigil/template`, with
`box` and `text` from `@ttylabs/sigil/element`; from the root, `main`,
`errorHandler` and `CLIError`; from `@ttylabs/sigil/i18n`, `loadMountedCatalog`
and the `__` tag; and three keys, `Symbol.for('@ttylabs/sigil.builtCrashes')`,
`Symbol.for('@ttylabs/sigil.bundledExtension')` and
`Symbol.for('@ttylabs/sigil.walkedCommands')`, which a build writes on the schema,
on a bundled extension's declaration and on a routed directory's command to say
how an app crashes, what was bundled into it and that its commands were walked. That list is the whole of the protocol, and a new import in what a
build writes is a new entry on it.

### `sigil/jsx-runtime` and `sigil/jsx-dev-runtime`

The JSX frontend, which is a module name rather than something you call. Set
`"jsx": "react-jsx"` and `"jsxImportSource": "@ttylabs/sigil"` in the app's
tsconfig (see [Building a full-screen app](docs/full-screen-apps.md)) and any
TypeScript-aware compiler imports `jsx()`, `jsxs()` and `Fragment` from
`@ttylabs/sigil/jsx-runtime` for every element; `"jsx": "react-jsxdev"` imports
`jsxDEV()` from `@ttylabs/sigil/jsx-dev-runtime`, which exports `Fragment` and the
`JSX` types as well, because that is where the compiler looks them up.

`jsx(type, props, key)` builds one element from a host name or a component, and
`jsxs()` is the same call for an element with more than one child. They differ in
what `props.children` is -- a list in `jsxs()`, a single child in `jsx()`, so an
array that reaches `jsx()` is one child that happens to be an array.
`jsxDEV()` from `jsx-dev-runtime` does what `jsx()` or `jsxs()` does, by its
`isStaticChildren` argument, and keeps the source position the development transform
passes, so a template error can point at the line. `jsx-runtime` exports a `jsxDEV()` too,
an alias of `jsx()` that keeps no position, for a transform that asks the production
entry for it. All three build what
the `ui` tag builds, which is why a template and its JSX cannot disagree.

`Fragment` is exported because the compiler imports it for `<>...</>`, and **it
throws**: a component produces exactly one node, so the group takes a `<box>` and
the layout it would have had. The error is `SIGIL_TEMPLATE_ROOT`, and says so.

#### The types

`Children`, `HostProps` and `Reactive` are exported by both runtimes, and `JsxFactory` by `jsx-runtime`
alone. `Children` is what may appear as a child: an element, a string, a number, a boolean, `null` or
`undefined` (the last three draw nothing), an array of children, or a function, which is reactive
text. `HostProps` is what a host element takes: its `children`, `ref`, the reserved props (`class`,
`id`, `key`, `href`, the event hooks) and every style property in both spellings, with no index
signature, so a misspelled name is a type error. `Reactive<T>` is `T | (() => T)`: a prop typed with
it may be a value or a thunk, and a thunk is what makes it reactive. `JsxFactory` is the signature of
`jsx()` and `jsxs()`, `(type, props, key?) => Element`, where `type` is a host name or a component.

### `sigil/layout`

The flexbox subset the renderer lays a tree out with, over whole cells, on its own.
It takes a `LayoutNode` -- a `style`, optional `children`, and an optional `measure`
for content that is not made of children, text almost always -- and not an element,
so it runs with no terminal, no renderer and no signals: lay a tree out, read the
boxes back. The element tree satisfies `LayoutNode`, and so does an object literal.

```js
import { layoutTree } from '@ttylabs/sigil/layout';
import { declare } from '@ttylabs/sigil/style';

const tree = {
  style: declare({ 'flex-direction': 'row', gap: '1' }),
  children: [{ style: declare({ width: '10' }) }, { style: declare({ 'flex-grow': '1' }) }],
};

const result = layoutTree(tree, { width: 40, height: 3 });
result.children[1].box; // { x: 11, y: 0, width: 29, height: 3 }
```

| Export                                                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layoutTree(root, { width, height? })`                   | Lays the tree out and returns a `LayoutResult`: for each node its border `box`, the `content` area inside padding and border, and its `children`. Omit `height` to let the tree be as tall as it needs. A size is a whole number of cells, `0` or more: anything else (`-1`, `NaN`, `Infinity`, `10.5`) throws a `RangeError` coded `SIGIL_LAYOUT_SIZE` that names `opts.width` or `opts.height`                                                                                                                                                                                             |
| `measureSubtree(node, availableWidth, availableHeight?)` | What a subtree would ask for if it could have whatever it wanted -- `{ width, height }`, plus `minWidth` and `minHeight`, the narrowest and shortest it can be without overflowing. Nothing is placed. Give `availableHeight` to measure in a room of that height, which a wrapping column wraps against and a percentage `height` on the node itself is a share of, as it is of the `height` `layoutTree()` is given; left out there is none. Both sizes are whole numbers of cells, `0` or more, and anything else throws `SIGIL_LAYOUT_SIZE` naming `availableWidth` or `availableHeight` |
| `distributeCells(total, weights)`                        | Splits `total` cells across `weights` into whole numbers that add up to exactly `total`. The same weights give the same integers every time, so a layout does not shimmer between frames                                                                                                                                                                                                                                                                                                                                                                                                     |
| `resolveLength(length, available)`                       | A style `Length` as a number of cells: `cells` as they are, `percent` of `available` rounded to the nearest cell, `auto` -- and a percentage of an unknown size -- as `undefined`                                                                                                                                                                                                                                                                                                                                                                                                            |
| `clampSize(value, min, max)`                             | A size held between its minimum and maximum, the minimum winning where they conflict, as in CSS, and never negative                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `borderCells(style)`                                     | How many cells a border takes on each edge: one, or none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

`Box`, `LayoutNode`, `LayoutOptions`, `LayoutResult` and `Measurement` are the types. A
`LayoutResult` is `{ box, content, children, node }`: `box` is the border box, `content` the
area inside padding and border where the children were placed, and `node` the `LayoutNode` it
was made from. `resolveLength()` takes the `Length` a style holds, `{ type: 'cells' | 'percent'
| 'auto', value }`. A size to `measureSubtree()` is a whole number, so for "as wide as it
likes" pass a large one and not `Infinity`, which is a `SIGIL_LAYOUT_SIZE` error; a tree
nested too deeply for the call stack is a `RangeError` as well. Which style properties the
engine reads (`flex-direction`, `flex-wrap`, `gap`, `justify-content`, `position`, `order` and
the rest) is the property table under [`sigil/style`](#sigilstyle).

A `measure` is called with the width on offer and returns `{ width, height }`, with
`minWidth` and `minHeight` for the narrowest and shortest the content can be without
overflowing -- the longest word, for text. Wrapping makes height a function of width,
which is why it is asked a width. Measuring is the most repeated work in a pass, so
keep it cheap: one call to `layoutTree()` measures each node a handful of times at most
and remembers the answers for the length of that call only.

Everything is an integer. Seven spare columns across three children cannot be split
evenly, and the rule for who gets the extra one is the stable one `distributeCells()`
keeps: the remainder moves forward, so `[2, 2, 3]`, always.

### `sigil/help`

```js
import { renderHelp, resolveHelp } from '@ttylabs/sigil/help';

await resolveHelp(state); // fires the command's help hooks, then renders
renderHelp(state, { width: 100 }); // renders a context chain directly
```

`HelpOptions` takes `gap` (2), `indent` (2), `maxLabel` (28, the widest a label
column gets before descriptions start on their own lines), `name`, `sections` and
`width` (the terminal's), and the styling options of anything drawn as a string:
`ansi`, `colorLevel`, `colorScheme`, `reducedMotion`, `theme` and `sheets`.
`helpView(target, opts)` is the same screen as an element tree, which `renderHelp()`
renders, for a caller that wants to lay it out itself. `heading(title)` is a
section heading with its punctuation included, so the colon is part of the one
string a translation can change.

`renderHelp()` takes a `HelpTarget`, which is no more than `{ contexts, schema? }`: the
command chain, innermost first, ending at the schema's root, and the schema for the
program's name. `ParseState` satisfies it, so the state a parse produced, or the one an error
carries, is handed straight over. `sections` in the options is a list of `BuiltSection`,
`{ title, args, options }` -- a titled block with its declarations built, the options as a
registry so that a negated flag is paired with its twin as the command's own are. An app does not
build one: a command's `help` hook contributes sections with `sections.add()`, shown under
Hooks above, and `sections` here is for handing back sections a help hook already built.

Three of help's own rules are published for anything else that lists a command:
`formatValue(value)` is how a default or a choice reads in help -- a string as it
stands unless that would show nothing or hide where it ends, anything else as
JSON, and what JSON cannot write as itself -- and `listedSpellings(opt)` is the
spellings a row shows, short before long, leaving off the positive spelling a
negated flag also answers to. `defaultPassthroughNote()` is the one sentence a
`default` command that claims argv owes its reader, that the app's options still apply
when it runs without being named. The toolchain's markdown reference prints with these, and
with two more rules of the usage line that are not an app's API, so a page and a help
screen cannot come to disagree about the words or the line.

### `sigil/error-handler`

What `main()` does with a thrown value, as functions to use on their own, is exported from
`@ttylabs/sigil` and from nowhere else: `CLIError` and `UsageError`, the classes the
handler tells apart -- see [`CLIError` and `UsageError`](#clierror-and-usageerror) for which
failure is which -- and `errorHandler`, `renderError`, `errorExitCode` and `errorMessage`,
which are described [under their own heading](#errorhandler-rendererror-errorexitcode-errormessage).
This subpath holds what the root does not.

**Breaking change since 0.0.1:** this subpath also exported those six, and no longer does.
Code that imports any of them from `@ttylabs/sigil/error-handler` fails to load with
`does not provide an export named ...`, and that includes a prompt copied into your app by
`sigil add` before this change, which imports `UsageError` from here. To migrate, import those
six from `@ttylabs/sigil` instead, and keep `escapeControls`, `isSystemError` and
`assertOwnParse` on this subpath. The types that describe them left with them:
`CLIErrorOptions`, `UsageErrorCode`, `ErrorContext`, `ErrorHandler`, `ErrorHandlerOptions`
and `ErrorRenderer` are imported from `@ttylabs/sigil` too, and an `import type` of one from
this subpath fails to compile with `has no exported member`.

```js
import { CLIError, UsageError, errorExitCode, errorHandler, renderError } from '@ttylabs/sigil';

const failure = new CLIError('The deploy key has expired', { code: 'key-expired', exitCode: 3 });

renderError(failure); // 'Error: The deploy key has expired'
errorExitCode(failure); // 3
errorExitCode(new UsageError('Port 80 is reserved', 'invalid-value')); // 2
errorExitCode(new Error('boom')); // 1: a crash

errorHandler(failure, { stderr: process.stderr }); // writes the message, sets process.exitCode
```

`errorHandler()` is the one place a thrown value becomes output: it never calls `process.exit()`,
so buffered stdout still flushes, and it never prints a stack for a `CLIError`. Use it
from code that reports a failure without a `main()` around it, such as a worker, a test or a
script that borrows sigil's messages. Its options are `render`, to replace the default
renderer, `stderr`, and the `ErrorContext` the renderer is given.

What `@ttylabs/sigil/error-handler` exports is the rest. `escapeControls()` makes the control
characters in a value you echo -- an argv word, an environment variable -- inert
before they reach a terminal. `isSystemError()` is the question the handler asks of what it
is about to call a crash: an `Error` with a string `code` and a string `syscall`,
which is how Node's file system errors are told from every other error that has a
`code`. `assertOwnParse()` is what a prompt that names an `option` asks of the
parse it was handed before it reads one, and it throws `SIGIL_FOREIGN_INTERNAL` for a parse
another copy of `@ttylabs/sigil` built; it is here so that a copy of the prompt in your own
app can ask it too.

**The types.** `errorHandler()` takes `ErrorHandlerOptions`, which is the `ErrorContext` plus
`render` and `stderr`. `render` is an `ErrorRenderer`, `(err, ctx) => string`, the text that
goes to stderr; `ErrorHandler`, `(err, ctx) => void | Promise<void>`, is the whole of it, which
owns the output and the exit code and is what `Settings.errorHandler` takes in place of this one.
`new CLIError(message, options)` takes `CLIErrorOptions`, `{ code, cause, exitCode }`, and
`UsageErrorCode` is the closed list a `UsageError`'s `code` is one of: `extra-arguments`,
`invalid-value`, `missing-argument`, `missing-option`, `missing-value`, `unexpected-argument`,
`unknown-command`, `unknown-option` and `unsupported-format`.

```ts
import { errorHandler, type ErrorRenderer, UsageError } from '@ttylabs/sigil';

const render: ErrorRenderer = (err) => `fatal: ${err instanceof Error ? err.message : err}\n`;

errorHandler(new UsageError('Port 80 is reserved', 'invalid-value'), { render });
```

### `sigil/i18n`

```js
import { __, __n, setLocale, locale } from '@ttylabs/sigil/i18n';

__`Unknown option "${name}"`;
__n(n, '{0} file', '{0} files');
await setLocale('de');
locale(); // 'de', or undefined for English
```

See [Translating](#translating). Also `loadCatalog()`, `resolveLocale()`,
`normalizeLocale()`, `localeChain()`, `templateKey()` and `loadMountedCatalog()`.

The locale rules `main()` follows are functions of their own. `normalizeLocale(raw)`
turns an environment value or a tag into a BCP 47 tag (`de_DE.UTF-8` is `de-DE`) and
answers `undefined` for English, which is `C`, `POSIX` and nothing. `resolveLocale(env,
explicit?, fallback?)` reads the order in [Which locale](#which-locale) from the `env` it is
given and returns that tag. `localeChain(tag)` is the tags to try for a canonical one,
most specific first (`de-DE` is `['de-DE', 'de']`). `loadCatalog(locales, env?, explicit?,
fallback?)` resolves the locale and loads its catalog once, which `main()` does ahead of
`parse()`; `setLocale()` is the later change. `templateKey(cooked, raw)` is the key a
`__` template makes from its literal parts, the same rule `sigil check` reads an app's keys
with.

**The types.** A `Catalog` is flat and keyed by the English sentence: `Record<string, string |
PluralForms>`, with `{0}` and `{1}` where the values go. A `PluralForms` has one string for each
`PluralCategory` the locale uses -- `'zero' | 'one' | 'two' | 'few' | 'many' | 'other'` -- and
`other`, the one every locale has, is the one that is required. A `LocaleLoader` is the function
that fetches one catalog when something asks for it, `() => import('./de.json', { with: { type:
'json' } })`, and `Locales` is the map of those that an app declares as `Schema.locales`, by tag.
`confirmKeys(pair, { fallback })` answers with `ConfirmKeys`, `{ hint, yes, no }`: the hint a
yes-or-no prompt draws and every key it accepts, both halves of one answer so that a translated
hint cannot come apart from the keys. `loadMountedCatalog(context, locales)` takes the
`MountContext` a host hands the module of an extension it mounts, `{ copy, locale? }`, which
is plain data because it is what crosses between two copies of this module.

```ts
import type { Catalog, Locales } from '@ttylabs/sigil/i18n';

const de: Catalog = { 'Unknown option "{0}"': 'Unbekannte Option "{0}"' };
const locales: Locales = { de: async () => de };
```

### `sigil/terminal`

Owns the terminal's global state: the streams, its size, the cursor, raw mode,
and putting all of it back however the process ends.

```js
import { terminal, createTerminal } from '@ttylabs/sigil/terminal';

terminal.write('hello\n'); // never throws, even into a closed pipe
terminal.isTTY; // whether repainting means anything
terminal.width; // live, uncapped
terminal.height;

const off = terminal.onResize(({ width, height }) => redraw(width, height));

terminal.hideCursor(); // shown again on exit, SIGINT, SIGTERM, or SIGHUP
terminal.setRawMode(true); // left again the same way
terminal.restore(); // or put it all back now
```

`write()` and `writeErr()` swallow the far end going away — `mycli --help |
head -1` closes the pipe the instant `head` has its line, and an `EPIPE` with
no listener is an uncaught exception. After that `terminal.closed` is `true`
and writes are no-ops.

A program that goes through `main()` already has a listener on `process.stdout`
and `process.stderr`, and one that writes to them without it attaches
[`guardOutput()`](#sigiloutput). `isStreamGone()`, the question both ask, is
`@ttylabs/sigil/output`'s and not this subpath's -- see there. The terminal's own
listener swallows every error, since its output is best-effort, and leaves the exit code
alone.

`width` is deliberately **uncapped**, unlike `terminalWidth()`, which stops at
`MAX_WIDTH`: that cap is a readability limit on generated prose, while this is
the real screen, and cursor math needs the real number.

Only one thing may repaint the bottom of the screen — a spinner still ticking
underneath a prompt draws over it — so the live region is a lock:

```js
const claim = terminal.claimLive(() => clearWhatIDrew());

claim.active; // false once something else claims it
claim.release();
```

A holder that draws in place passes two more arguments: how to put a line above what it
drew, and a `LiveSuspend` for a stop with Ctrl-Z, whose `suspend()` erases it and draws
nothing more and whose `resume()` draws it again. `createLiveRegion()` and the canvases
behind every built-in component do this.

Nothing is installed on the process until there is something to put back, so
importing this does not give every CLI a signal handler.

A signal is handed to JavaScript on a turn of the event loop, so one that arrives
during synchronous work is answered when the work ends. Where nothing else listens,
the terminal stays listening for two turns after the last thing is put back, so
that a Ctrl-C pressed before a spinner's `stop()` still ends the program.
`process.exit()` leaves no turn, and a program that has a `beforeExit` listener
and runs out of work right after `stop()` takes none either.

`editor()`, `spawnInEmulator()` and a mounted extension stop listening the same way
when their program ends. A listener of your own that is there only while something is
held has the same need, and two functions answer it:

```js
import { raiseSignal, removeSignalListener } from '@ttylabs/sigil/terminal';

const onTerm = () => {
  release();
  raiseSignal('SIGTERM'); // dies of it, unless somebody else is listening
};
function release() {
  removeSignalListener('SIGTERM', onTerm); // instead of process.off()
}
process.on('SIGTERM', onTerm);
```

`removeSignalListener(signal, listener, proc?)` takes the listener off and, where it
was the only one, leaves another for two turns that raises the signal again, so one
that had already arrived is not dropped; a listener that is not on the signal is left
alone. `raiseSignal(signal, proc?)` is for the
listener that was just handed the signal, once it has come off. It also takes off a
replacement still there, so a listener that ignores a signal calls it too, right after
`process.on()`: nothing is raised while that listener is on, and a signal that arrives
late is not raised once it has gone. `proc` is `process` unless given.

**Ctrl-Z.** While a terminal holds something, a stop with `SIGTSTP` puts it all back
first: the cursor, raw mode, the mouse, bracketed paste, the keyboard mode and the
alternate screen. What was drawn in place is erased. `fg` takes them all again and
draws below whatever the shell wrote, at the window's size then. That covers a
spinner, a progress bar and anything else drawn outside raw mode, where Ctrl-Z
sends the signal. A prompt or a full-screen app reads in raw mode, where Ctrl-Z is an
ordinary key, and is stopped only by a signal from elsewhere, such as `kill -TSTP`.

A spinner carries on from where it was. Its clock and an animation's are the wall's,
so a time shown counts the stop. A listener of your own on `SIGTSTP` takes the whole
of it over: sigil then gives nothing back and does not stop the process. A stop with
`SIGSTOP` cannot be caught, and `bg` lets a program that is still drawing draw over
the shell. Windows has no `SIGTSTP`.

**A crash that runs no JavaScript.** Running out of memory, a `SIGKILL` and a fault in a
native addon end the process before anything in it can put the terminal back. So while the
alternate screen or the mouse is on, a `/bin/sh` of about 2 MB waits beside the app, and
once the app is gone it writes what undoes the modes that were on. The terminal kills it
when it restores itself. A spinner or a prompt on the main screen starts none, and there is
none on Windows or where stdout is not a terminal. `createTerminal({ crashRestore: false })`
turns it off; hand that terminal to `runApp()` as its `terminal`.

The other modes the terminal switches on are the same shape as `hideCursor()` and
`setRawMode()`: `enterAltScreen()`, `enableBracketedPaste()`, `enableMouse({ motion? })`
and `enableKeyboardProtocol()` each write their sequence, register its partner
(`leaveAltScreen()`, `disableBracketedPaste()`, `disableMouse()`,
`disableKeyboardProtocol()`) for `restore()` to run, and return whether **this call**
did the work. `false` means something had already, or there is no terminal, and the
caller owes no matching call -- so a prompt inside a full-screen app does not undo
what the app turned on. `restore()` writes the partners in the reverse order and is
idempotent. `writeStatus(line)` writes a line to stderr that stays above whatever
holds the live region, and is `writeErr()` when nothing does. To a TTY, it and
`createLiveRegion()` end each line with `\r\n`; a pipe or a file gets the `\n`.

`Terminal` is the type of `terminal` and of what `createTerminal(options)` returns,
and `TerminalOptions` is what that takes -- `stdout`, `stderr`, `stdin`, `env`,
`proc`, `isTTY` and a `colorLevel` -- so a test hands it fakes. `OutputStream`, `InputStream` and `ProcessLike` are the
narrow shapes of those.

#### The live region

`createLiveRegion()` repaints the last few rows in place while everything above
them keeps scrolling — what a spinner, a progress bar, or a prompt draws on.

```js
import { createLiveRegion } from '@ttylabs/sigil/terminal';

const region = createLiveRegion();

for (const frame of ['|', '/', '-', '\\']) {
  region.render(`${frame} Building`, 'Building');
}

region.write('compiled foo.js'); // stays, and lands above the spinner
region.done('✔ Built in 1.2s'); // last frame stays, region released
```

`render()` takes a second argument for what the frame _means_, used when the
output is not a terminal. Piped into a file or a CI log there is no cursor to
move, so frames are not repainted — one line is written per change instead of
one per tick:

```
Building
compiled foo.js
Linking
✔ Built in 1.2s
```

That is the whole of the non-TTY handling: a component animates into `render()`
and does not have to know where it is running. `region.isLive` says which case
it is, for anything that wants to skip the work.

|                         |                                                               |
| ----------------------- | ------------------------------------------------------------- |
| `render(frame, plain?)` | draw, replacing the last frame                                |
| `write(text)`           | output that stays, above the region                           |
| `clear()`               | erase the region, keep the claim                              |
| `done(final?)`          | leave a last frame, release                                   |
| `stop()`                | erase and release                                             |
| `active`, `isLive`      | whether it still holds the region, and whether it can repaint |

A frame's height is measured in **displayed rows** — `stringWidth()` against
the live width, not a count of newlines — so a wrapped line or a CJK label
still walks the cursor up by the right amount. On a resize the previous
frame's height is no longer knowable, so the next repaint cleans from the
cursor down rather than walking up a number it cannot trust.

Every frame drawn to a terminal is marked with **synchronized output** (`BEGIN_SYNC` and
`END_SYNC`), by the live region and by the canvases behind the components and
`runApp()`, so a terminal that supports the mode never shows half of one. The others ignore
the markers. A line written above the region is part of the frame that draws the region
again. Nothing is marked where the output is not a terminal, and a frame that changed
nothing writes nothing. A frame that a failed write cut short is ended by `restore()`, so
by an exit, a signal and Ctrl-Z. In iTerm2 and Cursor's terminal a frame that is never ended
is shown after about a second.

Creating a second region evicts the first, through the same claim the terminal
hands out. `LiveRegion` and `LiveRegionOptions` are the types, and `LiveClaim` is what
`terminal.claimLive()` hands back.

The clipboard is OSC 52 — a write rather than a mode, so there is nothing for
`restore()` to put back:

```js
import { terminal, copyToClipboard, CLIPBOARD_LIMIT } from '@ttylabs/sigil/terminal';

const copy = copyToClipboard(terminal, 'text to copy');

copy.written; // the bytes reached the stream -- NOT that the clipboard changed
copy.bytes; // how many
copy.refused; // 'empty' or 'too-large', else undefined
copy.truncated; // only ever true with { truncate: true }
```

It works over ssh, which is the whole reason to prefer it to shelling out to
`pbcopy` or `xclip`: the terminal holding the clipboard is the one in front of
the user, not the one the process is running on.

**There is no success to report, and `written` is named for what it can say.** A
terminal does not answer an OSC 52 — no reply, no second query that says whether
the first landed. Several refuse it by default; iTerm2's "Applications in
terminal may access clipboard" is **off** out of the box, and tmux needs `set -g
set-clipboard on` and may put the text in a tmux buffer rather than the system
one. So `written` means the bytes went out, and an app that reports "copied!" is
guessing. Tell the user what was sent and let them paste to find out.

Over `CLIPBOARD_LIMIT` it refuses rather than truncating, because half a block
copied silently is worse than a refusal — `{ truncate: true }` opts in and cuts
on grapheme boundaries. An empty string is refused for a sharper reason: an empty
OSC 52 payload _clears_ the clipboard on most terminals, and "copy nothing" is
not a request to throw away what the user copied an hour ago.

The types are `ClipboardOptions`, `ClipboardCopy` (what `copyToClipboard()` answers),
`ClipboardSequence`, `ClipboardTarget` and `ClipboardRefusal` (`'empty'` or `'too-large'`).

`clipboardSequence(text, options?)` is the same thing without the write: it
returns `{ sequence, bytes, refused, truncated }`, the OSC 52 sequence as a
string, for a program that writes to a stream of its own. It takes `limit` (the
most UTF-8 bytes, `CLIPBOARD_LIMIT` by default and no limit at `0` or below),
`target` (`'clipboard'` or `'primary'`) and `truncate`, and `copyToClipboard()` is
this plus a write that cannot throw. The payload is base64, which is what keeps a
control character in the text from ending the sequence early, and it is
terminated with `ESC \` rather than BEL so that a terminal that does not know it
does not beep.

#### Escape sequences

The sequences a terminal wrapper writes are exported as constants and small
functions, for a program that writes its own frames. They are CSI sequences (and
`CURSOR_HOME`, a carriage return), the
ones that move the cursor and change what is on the screen, where
[`sigil/ansi`](#sigilansi) holds the SGR ones that change how text looks. Every
one that **turns something on** has a partner that turns it off, and whatever
wrote the first owes the terminal the second -- the rule the `Terminal`'s own
restore list follows, and one a program that writes these directly has to keep
itself. A program that dies with the mouse being reported, or with the cursor
hidden, leaves somebody's shell that way.

```js
import {
  ENTER_ALT_SCREEN,
  HIDE_CURSOR,
  CURSOR_TOP_LEFT,
  LEAVE_ALT_SCREEN,
  SHOW_CURSOR,
} from '@ttylabs/sigil/terminal';

process.stdout.write(ENTER_ALT_SCREEN + HIDE_CURSOR + CURSOR_TOP_LEFT);
// ... draw ...
process.stdout.write(SHOW_CURSOR + LEAVE_ALT_SCREEN);
```

| Name                                             | What it does                                                                                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HIDE_CURSOR`, `SHOW_CURSOR`                     | hide the cursor, which a repaint with it visible flickers across the line, and show it again                                                                               |
| `CURSOR_HOME`                                    | a carriage return: column one of the line the cursor is on                                                                                                                 |
| `CURSOR_TOP_LEFT`                                | the top-left of the **screen**, which `CURSOR_HOME` is not; what a full-screen backend positions from                                                                      |
| `cursorUp(n)`, `cursorDown(n)`, `cursorRight(n)` | move the cursor by `n` rows or columns, and write **nothing** for `n` of zero or less, because a terminal reads `ESC [ 0 A` as up one                                      |
| `ERASE_LINE_END`, `ERASE_LINE`                   | erase from the cursor to the end of the line, and the whole line, leaving the cursor where it is                                                                           |
| `ERASE_DOWN`                                     | erase from the cursor to the end of the screen; what a repaint of the live region clears with, in one sequence and whatever the last frame wrapped to                      |
| `ENTER_ALT_SCREEN`, `LEAVE_ALT_SCREEN`           | switch to the alternate screen buffer, which has no scrollback, and back: the user's scrollback is left as it was found (`1049`: save the cursor, switch and clear in one) |
| `BEGIN_SYNC`, `END_SYNC`                         | begin and end a frame (synchronized output, mode `2026`): a terminal that knows the mode shows what is between them all at once, and one that does not ignores both        |
| `ENABLE_PASTE`, `DISABLE_PASTE`                  | ask the terminal to wrap a paste in markers, so a newline in it is content and not Enter                                                                                   |
| `PASTE_START`, `PASTE_END`                       | the markers themselves, `ESC [ 200 ~` and `ESC [ 201 ~`                                                                                                                    |
| `ENABLE_MOUSE_SGR`, `DISABLE_MOUSE_SGR`          | report the mouse in the SGR encoding (`1006`), whose coordinates do not run out at column 223; enable it **before** a tracking mode and disable it **after** one           |
| `ENABLE_MOUSE_BUTTONS`, `DISABLE_MOUSE_BUTTONS`  | button-event tracking (`1002`): presses, releases and motion while a button is held                                                                                        |
| `ENABLE_MOUSE_MOTION`, `DISABLE_MOUSE_MOTION`    | any-event tracking (`1003`): every cell the pointer crosses, which is what `:hover` needs and costs a report per cell                                                      |
| `PUSH_KEYBOARD_FLAGS`, `POP_KEYBOARD_FLAGS`      | push the Kitty keyboard protocol's "disambiguate escape codes" flag onto the terminal's stack of modes, and pop it; a push and its pop have to be made on the same screen  |

`frameHeight(frame, columns)` is how many rows a frame occupies once the terminal
has wrapped it, which is what a repaint walks the cursor up by: counted with
`stringWidth()` against `columns`, an empty line still taking a row. Counting
newlines is not it, and counting too few writes the next frame under the last
while counting too many walks up into the log above. `DEFAULT_HEIGHT` (24) is
what `terminal.height` answers when there is no terminal to ask.

### `sigil/components`

Prompts, a spinner, a progress bar, and a table. Plain functions that render
strings into a live region — no virtual DOM and no reconciler, because the
render target is text: re-rendering a frame and diffing lines _is_ the diff.
Most of them also come as elements for a full-screen app, which the next table sorts out.

#### The forms a component comes in

A component can come in up to five forms, and the name says which one you are
calling. Not every component has every form: a prompt is only the lowercase
function, and `Badge` is one that has the first three.

| Form                                  | Returns                                                                               | Use it for                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `badge()`, `table()`, `select()`      | A string, or what a prompt was answered with                                          | A plain CLI: you print the string, or the prompt asks and waits                              |
| `Badge`, `Button`, `Tabs`             | An `Element`, built from props                                                        | A full-screen app, in JSX or the `ui` tag: `<Badge label="PASS" />`                          |
| `badgeView()`, `tableView()`          | The built tree: an `Element`, or an `{ element, width }` pair where the width matters | Your own component, or a table cell. On the component's own subpath, not the barrel          |
| `createSpinner()`, `createProgress()` | A handle you drive: it starts, updates and stops                                      | Work whose state changes over time. The handle draws itself in a live region                 |
| `describeButton()`, `describeTabs()`  | A function that takes the descriptions back off                                       | Telling a router what a control's keys do, for a key-help footer. On the component's subpath |

The lowercase and `*View()` forms need no running app, so a test can call them
directly. The PascalCase form is the one a tree mounts.

#### Import a component from its own subpath

Each component has a subpath named after the file it is written in, and that is
the import to write:

```js
import { createSpinner } from '@ttylabs/sigil/components/spinner';
```

`@ttylabs/sigil/components` still exports every component an app calls, and what it
passes them. A component that is only a `*View()` builder, `codeView()`, is on its
subpath alone. The difference is what an import loads: the subpath loads the
component and the stack it is drawn with, and the barrel loads every component.
In an app run straight from `node_modules`, that was 195 KB over 30 modules and about 9 ms to import the
spinner on its own, against 496 KB over 110 modules and about 22 ms for the
whole set, measured when the subpaths were added. An app built with
`sigil build` is tree-shaken either way, and the subpath still left it 18% less
to load.

The rule is one subpath per module of `src/components/`, named after the file
rather than the export: `select()`, `confirm()` and the rest of the prompts are
`@ttylabs/sigil/components/prompt`, `groupMultiselect()` is
`@ttylabs/sigil/components/group-multiselect`, and `stopwatch()` and `timer()`
are `@ttylabs/sigil/components/clock`. Each exports what that module publishes,
and the barrel is the part of them an app calls.

**The barrel is what an app calls, and the rest is on the subpath that owns it.**
`@ttylabs/sigil/components` has each component's element (`TextField`), the function
that uses it (`select()`, `createSpinner()`, `table()`), the options and props types
of those, and the constants an app passes them (`DOTS`, `ARC`). It leaves off what
components share in their implementation (`promptHeadLine()`, `listRowInset()`,
`refuseOwnedHooks()`), `describe*()`, which is for the help and accessibility layers,
and every `*View()` builder, so `badgeView()` is
`@ttylabs/sigil/components/badge`'s and `describeButton()` is
`@ttylabs/sigil/components/button`'s. Those names are public, documented and
importable from their subpath, and a component `sigil add` copies imports from the
subpath and never from the barrel. `isAbort()` is on
`@ttylabs/sigil/components/keys` and `@ttylabs/sigil/input`, and not on the barrel.
The theme is `@ttylabs/sigil/theme`, not a part of either. A
component's page on the website names its subpath, and its example imports
from it. Importing two subpaths loads the stack they share once.

#### Prompts

```js
import {
  textPrompt,
  multiline,
  password,
  confirm,
  select,
  multiselect,
} from '@ttylabs/sigil/components/prompt';

const name = await textPrompt({ message: 'Project name', default: 'my-app' });
const secret = await password({ message: 'Token' });
const ok = await confirm({ message: 'Continue?' });

const target = await select({
  message: 'Target',
  choices: ['esm', 'cjs', { label: 'Both', value: 'both', hint: 'slower' }],
});

const features = await multiselect({
  message: 'Features',
  choices: [{ label: 'TypeScript', selected: true }, { label: 'Tests' }],
  required: true,
});
```

`textPrompt()` takes `default`, `placeholder`, `mask`, and a `validate` that may be
async — return a string to reject the answer with that message.

**A prompt can name the option that answers it**, so a run with nobody to ask --
an agent, a CI job, a script -- has a way past it and is told what that way is.
`textPrompt()`, `password()`, `confirm()`, `select()` and `multiselect()` take `option`,
an option's spelling or an argument's name, and the `state` the command's `run()`
was handed:

```js
async run(state) {
  const region = await select({
    message: 'Which region?',
    choices: ['us', 'eu'],
    option: '--region',
    state,
  });
}
```

`mycli deploy --region eu` answers it without asking. With no `--region` and a
terminal, it asks as before. With no `--region` and no terminal it fails with a
`UsageError` that says what to pass -- `Cannot ask "Which region?" without a
terminal; pass --region <us|eu>` -- and the code `missing-option` (or
`missing-argument`), exit 2, and in the selected format under `--json`. What
answers it is what the user supplied: a value in argv, one from the option's
environment variable, one `main({ input })` passed, or a `default` the declaration
names. A flag's implied `false` is not an answer -- nobody said it -- so
`confirm({ option: '--yes' })` still asks unless `--yes`, its variable or an `input` of
`yes` was used -- or `--no-yes`, **where the command declares it** (`'--no-yes': {}`),
which is the negated twin, shares the destination, and answers no. `--yes=false`
answers no with nothing else declared. Where only `--yes` is declared, `--no-yes` is
an undeclared option, and an undeclared `no-` is not read as negation, so it answers
nothing: the prompt still asks, and a schema with `allowUnknownOptions: false` refuses it. A given value is
held to what a typed one is: `select()` and `multiselect()` refuse a value that is
not one of the choices on offer, a disabled one included, and `textPrompt()` runs its
`validate`, each as `invalid-value`. `min` and `max` are about what a person ticks
and are not applied. Naming an option the command does not declare, or passing
`option` without `state`, is a `PromptError`: that is the app's mistake, not the
user's.

**Every prompt takes a `value`: an answer to start from**, typed as the answer it
gives, so one name works whatever is being asked -- the field opens holding it, a
list with that choice highlighted, a multiselect with exactly those ticked, a sort
in that order, a file picker in the directory holding it. A choice is found by its
`value`, compared the way a `Map` compares keys. It beats `initial` (which stays
what it was: an index on `select()`, `sort()` and `selectRow()`, starting text on
the fields) and `selected`, and on `confirm()` it is what Enter alone means. A
`value` a prompt cannot show -- no choice holds it, a fraction on an integer
field, text that does not fit a mask -- is dropped rather than refused, because it
is usually an earlier answer to a question that has since changed.

`commandPalette()`, from `@ttylabs/sigil/components/palette`, takes none: it is
not asked for a value.

Editing keys are the usual ones, and the same in every single-line field -- `textPrompt()`,
`number()`, `path()`, `list()`, `autocomplete()`, the palette's query and
`TextField` -- through `editLine()` in `@ttylabs/sigil/components/editing` (its
`EditLineOptions` is `{ words }`, and `words: false` is how `password()` leaves the
word keys claimed and doing nothing):
arrows, Home/End, Ctrl-A/E/U, Backspace and Delete, and by word Ctrl-W, Ctrl-K,
Alt-B, Alt-F, Alt-D and Alt-Backspace (Ctrl or Alt with an arrow, Backspace or
Delete is a word too). `password()` keeps to one character at a time, since
jumping or deleting by word on a masked value would show where its spaces are:
the word keys do nothing there, and are still the field's rather than the app's.
A paste arrives as one chunk and is read as the keys it carries, not just the
first.

A prompt whose keys a reader would not guess draws them in a **key footer** under
the list — the [key-help footer](#a-key-help-footer), read off the prompt's own
key table, so the line names the keys the prompt answers and nothing else:

```
? Features
❯ ◉ TypeScript
  ◯ Tests
  space select · a all · i invert · enter confirm
```

That is `multiselect()`, `groupMultiselect()`, `gridMultiselect()`, `autocompleteMultiselect()`,
`multiline()`, `sort()` and `selectRow()`. It is one row at every width: what does
not fit is dropped whole, least important first, and the row ends in `…`. It goes
once the prompt is answered, so the log keeps the question and the answer. The
arrows are not listed, since they are the keys nobody has to be told, and `textPrompt()`,
`select()` and `confirm()` draw no footer — `confirm()`'s `(Y/n)` already names its
keys. A prompt asked with `back: true`, which is what `group()` does, adds
`esc back` to its footer. A key is matched the way `bind()` matches one, modifiers and all, so
Shift-Down is not Down.

Every prompt takes a `signal`. Aborting it gives the prompt up the way Ctrl-C
does — the screen, the cursor and stdin are put back — but the promise rejects
with the signal's own `reason`, not a `PromptError`, so a program's decision is
never mistaken for a person cancelling. A signal that is already aborted rejects
before anything is drawn.

```js
// "use the default after ten seconds" is one signal and a catch
const ok = await confirm({
  message: 'Deploy?',
  signal: AbortSignal.timeout(10_000),
}).catch((err) => {
  if (err?.name === 'TimeoutError') return true;
  throw err;
});

// or cancel it because something else finished
const controller = new AbortController();
build.then(() => controller.abort());
await select({ message: 'Target', choices, signal: controller.signal });
```

`TextOptions`, `ConfirmOptions`, `SelectOptions<T>`, `MultiselectOptions<T>` and
`MultilineOptions`, from `@ttylabs/sigil/components/prompt`, are what `textPrompt()`, `confirm()`,
`select()`, `multiselect()` and `multiline()` take, for an app that builds an options object
apart from the call. For `askRemotely()` the asker is a `RemoteAsker`: it is handed a
`RemoteQuestion` -- `{ kind, message, choices?, default?, min?, max? }`, each choice as
`{ label, value }` -- and answers with a `RemoteAnswer`, `{ answered: false }` for a person who
declined or `{ answered: true, value }`, or with `undefined` for a question it cannot ask.

`PaletteOptions` and `PaletteResult`, from `@ttylabs/sigil/components/palette`, are
`commandPalette()`'s: the options are the catalog's -- `namespaces` and `env` -- with `message`, `rows` and
`prompt`, which asks for the values the chosen command needs, and the result is `{ entry, argv,
values }`, the command, the argv a person would have typed and what each of its slots was answered with.

#### Accessible mode: prompts as plain lines

A prompt that redraws a region is unusable with a screen reader, which reads what
is written and cannot follow a repaint. **`accessible: true`**, or
**`SIGIL_ACCESSIBLE=1`** in the environment, asks every prompt but the command
palette's list and `editor()` as plain lines in and lines out instead: each question is written once, what is typed is
echoed where it is typed, and nothing already written is moved, erased or
coloured. The cursor stays visible, so a magnifier can follow it.

```
Project name (default: my-app) demo
Layout
  1. Single (one command)
  2. Multi (a commands directory)
  - Plugin host (not yet)
Choose a number from 1 to 2 (default: 1) 2
Chosen: Multi
Extras
  1. TypeScript
  2. Tests
  3. Lint
Choose numbers from 1 to 3, separated by commas (default: none) 1-2
Chosen: TypeScript, Tests
Create it? (Y/n) y
```

| Prompt                            | As a line                                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `textPrompt()`                    | The question, then the reply. Enter alone answers `default`, which is said in the question                                          |
| `password()`                      | Nothing is echoed, and the default is not said                                                                                      |
| `multiline()`                     | The question names the submit key; Enter breaks the line and the submit key answers                                                 |
| `confirm()`                       | `(Y/n)`, then `y`, `yes`, `n` or `no` -- or the catalog's own -- and Enter alone for the default                                    |
| `select()`                        | A numbered list and a number. Enter alone takes the choice the drawn list would open on                                             |
| `multiselect()`                   | The same list and numbers separated by commas, with ranges (`1-3, 5`). Enter alone keeps what was ticked and `none` answers nothing |
| `number()`                        | `textPrompt()`'s line, read by the parser and held to `min` and `max` on Enter. Up and Down do not step                             |
| `list()`                          | `textPrompt()`'s line, split on the separator the way the drawn field splits it                                                     |
| `path()`                          | `textPrompt()`'s line, `~` expanded and `root` applied. Tab completes as a shell does; a second lists, asking first at 100 or more  |
| `maskedText()`                    | The template said once, `(format: (___) ___-____)`, and the reply read raw or formatted. A character no slot takes is refused       |
| `toggle()`                        | Both names, `(off/on) (default: off)`, and a whole name as the reply                                                                |
| `selectKey()`                     | The list lettered by its keys, `o) Overwrite`, and one key as the reply: not a label or a position. `expand` still lists            |
| `selectRow()`                     | `select()` over the rows, each read as `Heading: value` pairs on one line                                                           |
| `groupMultiselect()`              | `multiselect()` with each group as a heading that names its numbers, `Frontend (3-5)`, so a group is a range                        |
| `gridMultiselect()`               | `multiselect()` with each row as a heading that names its numbers, `x64 (1-3)`                                                      |
| `sort()`                          | The list numbered, and the order wanted as those numbers (`3 1 2`); any left out follow in their order                              |
| `date()`, `pickDate()`            | The date typed as `YYYY-MM-DD` (and `HH:MM` with a time); the question says the format, the range and the default                   |
| `selectTree()`, `directoryTree()` | One level at a time: a leaf answers, a branch is gone into, `Back to` goes up. Without `leaves`, `this one` picks the branch itself |
| `filePicker()`                    | One directory at a time: a file answers, a directory is gone into, `..` goes up, and `.` picks the directory with `directory`       |
| `autocomplete()`                  | The term, then what it matches as a numbered list with `Search again` last; a term that leaves one choice answers with it           |
| `autocompleteMultiselect()`       | The term, then numbers ticking among what it matched; ticks the term hid stay. `Search again`, or Enter alone, to finish            |

`path()`'s second Tab asks before it lists 100 candidates or more, as bash does:
`Display all 150 possibilities? (y/N)` on a line of its own, answered by one key.
`y` or Space lists them; `n`, Escape, Backspace, Delete or Enter lists nothing;
either way the question and the reply are written again. Any other key is refused
with `Answer y or n` and the question asked again. The threshold is readline's
default and is not an option, because how much a person wants read out is theirs
rather than the app's.

Backspace and Ctrl-U erase what is being typed, and never past the start of the
line; the arrows do nothing, because a line that is never redrawn cannot show an
edit anywhere but at its end. A `validate` that refuses an answer writes its reason
on the next line and asks again. Ctrl-C, Escape with `back`, a `signal` and a
`value` all do what they do on the drawn prompts, so `group()` works unchanged.

It is **opt-in, and never inferred**: there is no way to ask whether a screen reader
is listening, and a wrong guess would hand everybody else numbered lists. The
variable is the person's standing preference, so it belongs in a shell profile;
the option beats it either way, and an app with a setting of its own passes that.
It reads `1`, `on`, `yes` and `true`, and their opposites; `forcedAccessible()`
answers what it says.

`forcedAccessible` is exported from `@ttylabs/sigil/components/accessible` and from
`@ttylabs/sigil/components/prompt`.

It does **not** lift the rule that a prompt needs a terminal at both ends. A line
prompt reading a pipe would take whatever the pipe carries as its answers, and the
variable is exported to every process in a pipeline. Every prompt has a line form
but two: the command palette's list of commands and `editor()`'s question are
drawn as usual, since one is a list of commands rather than a question and the
other hands the terminal to another program.

A line prompt writes what a drawn one would show, or less: control characters
are taken out, and so are the invisible characters `printable()` marks, the bidi
controls and the zero-width space among them, so a file name cannot read as
another one.
Joined emoji, combining accents and the joiners Persian is spelled with are
kept, and the answer is what was typed or chosen, untouched.

#### A date

```js
import { date } from '@ttylabs/sigil/components/date';

const due = await date({
  message: 'Due date',
  min: new Date(),
  max: new Date(2030, 11, 31),
});

const start = await date({ message: 'Starts at', time: true });
```

Returns a `Date`. The field is segments in ISO order, always -- year, month, day,
then hour and minute with `time: true` and the second with `seconds: true` -- and
the order does not follow the locale. Left, Right, Tab and Shift-Tab move between
segments, Up and Down step the one you are on, and digits fill it in, moving on
when it is full. A segment takes digits only; Backspace drops the digits typed
into it so far.

Stepping wraps inside the segment and **never carries**: December up is January
of the same year, and 23:59 up is 23:00 on the same day. The day is pulled back
to the last day of a shorter month when the month or the year changes, so January
31st stepped to February is the 28th, or the 29th in a leap year. A year outside
0000-9999, which an `initial` or a `value` can start on, is pulled to the
nearer end by the first step, and wraps from there.

The value is built as a **local** date-time and handed to the same reader the
parser's `date` data type uses, so the prompt and `--when` cannot disagree about
what a date is. `min` and `max` are inclusive at the precision shown (a `max` of
the afternoon of the 20th allows the 20th when only the date is shown): a step or
typed entry that would leave the range lands on the nearest bound, and an
`initial` given outside it is kept as it is and refused on Enter with an error
line. `validate` is the same as `textPrompt()`'s. `initial` defaults to now, truncated
to what is shown and pulled into the range.

`DateOptions` is what `date()` takes: the prompt's options and `calendar`, `time`,
`seconds`, `initial`, `value`, `min`, `max` and `validate`.

#### A calendar

```js
import { calendar, pickDate } from '@ttylabs/sigil/components/calendar';
import { date } from '@ttylabs/sigil/components/date';

console.log(calendar({ date: new Date(), highlight: deadlines, selected: new Date() }));

const day = await pickDate({ message: 'Which day?', min: new Date() });
const due = await date({ message: 'Due date', calendar: true });
```

One month as a grid. `calendar()` returns it as a string, the way `table()` and
`note()` do, so the caller does the writing and `--quiet` does not silence it.

```
         June 2024
 Su  Mo  Tu  We  Th  Fr  Sa
                          1
  2   3*  4   5   6   7   8
  9  10  11  12  13  14 [15]
 16  17  18  19  20* 21  22
```

| Option      | Meaning                                                                               |
| ----------- | ------------------------------------------------------------------------------------- |
| `date`      | Any day in the month to show. Default: today                                          |
| `selected`  | The selected day: in reverse video and set in `[]`                                    |
| `highlight` | Days to mark: a `*` after the number, and the accent colour                           |
| `locale`    | The language of month and weekday names. Default: the app's locale, else the system's |
| `weekStart` | The weekday a row starts on, `0` (Sunday) to `6`. Default: what the locale says       |
| `indent`    | How far the block is indented                                                         |

The month and weekday names come from `Intl`, in the locale the app's catalog
resolved (or `locale`), so there is nothing to translate and nothing to ship. The
numbers are always the Gregorian day written with Western digits, whatever the
locale prefers. The marks around a number are what show a selected or highlighted
day without colour; a day that is both shows as selected.

**`pickDate()`** asks for a day by moving through the month. Left and Right move a
day, Up and Down a week, **Page Up and Page Down a month** (the day is kept where
the month is long enough and pulled back to its last day where it is not), Home
and End to the first and last day of the month, and Enter takes the day under the
cursor. It returns a `Date` at local midnight. `min` and `max` are inclusive and
every move lands on the nearest bound rather than past it, `initial` outside them
is moved to the nearer one, and `highlight`, `locale` and `weekStart` are as above.
No move leaves the years 0000-9999 that the parser's `date` type reads: a day or a
week stops on 0000-01-01 or 9999-12-31, and a month in the first or last month of
that range. The grid keeps six rows while it is open, so the lines under it do not move as the
month changes.

**`date({ calendar })`** shows the same grid under the date prompt's field, with
the day the field holds selected. `calendar: true` takes the defaults and an
object takes `highlight`, `locale` and `weekStart`. Page Up and Page Down change
the month, and the field's own keys still work and the grid follows them. It is
a display that also pages, not a second way to pick: Up and Down step the segment
you are on, as they always did.

The types of a calendar are published from `@ttylabs/sigil/components/calendar`:

- `CalendarOptions` is what `calendar()` takes and `PickDateOptions` what `pickDate()`
  takes. Both carry `CalendarGridOptions` -- `highlight`, `locale` and `weekStart` -- and
  the first the styled options, the second the prompt's.
- `CalendarGrid` is a grid built once: its `element` to place, its `width`, and
  `update(view)` to say what to show as often as that changes. `GridView` is what it is
  told: the `year` and the `month` (1-12), `selected`, `min` and `max` each as a `dayKey()`,
  and `stable` to keep all six rows.
- `Day` is `{ year, month, day }`, the month 1-12 as in the parser's `date` type, and
  `DateParts` is a `Day` with an optional `hour`, `minute` and `second`: the fields a
  date prompt shows.
- `DateFormat` is how a date prompt writes, reads and judges those fields, as
  `dateFormat()` builds it, and `DateCheck` is what an answer is held to besides being a
  date: `min`, `max` and `validate`.

#### Choices that say more

```js
import { multiselect, select, separator } from '@ttylabs/sigil/components/prompt';

const target = await select({
  message: 'Deploy to',
  choices: [
    separator('Cloud'),
    { label: 'Production (us-east-1)', short: 'prod', value: 'prod', description: 'The real one.' },
    separator('Local'),
    { label: 'Docker', value: 'docker', disabled: 'Docker is not running' },
    { label: 'This machine', value: 'local' },
  ],
  loop: false,
});

const checks = await multiselect({
  message: 'Checks',
  choices: ['Type check', 'Unit tests', { label: 'Security scan', disabled: true }],
  min: 1,
  max: 2,
});
```

A `Choice` takes `disabled` (`true`, or a string that is the reason and is drawn
where a hint would be), `description` (a line under the list while the choice is
highlighted), `short` (what the answered line says, when the label is longer) and
`selected`. A `separator(label)` in `choices` is a heading and not a choice.

The cursor **steps over** a heading and a disabled choice rather than landing on
one and refusing, `initial` moves to the next choice on offer, and Home and End go
to the first and last. It wraps at the ends unless `loop: false`. A list with
nothing on offer is refused the way an empty one is. A disabled choice is never
ticked, whatever its `selected` says.

In `multiselect()`, `a` ticks every choice on offer (or clears them if they all
already are), `i` flips each one, and Ctrl-A is `a` still — the footer lists `a`
and `i`, and leaves Ctrl-A out. Enter checks `min` and
`max` — `required` is `min: 1` — and says how many it wanted: `Choose at least 2`.
Neither is checked while ticking, so a `max` of 3 does not stop the fourth Space,
only the Enter.

#### Choices under groups

```js
import { groupMultiselect } from '@ttylabs/sigil/components/group-multiselect';

const features = await groupMultiselect({
  message: 'Features',
  choices: {
    Frontend: ['React', 'Vue', { label: 'Svelte', selected: true }],
    Backend: ['Express', { label: 'Fastify', value: 'fastify' }],
  },
  required: true,
});
```

A `multiselect()` whose choices sit under named headings. The headings are rows of
their own: **Space on a group ticks every choice under it**, or clears them if they
are all ticked already, and its box is `◯` for none, `◐` for some and `◉` for all.
The box is worked out from the choices, so ticking the last one by hand turns the
group `◉`. A disabled choice is left alone by its group, and a group with nothing
on offer is skipped by the cursor.

The answer is a **flat array of the values**, in the order they are listed -- a group
is a way of picking and is not itself picked. `choices` takes `Choice`s and plain
strings (no separators: the groups are the headings), and `min`, `max`, `required`
and `loop` mean what they mean in `multiselect()`; `min` and `max` count choices,
not groups. `a` ticks every choice and `i` flips each one.

`selectableGroups: false` makes a heading only a heading: the cursor steps over it
and only the choices under it can be ticked. Groups are listed in the order the
object holds them, which for JavaScript means a group named like an array index
(`'1'`) comes before the rest.

`GroupMultiselectOptions<T>` is what `groupMultiselect()` takes.

#### A grid of checkboxes

```js
import { gridMultiselect } from '@ttylabs/sigil/components/grid-multiselect';

const targets = await gridMultiselect({
  message: 'Targets',
  columns: ['linux', 'macos', 'windows'],
  rows: ['x64', 'arm64'],
  disabled: [{ row: 'arm64', column: 'windows' }],
  selected: [{ row: 'x64', column: 'linux' }],
  count: true,
});
// [{ row: 'x64', column: 'linux' }, { row: 'arm64', column: 'macos' }, ...]
```

One set of values across the top and another down the side, a checkbox at each
crossing: what to build for, when that is a platform and an architecture. The
arrows move over the cells, **Space ticks the one under the cursor**, and Enter
accepts. Home and End go to the ends of the row.

```
? Targets
             ◐ linux    ◯ macos    ◯ windows
  ◐ x64    ❯ ◉          ◯          ◯
  ◯ arm64    ◯          ◯          -
  1 selected
  space select · a all · i invert · enter confirm
```

A heading is a place for the cursor too -- Left from the first cell is the row's, Up
from the first row is the column's -- and **Space on one ticks every cell on offer
in its row or column**, or clears them if they are all ticked already. Its box is
`◯` for none, `◐` for some and `◉` for all, worked out from the cells. `a` ticks every
cell and `i` flips each one. `selectableHeadings: false` makes the headings only
headings: the cursor never lands on one and only the cells can be ticked.

The answer is a list of `GridCell<R, C>` -- `{ row, column }`, each the `value` of
the row and the column -- **in row-major order**, whatever order they were ticked
in. `rows` and `columns` take what a choice takes: a string, or `{ label, value }`
with a `hint` or `description` (shown under the grid while the cursor is in that row
or column) and a `short` for the settled answer, `x64/lin`. Two rows, or two
columns, may not hold one `value`, since `disabled` and `selected` name them by it.

- `disabled` takes the pairs that do not exist. Such a cell is drawn `-`, skipped by
  the cursor, never ticked -- `selected` and `value` included -- and left alone by a
  heading and by `a`. A `reason` on one is what the numbered list says about it. A
  row or column with `disabled` on its choice is off whole, and a heading with
  nothing on offer is skipped.
- `selected` takes the pairs that start ticked, and a row or column whose choice is
  `selected` starts with every cell on offer in it ticked. `value` is an answer to
  start from, and replaces every `selected`. A `disabled` or `selected` pair that names
  a row or column that is not there is refused, rather than doing nothing.
- `count: true` adds a line saying how many are ticked, `3 selected`, or
  `3 of 4 selected` when there is a `max`.
- `min`, `max` and `required` mean what they mean in `multiselect()` and count cells,
  not headings; they are checked on Enter. `loop` wraps the cursor along a row or
  column, and `false` stops it at the ends.

A grid wider than the terminal shows the columns that fit, with `‹` and `›` where
there are more, and the window follows the cursor. A row label is cut to two
fifths of the line so one long row cannot push every column off the screen, and
a column label wider than the line is cut to it. A grid taller than the terminal
scrolls by rows, and only the rows on screen are built.

`GridMultiselectOptions<R, C>` is what `gridMultiselect()` takes.

#### Choosing by a key

```js
import { selectKey } from '@ttylabs/sigil/components/select-key';

const action = await selectKey({
  message: 'File exists',
  choices: [
    { key: 'o', label: 'Overwrite', value: 'overwrite' },
    { key: 's', label: 'Skip', value: 'skip' },
    { key: 'd', label: 'Show the diff', value: 'diff' },
  ],
});
```

For a short list the person already knows, where arrowing to a row is slower than
the letter they were going to press. Pressing a choice's `key` answers at once;
there is no cursor, so Up, Down and Space do nothing. It is Clack's `selectKey`,
and two options make it Inquirer's other two:

| Option     | Meaning                                                                       |
| ---------- | ----------------------------------------------------------------------------- |
| `choices`  | `{ key, label, value, hint, short, disabled }`, a `separator()`, or a string  |
| `numbered` | A choice with no `key` gets its place in the list, `1` to `9` (`rawlist`)     |
| `expand`   | Show `(y/n/a/d/h)` and the list only after `h` or `?` is pressed (`expand`)   |
| `initial`  | The key Enter takes. Marked in the list, and the capital in the `expand` line |

A key is **one character and case does not matter**: `S` answers for `s`, and
`y` and `Y` are one key, so two choices that differ only by case are refused. The
list is checked where the prompt is asked and not when a key is pressed: two
choices sharing a key, a key that is not a single character, a choice with no key
when the prompt is not `numbered`, a tenth unkeyed choice (there is no single
digit for it), or an `initial` that is not the key of a choice on offer each
reject with a `PromptError` that names the choice. `expand` keeps `h` and `?`, so
a choice may not use either; without `expand` they are ordinary keys.

A `disabled` choice stays in the list with its reason where a hint would be, its
key does nothing, and it keeps its number so the others do not shift. A
`description` and `selected` do not apply -- there is no highlighted choice to
describe and nothing to tick -- and are not on its type. The answer is a
choice's `value`, or its label when it has none, and the log keeps its `short` if
it has one. It rejects with `PromptError` where there is no terminal, like the
others.

`KeyChoice`, `KeyChoiceEntry` and `SelectKeyOptions<T>`, from
`@ttylabs/sigil/components/select-key`, are what `selectKey()` takes: a choice is a `select()`
choice without `description` and `selected`, with a `key` of one character, and an entry is a
`KeyChoice`, a separator or a string. `numbered` gives each choice with no `key` its place in the
list as one, and `expand` shows `(y/n/a/d/h)` until `h` or `?` opens the list.

#### A multiline answer

```js
import { multiline } from '@ttylabs/sigil/components/prompt';

const notes = await multiline({
  message: 'Release notes',
  placeholder: 'what changed, and why',
  initial: process.env.EDITOR_DRAFT,
  rows: 10,
});
```

Enter inserts a newline, so **Ctrl-D is what submits** — `submit` names another
key, and the footer under the field (`ctrl-d submit`) is generated from it so the
two cannot disagree. `{ meta: true, name: 'enter' }` is Alt-Enter, which is also what
Escape-then-Enter arrives as when the two are pressed in quick succession.

The field **soft wraps**: it wraps for display and the value keeps exactly the
breaks you typed, so a line too wide for the terminal is drawn over two rows and
comes back as one. Up and Down move between the rows on screen with a remembered
goal column, so Up-Up-Down comes back to the column it started in through a short
line. Home, End, Ctrl-A, Ctrl-E, Ctrl-U and Ctrl-K are the **logical line**,
which is what readline means by them; Ctrl-Home and Ctrl-End are the whole value.
Ctrl-Left, Ctrl-Right, Alt-B and Alt-F move by words and Ctrl-W and Alt-D delete
one, crossing a line break the way emacs does. Past `rows` the field scrolls and
keeps the caret visible.

> [!NOTE]
> A pasted block **keeps its line breaks here**, which is the deliberate inverse
> of `textPrompt()` — a one-line field flattens them, because obeying a break there is
> what makes a paste submit half an address. Keeping them is the entire point of
> having more than one line.

The field can number its lines, draw a gutter mark, cap how much it takes, and
highlight what it holds:

```js
import { highlightCode } from '@ttylabs/sigil/components/highlight';

const snippet = await multiline({
  message: 'Transform',
  lineNumbers: true,
  gutter: '│ ',
  charLimit: 500,
  highlight: highlightCode,
  lang: 'js',
});
```

`lineNumbers` numbers each line of the value on its first row, so a line that
soft wraps is numbered once; the caret's line is drawn in the ordinary
foreground and the rest muted, and the gutter holds two digits from the start so
the tenth line does not shift the text. `gutter` is a mark drawn on every row
after the number. Neither is part of the answer, and neither is copied with the
field's text by a selection.

`charLimit` counts what the caret steps over — grapheme clusters, with a line
break as one — so `👨‍👩‍👧` is one character. Typing at the limit inserts nothing, a
paste is cut to what fits, and a count under the field (`42/500`) turns to the
warning colour when it is full. An `initial` over the limit is refused; a `value`
over it is dropped for `initial`, the way every prompt drops a `value` it cannot
show.

`highlight` is a `Highlighter`, the one shape every highlight seam takes:
`highlightCode()` (under [Syntax highlighting](#syntax-highlighting)) is one, and
any function of the shape is another. It is handed the **whole value** and `lang`
whenever the value changes and returns spans of offsets into it, so a block comment
or a string can run over a line break. Each span's `token` becomes the class
`sigil-token-<token>` on the cells it covers; `comment`, `function`, `invalid`,
`keyword`, `number`, `string` and `type` -- and the rest of `TOKEN_ROLE` -- also
draw in a role: muted, bold, the error, accent, info, success and warning colours,
so they are coloured with no stylesheet, and any other name is a hook for one.
Where two spans overlap the later wins.

| Option        | Meaning                                                                       |
| ------------- | ----------------------------------------------------------------------------- |
| `lineNumbers` | Number each line down the left of the field                                   |
| `gutter`      | A mark drawn at the start of every row, after the number                      |
| `charLimit`   | The most characters the answer may hold, counted as clusters                  |
| `highlight`   | `(value, lang) => [{ start, end, token }]`, called whenever the value changes |
| `lang`        | The value's language, handed to `highlight`                                   |

`SubmitKey`, from `@ttylabs/sigil/components/prompt`, is `submit`: `{ name, ctrl?, meta? }`, the
key's name as `decodeKeys()` gives it and the modifiers held with it.

#### An answer written in the editor

```js
import { editor } from '@ttylabs/sigil/components/editor';

const message = await editor({
  message: 'Commit message',
  default: 'Summary line\n\nWhat changed, and why.\n',
  postfix: '.md',
  validate: (value) => (value.trim() === '' ? 'Write something' : undefined),
});
```

For a commit message or a config blob, which want the person's own editor rather
than a few lines inside the prompt. The question is drawn and **Enter opens the
editor** on a temporary file that starts with `default`; saving and quitting
answers with what was saved. A `validate` that rejects it shows the reason under
the question, and Enter reopens the editor on exactly what was saved.

The editor is `editor` if given, then **`$VISUAL`, then `$EDITOR`**, then `vi` --
Notepad, by its path under `%SystemRoot%\System32`, on Windows -- and the platform
default is offered only if it is there outside the working directory. The variables are **shell commands**, run through `sh` (`cmd.exe` on Windows)
the way git runs them, so `code --wait`, `vim -u NONE` and a quoted path with a
space in it all work; with none of them and no `vi`, the prompt rejects naming the
two variables before anything is drawn.

While the editor is open the prompt **holds nothing**: the live region is given up,
stdin is paused with raw mode off, the cursor is shown, and Ctrl-C belongs to the
editor. `Waiting for your editor to close the file…` stays on screen, which is what
shows behind an editor that opens a window, and is erased when it closes.

| Option     | Meaning                                                                              |
| ---------- | ------------------------------------------------------------------------------------ |
| `message`  | What is being asked                                                                  |
| `default`  | What the file starts with. Not a fallback: an empty file answers `''`                |
| `value`    | An answer to start from, which the file opens holding. Beats `default`               |
| `back`     | Escape goes back a step, before the editor is open. What `group()` gives a step      |
| `postfix`  | The end of the file's name, so the editor picks a syntax mode. Default `.txt`        |
| `editor`   | A command to run ahead of `$VISUAL` and `$EDITOR`, for an app with its own setting   |
| `validate` | Checks the answer; return a string to reject it with that message. May be async      |
| `signal`   | An `AbortSignal`. Honoured once the editor closes, since another program has the tty |

The answer has a byte order mark, CRLF line breaks and **one** trailing line break
taken off, which are how an editor encodes a file rather than what was written --
so an untouched `default` comes back the same from vim, which adds a final newline,
and from Notepad, which does not. The file is in a private directory of its own,
removed on every way out: an answer, a cancel, an editor that exits non-zero, and
the process exiting or being sent SIGTERM or SIGHUP while the editor is open.

An editor that exits non-zero rejects with a `PromptError` naming the command and
the code -- `:cq` in vim is that -- and one that dies of SIGINT, or exits 130, is a
cancel (`err.aborted` is `true`). `router` is refused: a router the app owns keeps
reading stdin, which would take keys out from under the editor.

`EditorOptions` is what `editor()` takes: `default`, `value`, `editor`, `postfix` and
`validate`.

#### A number

```js
import { number } from '@ttylabs/sigil/components/number';

const port = await number({ message: 'Port', min: 1, max: 65535, default: 8080 });
const ratio = await number({ message: 'Ratio', float: true, step: 0.1, min: 0, max: 1 });
```

`number()` resolves with a `number`. Up and Down step the value by `step`
(default `1`) and stop at `min` and `max`; from an empty field the first press
lands on `default`, then `min`, then `0`, and the presses after it step. A key
that cannot be part of the answer is **ignored as it is typed**, with no error
shown: digits, a leading `-` (only when `min` is unset or negative), and one `.`
when `float` is set. There is no `e`, so `1e3` cannot be written, and a paste is
filtered by the same rule. Float steps are rounded to the places they and the
current value have, so `0.2` stepped by `0.1` is `0.3` and never
`0.30000000000000004`.

Enter on an empty field answers `default`, or asks again with `Enter a number`
when there is none. An answer outside `[min, max]` shows a line naming the bound
and **is not clamped** -- the arrows clamp, Enter does not. `validate(value)`
receives the number, after the range, and may be async. `initial` starts the
field with a value to edit, and `placeholder` replaces the dimmed `default`.

The text is read by the same code as `--port 8080` on the command line, as `int`
or, with `float`, `number`: an integer past 2^53-1 is refused with the parser's
own sentence rather than rounded. A prompt with no terminal rejects with a
`PromptError`, like the others. `min`, `max`, `step`, `default` and `initial`
must be finite, and whole numbers unless `float` is set; a `step` of zero or
less, or a `min` above the `max`, rejects the prompt rather than asking it.

> [!IMPORTANT]
> A prompt **throws rather than hangs** when there is no terminal — in a
> pipeline, a CI job, or a `cron` entry. Waiting on a stdin that will never
> produce a keystroke is a hung build with no explanation, so `PromptError`
> names the question that went unanswered. `err.aborted` tells the two cases
> apart: `true` is Ctrl-C, `false` is nobody there to ask. To skip work that only
> a prompt needs, such as fetching what it would offer, ask
> [`canReadKeys()`](#sigilinput) first: it is the check every prompt makes.

`askRemotely(asker)` gives `textPrompt()`, `confirm()`, `select()` and `multiselect()`
somebody to ask when there is no terminal: the asker is handed the question --
its kind, message, choices by label, default, and a multiselect's bounds -- and
answers, declines, or returns `undefined` to say it cannot ask that, in which case
the prompt fails as above. A terminal still wins, a declined question is a
cancelled prompt, and the answer is held to the prompt's own rules (`validate`,
the choices on offer, `min` and `max`). A `password()` is never asked remotely. It
is how [`@ttylabs/mcp`](https://github.com/ttylabs/sigil/tree/main/packages/mcp) turns a prompt into an MCP elicitation.

`askRemotely` and `password` both come from `@ttylabs/sigil/components/prompt`.

`NumberOptions`, from `@ttylabs/sigil/components/number`, is what `number()` takes: `min`, `max`,
`step`, `float`, `default`, `initial`, `value`, `placeholder` and `validate`.

#### Prompts as one flow

```js
import { cancel, group, intro, isCancel, outro } from '@ttylabs/sigil/components/group';
import { confirm, select, textPrompt } from '@ttylabs/sigil/components/prompt';

intro('create-app');

try {
  const answers = await group(
    {
      name: () => textPrompt({ message: 'Project name' }),
      // a later step is handed what the earlier ones answered
      template: ({ name }) =>
        select({ message: `Template for ${name}`, choices: ['app', 'library'] }),
      ok: () => confirm({ message: 'Create it?' }),
    },
    { onCancel: (partial) => cancel('Nothing was created') }
  );
  outro(`Created ${answers.name}`);
} catch (err) {
  if (!isCancel(err)) throw err;
}
```

`group()` runs its steps in key order and resolves with an object keyed the same
way. Key order is `Object.keys()`'s, which lists a key that reads as an integer
first, so steps named `'2'` and `'1'` run `'1'` first however they were written. A
`Map` of steps runs in the order the `Map` holds them -- `new Map([['2', ...], ['1', ...]])`
asks `'2'` first -- and resolves with the same object of answers keyed by step name,
since an answer is read by its name. A `Map` cannot say which key answers what, so
`T` is `Record<string, unknown>` unless named, and then each step is checked against
the shape's values but the `Map` cannot say that every key has a step:
`group<{ port: number }>(new Map([['port', () => 3000]]))`.
A step is any function that returns a value or a promise, handed a copy of
the answers so far. Cancelling is still a `PromptError` rejection --
`isCancel(err)` is true for Ctrl-C and false for a prompt with nobody to ask --
and `onCancel(partial, err)` is called first with what had been answered. It may
throw, or return an `Error`, to replace the rejection; it cannot swallow it. A
step that fails for any other reason is rethrown untouched and `onCancel` is not
called.

**Escape goes back a step.** Each step is handed a second argument, `step`, shaped
as prompt options: `back: true` on every step after the first, and `value` -- what
the step answered last time -- whenever it is being asked again. Spread it into
the prompt and that prompt goes back on Escape and opens on its earlier answer:

```js
const answers = await group({
  name: (_, step) => textPrompt({ message: 'Project name', value: 'my-app', ...step }),
  pm: ({ name }, step) =>
    select({ message: `Package manager for ${name}`, choices: ['npm', 'pnpm'], ...step }),
  ok: (_, step) => confirm({ message: 'Create it?', ...step }),
});
```

Each key is present only when it says something, so `{ value: suggestion, ...step }`
opens on the suggestion the first time and on the earlier answer every time after.
Going back never skips a step on the way forward: every step after the one gone
back to is asked again, because a step may depend on the answer that changed. A
re-asked step's old answer is only where it opens -- a list that no longer offers
it drops it -- and a step that knows it no longer means anything can leave `value`
out of what it spreads. The screen is a transcript: what was answered before going
back stays above the question asked again. `isBack(err)` is true for the
`PromptBack` a prompt asked with `back: true` rejects with, for an app that runs its
own loop over prompts.

In TypeScript, a step that reads its argument stops `T` being inferred from what
the steps return, so name the shape: `group<{ name: string; ok: boolean }>({ ... })`.
Every step is then checked against it and each earlier answer is typed (as
optional, since the type cannot say which keys ran first).

`intro()`, `outro()` and `cancel()` each write one line to **stderr** -- a
command's data is on stdout and a session's framing must not be in it. They write
nothing when stdout or stderr is not a terminal and nothing under `--quiet`
(`quiet: true` does the same per call), and draw in the theme's roles
(`.sigil-accent`, `.sigil-success`, `.sigil-error`) inside a `.sigil-session` row.
`cancel()` says `Cancelled` when given no message.

`GroupOptions<T>` is what `group()` takes: its `onCancel` is handed the answers so far
and the `PromptError`, and may return the error to throw in its place. `GroupSteps<T>` is
the object of named functions a group is made of, each handed the answers before it
and a `GroupStep<V>`, which is `{ back: true, value }` when the group has come back to the
step and `value` is what it answered then. `FrameOptions` is what `intro()`, `outro()` and
`cancel()` take: the styled options, `quiet` and `terminal`.

#### Autocomplete

```js
import { autocomplete } from '@ttylabs/sigil/components/autocomplete';

// a static list: ranked by what is typed, with the matched letters marked
const region = await autocomplete({
  message: 'Region',
  choices: ['us-east-1', 'us-west-2', { label: 'eu-central-1', hint: 'Frankfurt' }],
  placeholder: 'start typing',
});

// a source: asked again whenever the term changes
const pkg = await autocomplete({
  message: 'Package',
  source: async (term, signal) => {
    const res = await fetch(`https://registry.example/search?q=${encodeURIComponent(term)}`, {
      signal,
    });
    return (await res.json()).names;
  },
});
```

Typing narrows the list, Up and Down move through what is left (wrapping, and
windowed to `rows` or to what the terminal has left), and **Enter answers with
the highlighted choice's `value`** — its label, if it has none. **Tab copies the
highlighted label into the field**, which is how a long name is finished without
typing the rest of it. A term that leaves nothing says `No matches` and Enter does
nothing until something is on offer. `initial` is the text the field starts with,
`placeholder` is what it shows while empty, and `validate` may be async: return a
string to refuse the chosen value with that message and keep the prompt open.

Give it `choices` **or** a `source`, not both. A static list is ranked with
`rankBy()`, and a source is the filter itself, so what it returns is shown as it
is — a source may match on something other than the label. It is called with `''`
when the prompt opens, so there is a list before anything is typed, and it may
return choices or strings, synchronously or as a promise. A choice marked
`disabled` is **left out** of what is offered, from either one, rather than shown
and refused as `select()` does: there is no cursor here to step over it, so it
would otherwise be highlighted, completed by Tab and answered on Enter. A list
that is nothing but disabled choices is refused the way an empty one is.

`signal` is aborted when the term changes and when the prompt ends, so a lookup
that can be cancelled stops costing anything the moment its answer could not be
used. A call that was aborted **never draws**, whether or not it honoured the
signal. A source that rejects shows its message under the field and the prompt
carries on: the next keystroke asks again. While a lookup is out the list on
screen belongs to an earlier term, so Enter and Tab do nothing until it answers.

**There is no debounce, because that is a trade for the caller to make.** The
signal is what makes the recipe short — wait a moment, and give up the wait if
the term has moved on:

```js
const debounced = (lookup, ms) => (term, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => lookup(term, signal).then(resolve, reject), ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), {
      once: true,
    });
  });

await autocomplete({ message: 'Package', source: debounced(search, 150) });
```

It rejects with `PromptError` where there is no terminal, like the others.

`AutocompleteOptions<T>` is what `autocomplete()` takes, and `AutocompleteSource<T>` is
its `source`: `(term, signal)` to the choices, or a promise of them.
`AutocompleteRange<T>` is what a REPL's `completer` answers -- an
`AutocompleteRangeSource`, `(line, cursor, signal)`, in place of a `source` -- when the term
is a place in a longer line: `{ from, to, items }`, where the chosen item replaces
`line.slice(from, to)`.

`@ttylabs/sigil/components/fuzzy` is the match under the ranking: `fuzzyMatch(query,
candidate)` returns a `FuzzyMatch` -- a `score`, and `matched`, the code point index of
each query character -- or nothing, and `highlightRuns(label, matched)` splits a label
into the `HighlightRun`s that matched and the ones that did not, `{ on, text }` each.

#### A REPL

```js
import { repl, wordCompleter } from '@ttylabs/sigil/components/repl';
import { replHistoryFile } from '@ttylabs/sigil/components/repl-history';

await repl({
  prompt: 'ops> ',
  completer: wordCompleter(['deploy', 'destroy', 'status', 'rollback']),
  historyFile: replHistoryFile('mycli'),
  // a function of the line, read in an effect: a signal it reads is watched too
  footer: (line) => (line.startsWith('deploy') ? 'deploy <env> [--dry-run]' : undefined),
  onSubmit: async (line, { exit }) => {
    if (line === 'quit') exit();
    else await run(line);
  },
});
```

A prompt line that comes back: `node`'s `repl` as a component, with a popup of
completions under the word being completed, a dim suggestion after the caret and a
footer under it. It knows nothing about the parser -- it is a line editor, and
`onSubmit(line)` is where the app runs the line. When `onSubmit` returns, or resolves,
the prompt is drawn again.

**It is inline first.** `repl()` draws in a live region at the bottom of the
scrollback, and each submitted line is **left in the scrollback as typed** with the
region given up before `onSubmit` runs -- so a command that calls `runApp()`, asks a
prompt or spawns an editor finds the terminal free, and what it prints stays above
the next prompt as it does in `node`. **What `console` logs while the line is up** --
a timer, a background task, any code in the same process -- is captured and written
above it, and the line is drawn again. A bare `process.stdout.write()` is not the
console and is not caught, which is [`runApp()`'s rule](docs/full-screen-apps.md#running-it).
So a test or demo that prints what the REPL drew must not do it with `console.log()`,
which writes the screen back onto itself:

```js
process.stdout.write(`${screen}\n`); // not console.log(screen)
```

A command that throws has its message written to stderr and the session goes
on; `onError` replaces that. `exit()` on the second argument ends the session once the
command returns, and `signal` rejects with its reason, as it does for a prompt.

**The same component is `Repl()`**, an element for a layout: a full-screen app puts it
in a column under its own output, focuses it, and owns what happens on `onSubmit`.
`value` may be a `State<string>` the app also writes, and `onExit` is how Ctrl-D and a
second Ctrl-C reach the app. Without it neither is the REPL's: the app's own quit still
takes Ctrl-C, and Ctrl-D, which `runApp()` leaves alone by default, does nothing -- silently, so
a shell-like layout passes `onExit: () => app.exit(0)`, as the `cloud-shell` and `chat` examples do. `popup: 'above'` opens the completions over the line rather than under
it, for a layout with its own pane below the prompt: the first item is still the one next to
the word, and the arrows mirror, so Up goes into the popup and Down comes back out. The inline
`repl()` keeps it below, since its region grows downward.

| Key        | Does                                                                                |
| ---------- | ----------------------------------------------------------------------------------- |
| Enter      | Runs the line, or takes the highlighted completion; see `isContinued`               |
| Tab        | Completes as bash does (below), or takes the row you moved to with Down             |
| Down, Up   | Move in the popup once it has a highlight, and walk the history otherwise           |
| Right, End | Take the dim suggestion when the caret is at the end of the line                    |
| Escape     | Puts the popup and the suggestion away until the next edit                          |
| Ctrl-R     | Searches the history; Enter puts the match in the line without running it           |
| Ctrl-S     | The same search the other way: from the oldest line, or forward from a Ctrl-R match |
| Ctrl-C     | Clears the line; on an empty one says how to leave, and a second leaves             |
| Ctrl-D     | Leaves on an empty line, and deletes under the caret otherwise                      |

Ctrl-S is the line's, like Ctrl-R: an app that binds it elsewhere (a save) loses it while an
embedded `Repl()` has the focus, unless it passes `historySearch: false`, which turns both keys
off together and leaves them to whatever is around the line. The rest are the text field's keys. `help: true` lists them under the line, from the
same table that dispatches them.

**`highlight`** draws the line as code while it is typed: it takes `TextArea()`'s
`Highlighter`, and `lang` is handed to it as its second argument, so
`highlight: highlightCode, lang: 'ts'` colours a TypeScript REPL. It is asked about the
whole text -- the rows held by `isContinued` and the line, joined with `\n` -- so a template
literal or a block comment that runs over a row is one span, and the line is left in the
scrollback in the same colours. The dim suggestion is not highlighted. A highlighter that
throws is reported once to `onError` and the line is drawn plain from then on.

**Completion** is `autocomplete()`'s source contract with a range:
`(line, cursor, signal) => { from, to, items }`, where `items` are the strings or
choices `autocomplete()` takes and `line.slice(from, to)` is what the chosen one
replaces. It is asked after every edit, and `signal` is **aborted the moment the line
changes**, so an answer that arrives late is thrown away whether or not the provider
honoured it. A provider that answers at once is applied at once; one that returns a
promise has the popup closed until it lands. `wordCompleter(words)` is one over a
fixed list, ranked with `rankBy()`, and completes whichever word the caret is in -- wrap
it to complete only the first (`(line, cursor, signal) => /^\s*\S*$/.test(line.slice(0,
cursor)) ? words(line, cursor, signal) : undefined`); anything with a parser behind it
is written against the same signature.

**Tab completes the way bash does.** The items that begin with what is typed -- compared
exactly, case included -- are the matches. With **one**, Tab completes it. With
**several**, it completes as far as they agree: `dep` becomes `deploy`, while `de`
stays `de` when `deploy` and `destroy` both begin with it, and Tab then leaves the popup
open for you to choose. Tab takes a row only once you have moved to one with Down or Up
(Enter takes it too, and does not submit). The dim suggestion is exactly what Tab would
insert, so it is not drawn where the matches agree on nothing more. An item that does
not begin with the word -- a fuzzy match -- is listed in the popup and is never inserted
and never counted. No space is added after a unique completion; a provider that wants
one puts it in the item's `value`.

```js
completer: async (line, cursor, signal) => {
  const from = line.lastIndexOf(' ', cursor - 1) + 1;
  const res = await fetch(`/complete?q=${encodeURIComponent(line.slice(from, cursor))}`, { signal });
  return { from, to: cursor, items: await res.json() };
},
```

**Multiline is a callback.** `isContinued(text)` is asked on Enter with the lines so
far joined by `\n`; `true` opens another line under a `... ` prompt, and the whole is
one `onSubmit` and one history entry. There is no bracket or quote matching: what a
finished line is belongs to the language.

**`newline`** names a key that puts a line break in the line where Enter would run it:
`newline: 'alt+enter'`, or a list of keys that each do it, `['shift+enter', 'alt+enter']`.
The line is cut at the caret and what was before it is held above,
as `isContinued` holds a row; the whole is still one `onSubmit` and one history entry.
There is no default, because Shift-Enter is the same byte as Enter in a terminal without the
Kitty keyboard protocol, and Alt-Enter is an escape and a return, which a terminal can send
(Terminal.app and iTerm2 only with Option set to act as Meta or Esc+). `'shift+enter'` fires
only where the terminal was asked for the protocol (`runApp(App, { keyboard: true })`) and
granted it, which `app.input?.keyboard.get()` says, so list it beside `'alt+enter'` rather
than instead of it. The key must be one the
line does not already answer: the first binding wins, so `'enter'` or `'up'` here is never reached.
Backspace at the start of the line joins it back onto the row above, caret at the join, so a
line broken by mistake is mended in one key -- a row `isContinued` held is joined the same way.
The rows above are edited by nothing else: Up and Down do not go into them (Up while a line is being written over
rows does nothing rather than throw them away for the history), and Ctrl-C clears the whole.

**History** is in memory, and `historyFile` keeps it in a file -- `replHistoryFile(name)`
is where an app's belongs, under the XDG state directory. The file is append-only, one
JSON string a line, written in one `O_APPEND` write, so **two REPLs of one app at once
do not lose each other's lines**; it is cut back to `historySize` (1,000) lines on load
under a lock when it has grown a quarter past that, and a second REPL reads what the
first appended at its next prompt. A line that is blank or the same as the one before it
is not recorded. A file that cannot be used is reported once to `onError` and the history
carries on in memory. `createHistory()` is the same thing on its own, to share between
REPLs in one process.

**The person running the app can turn history off, or move it.** `replHistoryFile()` reads
an environment variable per app, named from the name it is given -- `MYCLI_HISTORY` for
`replHistoryFile('mycli')`, `MY_CLI_V2_HISTORY` for `my-cli.v2`, `ACME_DEPLOY_HISTORY` for
`@acme/deploy` -- and it means what `NODE_REPL_HISTORY` means to Node. Unset is the usual
place; **set and empty** (or blank) is no file, so lines stay in memory and nothing is
written; **anything else is the file to use** instead, with a `~` expanded and a relative
path taken from the working directory. It is read once, when `replHistoryFile()` is called.

```sh
MYCLI_HISTORY= mycli repl             # not saved
MYCLI_HISTORY=~/work/.history mycli repl
```

An app picks its own name with `replHistoryFile('mycli', { env: 'MY_TOOL_HISTORY' })`, or
gives its users no switch with `{ env: false }`. Two names can derive one variable (`a-b` and
`a_b` are both `A_B_HISTORY`) and nothing can catch it, since a process knows one app's name;
an app that may sit beside another of the kind picks its own. A name that derives a variable
another program already reads -- `node-repl` is Node's `NODE_REPL_HISTORY`, and `psql`,
`sqlite` and `python` are theirs -- throws a `TypeError` saying to pass an `env`, since a person
who set it for that program would otherwise move your app's history too; `{ file: 'other' }` in the same object is
the file in its state directory, as the second argument `replHistoryFile('mycli', 'other')`
always was. `replHistoryEnv('mycli')` answers the variable's name, for the app's own help
to print. It applies to **`replHistoryFile()` only**: a path an app hands to `historyFile`
itself is its own choice and nothing in the environment moves it. A variable names one file,
so an app that keeps two under one name gives each its own `env`.

**Where nobody is typing** -- input that is not a terminal, output that is not, or
`accessible: true` -- it reads lines from stdin with no editing, popup or footer, so
`echo 'deploy prod' | mycli repl` runs `deploy prod` and ends. No prompt is written to
a stdin that is not a terminal, and no history is kept. This is the one place it differs
from the prompts, which refuse a stdin that is not a terminal: a prompt would read the
pipe as its answers, and a REPL over a pipe is the point.

From `@ttylabs/sigil/components/repl`, `ReplOptions` is what `repl()` takes: the props of `Repl()`
-- `ReplProps` -- without the ones the runner owns, and `onSubmit`, `stdin`, `signal`, `historyFile`
and `historySize` on top. `onSubmit(line, context)` is handed a `ReplContext`: `exit()` ends the REPL
once the line returns and `signal` is aborted when the REPL is given up. `onExit` is told why it
ended, a `ReplExit`: `'eof'` for Ctrl-D on an empty line and `'interrupt'` for a second Ctrl-C. `footer` returns
a `ReplFooter`, which is a string, an element or `undefined` for no line. `createRepl(props)` returns a
`ReplController`: `element`, `line`, `history`, `settle()`, and `takeTypeAhead()` with
`typeAhead(items)`, which carry what was typed after a line ended over to the next line's prompt.
From `@ttylabs/sigil/components/repl-history`, `HistoryOptions` -- `file`, `max` and an `onError` told
what a read or a write of the file threw -- is what `createHistory()` takes, and
`ReplHistoryFileOptions` -- `file` and `env` -- is the second argument of `replHistoryFile()`.

#### A REPL over the app's own commands

```js
import { commandRepl } from '@ttylabs/sigil/components/command-repl';
import { replHistoryFile } from '@ttylabs/sigil/components/repl-history';

const { exitCode } = await commandRepl({ schema, historyFile: replHistoryFile('mycli') });
process.exitCode = exitCode;
```

Its history is `repl()`'s, and so is the way to turn it off: `MYCLI_HISTORY=` keeps it in
memory, as above, wherever `historyFile` came from `replHistoryFile()`.

`repl()` with the app's parser behind it: each line is split the way a shell would
split it -- quotes and backslashes, and nothing expanded -- and run through `main()`
as the program's argv. A mistake is the parser's message, `main()` renders it and the
prompt comes back. It takes everything `repl()` takes but `onSubmit`, and `settings`,
`locale` and `importModule` as `main()` does; the prompt defaults to the program's
name.

**It completes from the schema.** Tab and the popup offer the subcommands of the
command the line is in, and the aliases they publish in their name string -- never one
given only by the `alias` property, which help leaves out too -- the options of the
whole chain once a `-` is typed, nearest first, and the `choices` of an option or an
argument once the cursor is on its value (`true`/`false` and `yes`/`no` for a `bool`
and a `yesno`). Nothing `hidden` is offered. A completed word is quoted for where it
goes and followed by a space.

**The footer is the usage of the command being typed**, without the program's name:
`deploy [options] <env>`, the command's description under it, and the argument or
option the cursor is on picked out and described. It follows the line as it is
typed, before the space after a command's name.

**It imports only what the line names.** A command's options live in its module, and
a module may do things at top level, so a command is imported once a line names it and
has rested there a moment -- `db migrate` imports `db/migrate.js` and nothing beside it,
which is the rule argv parsing follows. The other commands of a level are listed by what
the parser knows without loading them: a placeholder's name and `desc`, and a routed
directory's `commands.json`.

**`help`, `exit` and `history` are commands.** `help [command]` is the parser's own,
`exit` (or `quit`) ends the session, and `history [count]` lists the lines entered so far.
They go on a copy of the schema, so they complete, show their usage and answer `--help`
like the rest -- and an app's own command of any of those names wins, so they are only
added where it left the name free. A quote left open, or a backslash at the end of a
line, goes on to the next line, as it does in a shell.

**Each line is a fresh `main()`**, so what a hook did to a registry on one line is gone
on the next, and `--help` and `--version` print and come back to the prompt. A command
that calls `process.exit()` ends the process, REPL and all -- nothing intercepts it.
`process.exitCode` is put back to what it was before the session when it ends, and the
last command's exit code is what `commandRepl()` resolves with, for the caller to make
the process's or not.

**A child that inherits stdin shares the REPL's pipe.** A command that starts a child with
`stdio: 'inherit'` hands it the REPL's stdin, and a mounted node or executable extension is
started exactly that way. On a terminal that is the point: the child has the keyboard while
it runs. On a pipe it is two problems. The child can read the lines the REPL was going to
run next. And `inherit` makes the pipe blocking for both processes, so a REPL whose read
exactly fills Node's 64 KiB buffer then stops -- timers, spinners and all -- until the writer
sends another byte or closes the pipe. A command meant to run under a piped REPL gives its
child a stdin of its own, `stdio: ['ignore', 'inherit', 'inherit']` or a pipe it writes to.
A spawned extension always inherits, so a script piped into `mycli repl` should not run one;
run it as `mycli <extension> ...` instead.

**`commandLine()` is the same pieces without the inline prompt**, for an app that
places `Repl()` in a layout of its own -- a full-screen shell with a transcript above
the prompt and a help pane under it:

```js
import { commandLine } from '@ttylabs/sigil/components/command-repl';
import { Repl } from '@ttylabs/sigil/components/repl';
import { helpView } from '@ttylabs/sigil/help';

const line = await commandLine({
  schema,
  session: { exit: () => app.exit(), history: () => history.entries },
});

Repl({
  completer: line.completer,
  isContinued: line.isContinued,
  onSubmit: async (text) => {
    const { format, value } = await line.run(text, { stdout: transcript, stderr: transcript });
    if (format === undefined && value !== undefined) {
      present(value); // a table, say, from what the command returned
    }
  },
});
// a help pane: the full help for the command the line is in
const pane = (text, cursor) => helpView({ contexts: [...line.at(text, cursor).contexts] });
```

`completer` is `Repl`'s completer. `at(line, cursor)` says where the cursor is: the
`contexts` the line reaches, innermost first, which is what `helpView()` describes, the
`argument` or `option` under the cursor and whether it is on the option's `value`, and
the `usage` the inline footer draws. Called in an effect, it runs again when a module
the line named has been read. `run(line, { stdout, stderr })` runs the line through
`main()` with its output sent where it is told -- see `stdout` under `main(opts)` -- and
resolves with `{ exitCode, format, value }`: the exit code, what the command's `run()`
returned, and the output format the line selected, if any. `value` is `undefined` where
no command ran (`--help`, a parse error), where it threw, and where it returned nothing.
Where `--json` or another format was selected, `main()` wrote the serialized `value` to
`stdout` -- or reported to `stderr` why it could not, with a non-zero `exitCode` -- and
`format` names it, so a host that draws `value` itself checks `format === undefined`
first. A command that set `process.exitCode` and returned data resolves with both. `lastExitCode` keeps the code a line left even when
it rejected, which it does only where `errorHandler` is `false`. `session` adds `exit` (`quit`) and `history`, acting on
it; without one a line runs the app's commands and `help`. `commandRepl()` is
`repl()` over this, so the two cannot come to disagree.

`run()` clears `process.exitCode` before a line and puts it back after, so one line's
failure is not the next's. Call `line.end(code)` when the app ends and a line still
running then writes `code` to the process when it finishes, in place of putting back what
it found: the host has said what the process exits with, and a Ctrl-C that ends the app
mid-command stays an exit of `130` even when the command goes on to fail. Pass the code
the app ended with -- `app.exited` is where `runApp()` hands it over. `end()` also stops
waiting on any module a place asked for, as `line.dispose()` does alone; neither makes the
object unusable, and a line that starts afterwards restores as it always did. A host that
sets a code while a line runs and does not call `end()` is put back over, since a value
cannot say who wrote it.

Lines may overlap: the code is saved when the first starts and put back when the last
finishes, in whichever order they finish, so two lines running at once leave the app's code
where it was. Each line resolves with **its own** code where its `main()` chose one -- a
rendered error's, help's or the completion installer's -- however many others are running and in whichever order they
finish. What `main()` does not choose is the one limit: a command that writes
`process.exitCode` itself is writing a value every running line shares, so a code it sets
that way is read back reliably only when it is the one line running. A line running alone
reads the process's code as ever. `end(code)` throws a
`TypeError` for a code that is not an integer, and so does `app.exit(code)`, so
`app.exited.then((code) => line.end(code))` never hands `end()` a code it refuses.

`CommandLineOptions` is what `commandLine()` takes, and `CommandReplOptions` what
`commandRepl()` does: `schema`, `importModule`, `locale` and `settings`, the first also a
`session` and the second `repl()`'s options but `onSubmit`. `CommandLineSession` is the
`exit()` and `history()` the REPL's own commands act on, and `CommandLineOutput` is where a run's
`stdout` and `stderr` go. A run resolves with a `CommandLineResult`, `exitCode` and, where
there is one, the `value` the command returned and its `format`, and `commandRepl()` with a
`CommandReplResult`, which is the `exitCode` the session ended on. `CommandLine` is what
`commandLine()` makes. `at(line, cursor)` returns a `CommandLinePlace`: the `contexts`
the line reaches, the `argument` or `option` under the cursor, whether it is on a
`value`, and the `usage` the footer shows, a `Usage` of `parts` -- each a `UsagePart`, its
`text` and whether the cursor is `current` on it -- and the command's `desc` and the
`detail` of what the cursor is on.

#### A list

```js
import { list } from '@ttylabs/sigil/components/list';

const tags = await list({ message: 'Tags', initial: ['cli', 'node'] });
const hosts = await list({ message: 'Hosts', separator: /[\s,]+/ });
```

One line, split on a separator and returned as a `string[]` -- what a set of tags
or hostnames wants, and a poor fit for `multiselect()`, which needs every option
known in advance. The field is the line `textPrompt()` draws, shown exactly as typed; it
is read as a list when Enter is pressed, and the settled line shows the entries.

| Option        | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `message`     | What is being asked                                                              |
| `separator`   | A string (matched literally) or a `RegExp`. Default `','`                        |
| `initial`     | What the field starts with: a string as it is, or an array joined by `separator` |
| `default`     | An array answered when the line holds no entries; shown dimmed when it is empty  |
| `placeholder` | Shown dimmed while the field is empty, in place of `default`                     |
| `validate`    | Receives the entries; return a string to reject the answer with that message     |

Every entry is **trimmed**, and an entry with nothing left in it is **dropped**:
`'a, b,, c,'` is `['a', 'b', 'c']`, and `' , ,'` is `[]` rather than `['']`. Repeated
entries are kept, and there is no quoting -- an entry cannot contain its own
separator. An empty line answers `default` if there is one, and `[]` if not;
`validate` is where a minimum or a maximum number of entries is enforced.

A `RegExp` separator is matched wherever it matches, so `/[\s,]+/` takes commas and
spaces alike. Its `g` and `y` flags are ignored, a match with nothing in it is not a
separator, and a capture group is not an entry. An empty-string separator rejects
the prompt, as does an `initial` array that would not come back out of its own line
(an entry holding the separator, say). `splitList(line, separator)` and
`joinList(items, separator)` are exported for applying the same rule to a value that
did not come from a prompt. A pasted block is flattened onto the line, like
`textPrompt()`'s.

`ListOptions` is what `list()` takes: `default`, `initial`, `value`, `placeholder`,
`separator` and `validate`.

#### Autocomplete multiselect

```js
import { autocompleteMultiselect } from '@ttylabs/sigil/components/autocomplete';

const regions = await autocompleteMultiselect({
  message: 'Regions',
  choices: ['us-east-1', 'us-west-2', 'eu-central-1', 'ap-south-1'],
  required: true,
  max: 3,
});
// ['us-east-1', 'eu-central-1']
```

`autocomplete()` with a tick box on each row, for an answer that is several of them.
It takes the same `choices` or `source`, `initial`, `placeholder` and `rows`, and
`required`, `min` and `max` as `multiselect()` does.

**Space ticks or unticks the highlighted choice, and Enter confirms what is ticked**
— not the highlighted row. That makes Space a key rather than a character, so a space
cannot be typed into the field; one in a pasted term goes in. Tab still copies the
highlighted label into the field.

**Ticks survive the term changing.** They belong to the choices, not to the list on
screen, so narrowing the list past a ticked choice does not untick it, and Enter
answers with it all the same. The line under the list says how many are ticked and how
many of those the term is hiding (`Selected: 3, 1 not shown`); clearing the term brings
the rows back with their ticks. `min` and `max` count the hidden ones too. That line
says nothing until something is ticked; the footer under it names Space and Enter.

A choice is ticked **by its `value`**, compared as a `Map` compares keys — strings and
numbers, or the same object. A `source` that builds a new object for the same thing on
every lookup should give the choice a primitive `value`. The answer is in the order of
`choices`; for a `source`, which has no order to speak of, it is the order they were
ticked in. `selected: true` starts a choice ticked in `choices` and is ignored in a
source's results, which are asked for again on every keystroke and would otherwise tick
it again after it was unticked. `validate` is handed the array of values. As with
`autocomplete()`, a `disabled` choice is left out, and Space waits for a lookup in
flight (the rows on screen belong to an earlier term) while Enter does not (it answers
with what is ticked).

`AutocompleteMultiselectOptions<T>` is what `autocompleteMultiselect()` takes: the
options of `autocomplete()` less `value` and `validate`, and `min`, `max`, `required`, a
`value` that is a list and a `validate` that is handed the list of chosen values.

#### A masked text field

```js
import { maskedText } from '@ttylabs/sigil/components/masked-text';

const phone = await maskedText({ message: 'Phone', template: '(###) ###-####' });
const key = await maskedText({
  message: 'Licence key',
  template: 'KKKK-KKKK-KKKK',
  slots: { K: { match: /[a-z0-9]/i, transform: (char) => char.toUpperCase() } },
});
```

A line that follows a template. The field is drawn with its shape -- `(___) ___-____` --
and only the slots take input: the fixed characters are drawn and skipped over, so
typing `5551234567` gives `(555) 123-4567`. The answer is the **formatted** text, which
is what was on screen; the raw characters are `applyMask(template, answer).raw`.

| Option        | Meaning                                                                       |
| ------------- | ----------------------------------------------------------------------------- |
| `message`     | What is being asked                                                           |
| `template`    | The shape of the answer. A slot character takes input and any other is drawn  |
| `slots`       | Slots of your own, by the single character that stands for each in `template` |
| `initial`     | What the field starts with, read the way a paste is; may leave slots empty    |
| `default`     | Answered when nothing was typed. It has to fill the template; shown dimmed    |
| `placeholder` | Shown dimmed while nothing has been typed, in place of the blank template     |
| `validate`    | Receives the formatted answer; return a string to reject it with that message |

The slots a template understands are `#` for a digit, `A` for a letter, `N` for a
letter or a digit, `H` for a hex digit and `*` for any character that is not
whitespace -- ASCII, because these are for codes and numbers (`MASK_SLOTS` lists
them). A slot of your own is a `RegExp` tested against one character, or
`{ match, transform }` where `transform` rewrites what was kept: an upper-casing
slot for a licence key, or `''` to refuse the character after all. `slots` wins over
the built-in ones where they share a character. A backslash makes the next character
fixed, so `'\\#'` is a literal `#`; a template with no slot, or ending in a backslash,
rejects the prompt.

Typing fills the slot the caret is on and moves to the next one, over any fixed
characters between, and a character the slot does not accept is ignored. Typing
**overwrites** rather than pushing what follows along, because a pushed character
would have to fit the slot it lands in. Backspace empties the slot before the caret
and steps onto it, crossing a fixed character in one press, Delete empties the slot
under it, and Left, Right, Home and End move by slot. Enter answers once every slot is
full and says `Fill in every blank` otherwise.

A paste is read from the caret, left to right: a character goes into the slot it is
at if it fits and is dropped if not, and the template's own fixed characters are
passed over where they come -- so `(555) 123-4567` and `555.123.4567` fill the same
slots, and `+1 555` in `+1 ###` is not taken to start with a `1`. `applyMask(template,
text, slots?)` is that rule on its own, returning `{ complete, dropped, raw, value }`
for a value that did not come from a prompt.

`MaskedTextOptions`, from `@ttylabs/sigil/components/masked-text`, is what `maskedText()` takes, and is
the table above. A `MaskSlot` is a `RegExp` or `{ match, transform? }`, and `applyMask()` returns an
`Applied`: `{ complete, dropped, raw, value }`.

#### A path

```js
import { path } from '@ttylabs/sigil/components/path';

const file = await path({ message: 'Which config?', extensions: ['json', 'yaml'] });
const out = await path({ message: 'Output directory?', directory: true, root: process.cwd() });
```

A text field that completes against the file system. **Tab** fills in as much of
the path as every candidate in the directory being typed agrees on, a list of the
candidates sits under the field, and Up and Down walk it (through a position with
nothing highlighted, so there is a way back to "what I typed"). A directory
completes with a separator on the end so typing carries on into it. Enter takes
what is typed; Enter on a highlighted file takes the file, and on a highlighted
directory fills it in and keeps asking.

| Option        | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `message`     | What is being asked                                                              |
| `directory`   | Offer and complete directories only                                              |
| `extensions`  | Offer only files with these extensions (`'json'` or `'.json'`); directories stay |
| `hidden`      | Offer dotfiles. Off by default, and a segment typed with a leading `.` asks      |
| `root`        | Where a relative path starts. Default: the working directory                     |
| `initial`     | What the field starts with                                                       |
| `placeholder` | Shown dimmed while the field is empty                                            |
| `validate`    | As `textPrompt()`: return a string to reject the answer with that message        |
| `rows`        | How many candidates are shown at once                                            |

The answer is the path **as typed**, with two exceptions: `~` is expanded (through
`sigil/paths`, so it means what it means everywhere else in the library), and when
a `root` was given a relative path is resolved against it and comes back absolute.
`validate` receives that same string. Nothing checks that the path exists --
`directory` and `extensions` narrow the list and not the answer, because whether a
path has to exist is the app's rule and a prompt for where to _write_ wants the
opposite; `validate` is where an app says so.

Each directory is read once per prompt and cached, and a directory that cannot be
read -- missing, not a directory, no permission -- simply has no candidates.

This is the field. The picker that browses the tree is the next section.

`PathOptions`, from `@ttylabs/sigil/components/path`, is what `path()` takes, and is the table above.

#### A file picker

```js
import { filePicker } from '@ttylabs/sigil/components/file-picker';

const file = await filePicker({ message: 'Which config?', extensions: ['json', 'yaml'] });
const dir = await filePicker({ message: 'Output directory?', directory: true, confine: true });
```

`path()` is for someone who knows the name; this is for someone who does not. A list
of what is in a directory, with the directory shown beside the question. **Right**
goes into the highlighted directory, **Left** or **Backspace** comes back out onto
the one just left, **Enter** goes into a directory and chooses a file, and Up and
Down wrap like `select()`'s (Home, End, Page Up and Page Down go further). **`.`**
shows or hides dotfiles. The answer is the entry you land on, as an absolute path.

| Option       | Meaning                                                                          |
| ------------ | -------------------------------------------------------------------------------- |
| `message`    | What is being asked                                                              |
| `directory`  | Choose a directory: files are not listed, a `.` row is the directory itself      |
| `extensions` | Offer only files with these extensions (`'json'` or `'.json'`); directories stay |
| `hidden`     | Show dotfiles from the start; `.` toggles them either way                        |
| `root`       | Where it starts. Default: the working directory                                  |
| `confine`    | Left and Backspace stop at `root` instead of going to its parent                 |
| `loop`       | Whether the highlight wraps. Default `true`                                      |
| `validate`   | As `path()`: return a string to reject the answer with that message              |
| `rows`       | How many entries are shown at once                                               |

`directory`, `extensions` and `hidden` are `path()`'s and are decided by the same
function, so the two agree about what is on offer. With `directory`, Enter chooses
the highlighted directory (Right is what goes into it), and the first row is `.`,
the directory being looked at -- so an empty directory can still be the answer.
`confine` is a navigation rule and not a sandbox: a link inside `root` that points
outside it is followed, so an app that has to refuse a path puts the check in
`validate`. Each directory is read once per prompt, a directory that cannot be read
lists nothing, and sizes and types are not shown, as in `path()`. At a file system
root (`/`, or a Windows drive such as `C:\`) Left has nowhere to go.

`FilePickerOptions` is what `filePicker()` takes: `directory`, `extensions`, `hidden`,
`root`, `confine`, `loop`, `rows`, `value` and `validate`.

#### Sort

```js
import { sort } from '@ttylabs/sigil/components/sort';

const order = await sort({
  message: 'Run the steps in this order',
  choices: ['lint', 'build', 'test', 'deploy'],
});
// ['lint', 'test', 'build', 'deploy']
```

For an answer that is a permutation rather than a choice: a priority list, a
build order, the order middleware runs in. It starts from the order `choices`
is in and returns every value, **in the order the person left them**.

**Space picks the highlighted row up, Up and Down then carry it** (the highlight
goes along), and Space puts it down; with nothing in hand Up and Down move the
highlight, wrapping unless `loop: false`. Home and End send a carried row to the
top or the bottom and Page Up and Page Down carry it a screen at a time; with
nothing in hand they move the highlight. **Enter answers** whether or not a row
is still in hand, so it stays where it was carried to. Alt or Shift with Up or
Down moves a row one place without picking it up, for a hand that knows the keys.
A carried row stops at either end rather than wrapping. The footer follows the
grab: `space grab · enter confirm` with nothing in hand, and `↑/↓ move · space drop
· enter confirm` while a row is carried.

A choice marked `disabled` is **pinned**: it keeps its place in the list, the
highlight steps over it, it cannot be picked up, and the rows around it move past
it. It is still in the answer, in its place. A list with nothing that can be moved
is refused the way an empty one is.

| Option    | Meaning                                                                  |
| --------- | ------------------------------------------------------------------------ |
| `message` | What is being asked                                                      |
| `choices` | What to put in order, as strings or `Choice`s, in the order it starts in |
| `initial` | Which row starts highlighted, by index into `choices`                    |
| `loop`    | Whether the highlight wraps. Default `true`                              |
| `rows`    | How many rows the list may take. Default: what the terminal has left     |

The rows are numbered, and a list longer than the screen is windowed to follow
the highlight. It rejects with `PromptError` where there is no terminal, like the
others.

`SortOptions<T>`, from `@ttylabs/sigil/components/sort`, is what `sort()` takes: `choices`,
`initial`, `loop`, `rows` and `value`.

#### Toggle

```js
import { toggle } from '@ttylabs/sigil/components/toggle';

const enabled = await toggle({
  message: 'Notifications',
  active: 'enabled',
  inactive: 'disabled',
  initial: true,
});
// true
```

A setting with two named states, for the case where the states are not an answer
to a question: `confirm()` is "yes or no" with `y` and `n`, and "notifications:
on or off" has no yes in it. It returns a boolean, `true` for the active state.

Both states are shown, **the inactive one on the left and the active one on the
right**, like a switch, with a marker on the current one. **Left chooses the
inactive state and Right the active one; Tab, Shift-Tab and Space flip to the
other.** Enter answers. Up, letters and anything held with Ctrl or Alt do
nothing. Once answered the line is the question and the name of the state chosen.

| Option     | Meaning                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| `message`  | What is being asked                                                            |
| `active`   | What the `true` state is called. Default `on`, translated through the catalog  |
| `inactive` | What the `false` state is called. Default `off`, translated the same way       |
| `initial`  | The state it starts in. Default `false`                                        |
| `signal`   | An `AbortSignal`, as for every prompt: it rejects with the signal's own reason |

A name that is blank or holds a line break, two states with the same name and an
`initial` that is not a boolean are refused with a `PromptError` before anything
is drawn. Where the question and both states do not fit on one line the states
go on a line of their own under it. It rejects with `PromptError` where there is
no terminal, like the others.

`ToggleOptions`, from `@ttylabs/sigil/components/toggle`, is what `toggle()` takes: `active` and
`inactive` name the two states, and `initial` or `value` is the one it opens in.

#### Spinner

```js
import { createSpinner } from '@ttylabs/sigil/components/spinner';

const spinner = createSpinner({ text: 'Resolving' }).start();

spinner.text = 'Compiling';
spinner.write('compiled foo.js'); // stays, above the spinner
spinner.succeed('Compiled 2 files');
```

`succeed`, `fail`, `warn`, and `info` each stop and leave one marked line.
`stop()` erases and leaves nothing.

`frames` takes one of the sets below, each with the interval it looks right at,
or an array of your own (at 80 ms unless `interval` says otherwise). `interval`
beats a set's own. A frame holding a control character -- a tab, a bell, an escape
sequence -- throws a `TypeError` when the spinner is created: it is drawn as one
thing and sized as another, so the label beside it would not stay where it is.

```js
import { ARC, createSpinner } from '@ttylabs/sigil/components/spinner';

createSpinner({ frames: ARC, text: 'Resolving' }).start();
```

| Set            | Frames                | Interval |
| -------------- | --------------------- | -------- |
| `DOTS`         | `⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏` | 80 ms    |
| `LINE`         | `- \ \| /`            | 130 ms   |
| `ARC`          | `◜ ◠ ◝ ◞ ◡ ◟`         | 100 ms   |
| `CIRCLE`       | `◴ ◷ ◶ ◵`             | 120 ms   |
| `GROW`         | `▁ ▃ ▄ ▅ ▆ ▇ ▆ ▅ ▄ ▃` | 120 ms   |
| `ARROW`        | `← ↖ ↑ ↗ → ↘ ↓ ↙`     | 100 ms   |
| `BOUNCING_BAR` | `[    ]` `[=   ]` …   | 80 ms    |

The default is `DOTS`, or `LINE` where `unicodeSupported()` says the terminal
cannot be trusted with braille -- a Linux console, `TERM=dumb`, or a Windows
console that is not one of the known ones. `ascii: true` or `false` decides it
outright, and `env` and `platform` name the terminal to ask about. Frames you pass
always win, so an app that wants `ARC` where it can and ASCII where it cannot says
`frames: unicodeSupported() ? ARC : LINE`.

Every frame of a set is the same width, and every set that is not ASCII is one
cell, so the text after it never moves. That is why there is no emoji set: an
emoji is two columns on a terminal that knows it is one and one on a terminal that
does not. More sets -- dots variants, a star, a triangle, sand, a toggle -- are
data in the registry rather than code in the package, so they cost nothing until
`sigil add spinner-frames` copies them in.

`Spinner`, from `@ttylabs/sigil/components/spinner`, is what `createSpinner()` returns: `start()`,
`stop()`, `succeed()`, `fail()`, `warn()`, `info()`, `write()`, `text` and `spinning`.

#### Progress

```js
import { createProgress } from '@ttylabs/sigil/components/progress';

const bar = createProgress({ text: 'Copying', total: files.length });

for (const file of files) {
  await copy(file);
  bar.tick();
}

bar.done('Copied');
```

The bar sizes itself to a third of the terminal, between 10 and 40 columns,
unless given a `barWidth`. A cell fills once the work has reached it, so the bar
is full only when the work is done, and it agrees with the percentage, which
also rounds down. `filled` and `empty` change the two characters, and one that
holds a control character throws a `TypeError` when the bar is created, as it does
for `createMultiProgress()`.

Pass `rate: true`, `eta: true` or both for the pace and the time remaining beside
the percentage -- `10 files/s  ETA 9s`, with `unit: 'files'` naming the unit. Both
come from an estimator that averages over a time window (`window`, 5000 ms by
default) rather than over the last tick, so a number that would jump settles
instead. They are drawn only on a terminal: a rate in a log would be a different
line every time. `createRateEstimator()`, `formatDuration()` and `formatRate()` are
exported if you want the arithmetic without the bar.

Both degrade the same way. Piped, there is nothing to animate, so a spinner
writes one line per **change** and a bar one line every `step` percent — not
one per tick (`step` is a whole number of percent: a fraction is rounded, and
anything below 1 is every percent):

```
Resolving
Compiling
compiled foo.js
✔ Compiled 2 files
Copying 0%
Copying 50%
Copying 100%
```

##### Several bars

```js
import { createMultiProgress } from '@ttylabs/sigil/components/multi-progress';

const group = createMultiProgress({ eta: true, rate: true, unit: 'kB' });

await Promise.all(
  packages.map(async (pkg) => {
    const bar = group.add({ text: pkg.name, total: pkg.size });
    for await (const chunk of download(pkg)) {
      bar.tick(chunk.length);
    }
    bar.done(`${pkg.name} installed`);
  })
);

group.done();
```

One live region holds every bar, because two cannot share the bottom of the
screen. Each bar is added and finished on its own, and has its own estimate; the
bars start in one column however long the labels are. A finished bar stays in the
frame so the group ends as a summary -- `keep: false` writes its line above the
frame and drops the row instead, for a list longer than the screen. `bar.stop()`
takes a bar out without a trace; `group.done()` leaves what is there and gives the
terminal back, `group.stop()` erases it, and `group.write(line)` prints above the
bars.

Piped, there are no bars and no frame: each bar writes a labelled line of its own
every `step` percent, so six interleaved downloads can still be followed. `step`
is read as the single bar reads it: a whole number of percent, a fraction
rounded, and anything below 1 every percent. A label on those lines, and on
the line `keep: false` writes, has its control characters removed and a tab or a
line break turned into a space, so a styled one shows its parameters.

```
react 0%
typescript 0%
react 50%
typescript 50%
react installed 100%
```

`Progress` and `ProgressOptions`, from `@ttylabs/sigil/components/progress`, are what
`createProgress()` returns and takes: `tick()`, `done()`, `stop()`, `write()`, `current`, `total` and
`text`. `RateEstimator` is what `createRateEstimator(options)` returns -- `update(value)`, `rate()`,
`eta(remaining)` and `reset()` -- and `RateEstimatorOptions` is its `window` and a `now` clock. From
`@ttylabs/sigil/components/multi-progress`, `MultiProgress` and `MultiProgressOptions` are what
`createMultiProgress()` returns and takes, and `add(options)` returns a `MultiProgressBar` -- the members of a
`Progress` but `write()`, which is the group's, and with `finished` -- from `MultiProgressBarOptions`:
`text`, `total` and `unit`.

#### Stopwatch and timer

```js
import { stopwatch, timer } from '@ttylabs/sigil/components/clock';
import { createSpinner } from '@ttylabs/sigil/components/spinner';
import { effect } from '@ttylabs/sigil/signals';

const watch = stopwatch().start();
const spin = createSpinner({ text: 'Installing...' }).start();

effect(() => {
  spin.text = watch.live ? `Installing... ${watch.text}` : 'Installing...';
});

// ...and a countdown before something proceeds
const countdown = timer(5000, { format: 'clock' }).start();
if (await countdown.done) {
  deploy();
}
```

Signals first and a view second, because the readout is meant to sit beside
something else. `elapsed` (and `remaining` on a timer) are milliseconds read off
the clock, so they are right whenever they are asked; `text` is the same time
written out. Read inside an effect, either one re-runs once a tick, which is the
whole of the reactive part. `start()`, `pause()` and `reset()` do what they say,
and `view()` is the readout as an element, for a tree of your own.

`format` is `'words'` (`42s`, `3m 05s`, `2h 10m`, worded by the catalog so a
locale can change the units), `'clock'` (`00:42`, `03:05`, `2:10:00`, which is
digits and not translated) or a function from whole seconds, whose result is drawn as plain
text on one line: an escape sequence in it is removed, so a style in it is dropped. A stopwatch rounds
down and a timer rounds up, so a timer with 400 ms
left says `1s` and `0s` only when it is over. `tick` is how often the readout is
redrawn, a second by default, and lands on the boundary rather than a tick after
the last redraw. `timer(ms)` takes a duration in milliseconds, and its `done`
promise settles `true` when it runs out or `false` if you `cancel()` it.

Only the **readout** is quiet. On a terminal that repaints, a clock wakes once a
tick; piped, under reduced motion, and under `--quiet` it sets no timer and
`view()` draws nothing, because a stopwatch in a log would say `0s` once, which is
a wrong number rather than a missing one. The count and the countdown still work:
`elapsed` is correct and `done` still settles, since the action a countdown is
for has to happen whether anybody is watching. `live` says whether a readout would
be drawn. A pending timer keeps the process alive, because somebody is waiting on
it; the redraw does not.

`ClockOptions` is what `stopwatch()` and `timer()` take -- `format`, `tick`, `now` and the
mount options `quiet`, `reducedMotion` and `terminal` -- and `ClockFormat` is the `format`:
`'clock'`, `'words'` or a function. `Clock` is what the two have in common: `elapsed`,
`text`, `live`, `running`, `start()`, `pause()`, `reset()` and `view()`. `Stopwatch` is a
`Clock`, and `Timer` is a `Clock` with `remaining`, `finished`, `done` and `cancel()`.

#### Log

```js
import { log } from '@ttylabs/sigil/components/log';

log.step('Installing dependencies');
log.info('Using the lockfile from the last run');
log.success('Installed 42 packages');
log.warn('left-pad is deprecated');
log.error('Could not write the cache:\npermission denied');
log.message('see https://example.com/docs', { symbol: '→' });
log.success('Deployed', { host: 'a.example.com', ms: 412 });
```

Leveled status lines: a glyph, a colour and a message. **This is not the `DEBUG`
logger** in `src/debug/`, which is developer output and says nothing unless asked.
`log` is what a command tells the person running it, and it speaks by default.

Every line goes to **stderr**, whatever its level. A command's `run()` returns
data and a serializer prints it to stdout, so a status line there would land in
the middle of `mycli --format json | jq`.

- The glyph is drawn in a theme role (`.sigil-info`, `.sigil-success`,
  `.sigil-warn`, `.sigil-error`, and `.sigil-accent` for `step`); the message is
  left in the terminal's own colour. Colour follows **stderr's** capability, so
  `mycli > out.json` keeps the lines coloured on a terminal and a file gets none.
- A message with several lines, or one that wraps, keeps its continuation lines
  under the first line's text. A line written to a file is not wrapped.
- A line printed while a spinner, a progress bar or a prompt is on screen lands
  **above** it, and the frame is put back underneath.
- `--quiet` drops `info`, `success`, `step` and `message`. `warn` and `error` are
  never dropped, since neither is progress.
- `ascii: true` swaps in `LOG_SYMBOLS_ASCII`, and `symbols: { warn: '!!' }`
  replaces one glyph. Nothing here detects a terminal that needs ASCII; the
  caller chooses.

`createLog({ terminal, ascii, symbols, quiet, theme, timestamp })` builds one over
another terminal; `log` is the process's.

##### Fields and timestamps

```js
log.info('deployed', { host: 'a', ms: 412 });
// ℹ deployed host=a ms=412

log.warn('rejected', { reason: 'bad input\n! forged line' });
// ⚠ rejected reason="bad input\n! forged line"

const stamped = createLog({ timestamp: 'iso' });
stamped.error('Failed', { host: 'b' });
// 2026-10-30T18:50:17.547Z ✖ Failed host=b
```

Every level takes a second argument of fields, and `message()` takes them as
`{ fields }` beside its `symbol`. They are written after the message as `key=value`
pairs separated by a space, in the order the object has them, drawn in the muted
role. It is a plain-text shape a person can grep and a tool can split, and it is
**not** a JSON mode: a `log` that writes JSON lines would be a different feature.

- **A field cannot start a second line.** A key or value is written bare when it is
  a plain word. If it is empty or holds a blank, a quote, `=`, a backslash or a
  control character it is quoted, and inside the quotes the line feed is `\n`, the
  tab `\t`, and every other control character, `ESC` and the Unicode line
  separators `\uXXXX`. A message with several lines keeps them; the fields are
  only ever on one.
- A value that is not a string is `String()` of it, except an object or array,
  which is its JSON, a `Date`, which is its ISO form, and an `Error`, which is its
  message. `undefined` leaves the field out, so `{ host: opts.host }` says nothing
  without a host. A value that cannot be serialized is written as `String()` rather
  than throwing from a status line.
- The fields share the last line of the message when they fit, and go under it when
  they do not. A file has no width, so they are always on the message's line.
- `timestamp: true` writes the **local** time, `18:50:17`, before the glyph;
  `'iso'` writes the instant in **UTC** (`2026-10-30T18:50:17.547Z`), which is what
  a file read elsewhere wants; a function takes a `Date` and returns the text, with
  any line break or control character in it replaced by a space. Off by default.
  It is an option of the logger rather than of a call: a stamp on some lines of a
  log is one a reader cannot rely on. `now` replaces the clock, for a test.
- A line the quiet axis drops reads neither the clock nor a field, so `--quiet`
  behaves as it did. `log.stream` takes no fields and writes no stamp.
- The two helpers behind it are `formatLogFields()`, for text in the same shape
  somewhere else, and the `logView()` that draws a line.

##### Streaming

```js
await log.stream.info(model.tokens()); // an async iterable of strings
await log.stream.warn(child.stderr); // or of Buffers
```

`log.stream` has the same six methods, each taking text that has not all arrived:
a string iterable, an async iterable, or `Uint8Array` chunks (decoded as UTF-8,
with a character cut across two chunks put back together). It returns a promise
that settles when the source is drained.

- **A line is written as soon as it is final.** Text is wrapped to the terminal's
  width as it comes; a line leaves once the next word proves it is full or a
  newline ends it. The last line is held while the word on it may still be growing
  and is written when the stream ends. Lines land above a spinner or bar exactly as
  `log.info()` does, and the glyph leads the first line with the rest hanging under
  its text.
- **A long line costs its length once.** A row that is final is cut off the line
  as it is handed out, so a chunk costs the row being built and the chunk, not
  the line so far: a minified document with no newline in it streams in time
  linear in its size.
- **Chunks can be cut anywhere.** A word, an escape sequence (`ESC[3` then `1m`)
  or a multi-byte character split between chunks wraps the same as the whole text
  would. The text's own colours are kept, closed at the end of each line and
  reopened on the next. Unlike `log.info()`, which draws its message in the
  terminal's colour, a stream keeps the SGR it is given; a terminal with no colour
  gets none.
- A file is not wrapped, and a line ends where the text says it does.
- **The wrapper is published on its own.** `createStreamWrapper(width)`, from
  `@ttylabs/sigil/components/log-stream`, returns a `StreamWrapper`: `push(chunk)`
  takes the next chunk, cut anywhere, and returns the lines that are final, and
  `end()` returns what was held back.
- A **quiet** run drains a stream and writes nothing, except for `warn` and
  `error`. If the source throws, what arrived is written and the promise rejects
  with that error.

`LogOptions` is what `createLog()` takes -- `timestamp`, `now`, `symbols`, `ascii`, `quiet`,
`terminal` and the styled options -- and `Log` is what it makes, which `log` is one of. A
`LogTimestamp` is `true`, `'iso'`, `'time'` or a function from a `Date`. `LogFields` are the
key-value pairs after a message, and `LogMessageOptions` is what `log.message()` takes
beside its text: `symbol` and `fields`. `LogSymbols` is the glyph in front of each kind of
line -- `error`, `info`, `step`, `success` and `warn` -- which `LOG_SYMBOLS_ASCII` is the
plain set of, and `LogExtras` is what `logView()` is given around a message: the `time`
before it and the `fields` after it, written, and the `width` to lay it out in.
`LogSource` is what a stream is fed, and `LogStream` is `log.stream`: the six methods,
each taking one.

#### Tasks

```js
import { skip, taskLog, tasks } from '@ttylabs/sigil/components/tasks';

await tasks([
  {
    title: 'Installing',
    async task({ message }) {
      message('Fetching 12 packages');
      await install();
      return 'Installed 12 packages'; // replaces the title on the settled line
    },
  },
  { title: 'Linking', task: () => skip('already linked') },
  { title: 'Seeding', enabled: false, task: seed }, // no line, never run
  {
    title: 'Building',
    async task({ log }) {
      // a window of the subprocess's output in place of the spinner
      const window = log({ limit: 6 });
      await window.stream(spawn('tsc').stdout);
    },
  },
]);
```

`tasks()` runs the list **in order**, each under a spinner, and resolves with how
each task ended. A task that returns a string settles on it in place of its
title; one that returns `skip(reason?)` settles as `ℹ title (skipped: reason)`;
one that throws leaves `✖ title` on screen, runs nothing after it, and rethrows
to the caller. A title or a message is text, not styling: a control character in
one is not written, so a styled one shows its parameters, piped or not.

##### Side by side, and subtasks

```js
await tasks(
  [
    {
      title: 'Installing',
      // a task that is only a group returns its subtasks
      task: ({ tasks }) =>
        tasks(
          packages.map((name) => ({
            title: `Fetching ${name}`,
            task: ({ signal }) => fetchPackage(name, { signal }),
            retry: { tries: 2, delay: 500 },
          })),
          { concurrency: 3 }
        ),
    },
    { title: 'Generating types', task: generate },
  ],
  { concurrency: 2 }
);
```

```
✔ Generating types
⠹ Installing
  ✔ Fetching react
  ⠹ Fetching typescript
  ⠹ Fetching vite
```

- **`concurrency`** is how many tasks run at once: 1 by default, any positive
  integer, or `Infinity`. Every running task has a row, and every row is in one
  live region driven by one timer -- so a spinner per task, which would evict
  each other, is never what you get.
- **A task that finishes leaves the frame and is written above it**, so lines
  land in the order tasks finished, and the frame is only as tall as what is
  running. When even that does not fit the screen, the rows that do not fit are
  cut and the last row says `… 7 more running`.
- **`context.tasks(list, { concurrency, failFast })`** runs subtasks one level
  further in, as deep as you nest it. While the parent runs its subtasks are
  shown under it, settled ones included. A parent that succeeds collapses to its
  one line; a parent that fails keeps every subtask below its `✖` line, as each
  one ended.
- **A subtask's failure fails its parent** because it rejects `context.tasks()`,
  and nothing else decides it: a parent that catches the rejection settles
  however it returns. A skipped subtask does not skip its parent.
- **`failFast`** is `true` by default: the first failure starts nothing new,
  aborts `context.signal` for the tasks still running, waits for them, and
  rethrows the first error. A task that rejects with the abort settles as
  `ℹ title (cancelled)`. With `failFast: false` every task runs, each failure
  stays on screen, and the list rejects with an `AggregateError` holding every
  failure in list order.
- **`retry`** on a task is a number of further attempts, or
  `{ tries, delay }`. The row reads `title (retry 1 of 2)` while it tries again,
  and a window it opened starts over. A `skip()` is not retried, nor is a task
  cancelled by a sibling's failure.

Piped, there is no frame: each task writes a line when it starts and one when it
settles, indented under its parent, in the order it happened. Where tasks run
side by side their lines interleave, so a line of a task's output is labelled
with its title (`Fetching react: 200 OK`), and a subtask's lines carry its
parent's (`✔ Installing: Fetching react`) instead of an indent that would place
them under the wrong one. A quiet run writes nothing, and still runs the tasks
and rejects.

`taskLog()` is the window a task writes a subprocess's output to, and works on
its own:

```js
const log = taskLog({ title: 'Building', limit: 6 });

child.stdout.on('data', (chunk) => log.message(String(chunk)));
child.on('close', (code) => (code === 0 ? log.success('Built') : log.error('Build failed')));
```

While it runs, the title is shown with the most recent `limit` lines under it
(6 by default). `success()` collapses all of it to one `✔` line. `error()` marks
the title `✖` and leaves **everything** the process printed below it, up to
`retain` lines (1000 by default). `stream()` feeds it from an async iterable —
a child's `stdout` is one — joining a line that arrives split across chunks.

Piped, there is no window to repaint, so the title is written once, each line as
it arrives, and a settled line at the end. A quiet run writes nothing.

From `@ttylabs/sigil/components/tasks`, `Task` is `{ title, task(context), enabled?, retry? }`, a
`TaskRetry` is `{ tries, delay? }`, and `TaskListOptions` is `tasks()`'s `concurrency` and
`failFast`, which `TasksOptions` adds to a spinner's options. `task()` is handed a `TaskContext`:
`message()`, `log()`, `signal`, and `tasks()` for subtasks, which resolves with a `TaskOutcome[]` --
each `{ title, outcome: 'skip' | 'success', reason? }`. What a task returns is a `TaskResultValue`:
nothing, the text to settle on, a `Skip` from `skip()` or its subtasks' outcomes. `taskLog()` takes
`TaskLogOptions` -- `title`, `limit` and `retain` -- and returns a `TaskLog`: `message()`, `stream()`,
`success()`, `error()` and `settled`.

#### Table

```js
import { table } from '@ttylabs/sigil/components/table';

table(rows, {
  columns: [
    { header: 'File', key: 'file', maxWidth: 20 },
    { header: 'Size', key: 'size', align: 'right' },
  ],
});
```

```
File          Size
index.js    1.2 kB
日本語.js    48 kB
🙂emoji.js    3 kB
```

Every one of those lines is exactly 18 columns wide. Columns are sized and
padded with `stringWidth()`, so CJK text and emoji line up where counting
characters would not, and `maxWidth` truncates on grapheme clusters rather
than slicing a surrogate pair in half. No borders — a table in a build log
sits next to everything else that was printed, and rules around it are noise.

`tableView(rows, options)` is the element tree behind the string above, for a
component that wants the cells rather than the text.

A cell is text, and its escape sequences are removed whole: a string holding a
colour draws as its plain words and the column is sized for them. A cell that has to keep
its own styling -- a [badge](#badge) -- is a `TableCellView` instead, the
`{ element, width }` every `*View()` returns: the column is sized by its
`width`, the tree is aligned by `align`, and it is cut at `maxWidth`. A view is
built at whatever colour level it was asked for, so pass the same `colorLevel`
to it and to the table if you override either.

`TableOptions`, from `@ttylabs/sigil/components/table`, is what `table()` takes: `columns`, `gap`,
`indent`, `head`, and the styled options. A column's `align` is an `Align`, `'left'`, `'right'` or
`'center'`.

#### Select a row

```js
import { selectRow } from '@ttylabs/sigil/components/select-row';

const deployment = await selectRow({
  message: 'Which deployment?',
  rows: [
    { name: 'web', region: 'eu-west', age: 12 },
    { name: 'api', region: 'us-east', age: 3 },
  ],
  columns: [{ key: 'name' }, { key: 'region' }, { key: 'age', align: 'right' }],
});
// { name: 'api', region: 'us-east', age: 3 }
```

"Pick a deployment from this list" where a deployment is more than a label: a
`select()` would mean flattening the columns into one string and padding them by
hand. The `columns` are `table()`'s own -- the same `Column`, measured the same
way, inferred from the first row's keys when not given -- so one declaration
prints a table and asks about one. It returns **the row exactly as it was passed
in**, an object or an array.

Up and Down move a cursor over whole rows (there is no cell cursor), wrapping
unless `loop: false`; Home and End go to the ends and Page Up and Page Down a
screen at a time. **Enter answers.** A table longer than the screen is windowed to
follow the cursor, the heading stays on screen however far it scrolls, and a line
under the rows says where in the table the cursor is.

**A digit sorts by that column** (the first nine): pressing it again reverses the
order and a third time puts the rows back as they came, with an arrow on the
heading. The cursor stays on the row it was on, wherever the sort sends it, and a
cell with no value -- missing, `null`, `NaN`, an invalid `Date` -- is placed last
whichever way the column runs. The sort is built in and reads the values the rows
hold: numbers, bigints, dates and booleans order as what they are, so `9` comes
before `10`, and anything else orders as text, case folded and then by code unit.
That is not locale-aware, because that needs `Intl`; a column that wants a locale,
a version or a size with a unit gives its own `compare(a, b)`, and `sortable:
false` takes a column out of it. The footer names the digits that sort and no
other -- `enter pick · 1/3 sort` where the second column is not sortable.

**A cell may be a `TableCellView`**, as in `table()` -- `badgeView()` is the usual
one -- and is measured, aligned and cut the same way. A view has no order of its
own, so the default sort puts it after every value, both ways, and a column of
nothing but views gets no digit unless it gives a `compare` (which is handed the
views as the rows hold them, so `{ ...badgeView('FAIL'), rank: 2 }` sorts by
`rank`) or says `sortable: true`. The answered line is text, so it leaves a view
out; `short` is how a row whose view matters says what it was.

| Option    | Meaning                                                                      |
| --------- | ---------------------------------------------------------------------------- |
| `message` | What is being asked                                                          |
| `rows`    | What to pick from, as objects or arrays. Never changed                       |
| `columns` | `Column`s as for `table()`, each with an optional `compare` and `sortable`   |
| `gap`     | The columns between one column and the next. Default 2                       |
| `head`    | Whether to draw the heading row. Default: when any column has a `header`     |
| `initial` | Which row starts under the cursor, by index into `rows`                      |
| `loop`    | Whether the cursor wraps. Default `true`                                     |
| `height`  | How many body rows the table may take. Default: what the terminal has left   |
| `short`   | What is left on the answered line. Default: the row's cells, comma separated |

`height` is named for what it is because `rows` is the data here, as it is for
`table()`. A sortable heading keeps two columns back for its arrow, so turning a
sort on does not move the columns; widths are measured over every row, so they do
not move as the window does either. It rejects with `PromptError` where there is
no terminal and for an empty `rows`, like the others.

`SelectRowOptions<R>`, from `@ttylabs/sigil/components/select-row`, is what `selectRow()` takes:
`rows`, `columns`, `gap`, `head`, `height`, `initial`, `loop`, `short` and `value`.

#### Note

```js
import { note } from '@ttylabs/sigil/components/note';

console.log(
  note('Your project is ready.\n\n  $ cd my-app\n  $ npm install', {
    title: 'Next steps',
  })
);
```

```
╭─ Next steps ───────────╮
│ Your project is ready. │
│                        │
│   $ cd my-app          │
│   $ npm install        │
╰────────────────────────╯
```

A framed message, for the "next steps" panel or the warning that has to be seen.
It shrinks to its message and is wrapped at the terminal's width (or `width`), so
a short note is a short box. Line breaks, blank lines and indentation are kept;
wide characters and emoji are measured in columns, so the border stays straight.
Escape sequences in the message are dropped -- colour is the variant's, not the
text's.

| Option       | Meaning                                                                   |
| ------------ | ------------------------------------------------------------------------- |
| `title`      | A heading set into the top border                                         |
| `titleAlign` | `left` (default), `center` or `right`                                     |
| `variant`    | `note` (default), `info`, `success`, `warning` or `error`                 |
| `border`     | `round` (default), `single`, `double`, `bold` or `ascii`                  |
| `width`      | The widest the block may be, never under 5. Defaults to `terminalWidth()` |
| `indent`     | How far the block is indented                                             |

The variants colour the border, the title and the message through the theme's
roles -- `.sigil-info`, `.sigil-success`, `.sigil-warn` and `.sigil-error`, which
now set `border-color` beside `color` -- so a theme restyles them like anything
else, and `.sigil-note-error` and its siblings are the narrower hook for one
variant. A plain `note` takes no role at all. Nothing is coloured at colour
level 0, so a variant is then told apart by its title, which is worth setting.

Unless `border` is given the border is rounded, and falls back to ASCII where
`unicodeSupported()` says the terminal cannot be trusted with box drawing -- the
Linux console, `TERM=dumb`, and Windows consoles not known to cope. `env` and
`platform` override what it reads.

Like `table()` it returns a string and the caller does the writing, which also
puts it on the result side of `--quiet`. `noteView()` is the element tree behind
it, for an app that wants one inside its own tree. There is no live form: a note
is static, so `console.log(note(...))` already is one.

`NoteOptions`, from `@ttylabs/sigil/components/note`, is what `note()` and `noteView()` take:
`title`, `titleAlign` -- a `NoteTitleAlign`, `'left'`, `'center'` or `'right'` -- `variant`, `border`,
`indent` and `width`.

#### Badge

```js
import { badge, badgeView } from '@ttylabs/sigil/components/badge';
import { table } from '@ttylabs/sigil/components/table';

console.log(`${badge('PASS', { variant: 'success' })} 148 tests in 2.1s`);

console.log(
  table([
    ['@ttylabs/sigil', badgeView('PASS', { variant: 'success' })],
    ['@ttylabs/cli', badgeView('FAIL', { variant: 'error' })],
  ])
);
```

A few characters on a coloured ground -- `PASS`, `FAIL`, `beta` -- for a table
cell or a line of text. The label is drawn as given, with a column of padding each
side, in the colour of the variant's theme role: `success`, `warning`, `error` and
`info` are `.sigil-success`, `.sigil-warn`, `.sigil-error` and `.sigil-info`, and
`neutral` (the default) takes no role, so it is the terminal's own foreground
inverted. The role's colour becomes the background by `.sigil-badge { inverse: true }`,
so a theme that recolours `.sigil-success` recolours its badges, and
`.sigil-badge-error` and its siblings are the narrower hook for one variant. There
is no colour option: the colours are the theme's.

Where there is no colour -- a pipe, `NO_COLOR` -- the inverse is gone and padding
alone would leave `PASS` indistinguishable from the text beside it, so the padding
becomes brackets: `[PASS]`. Both take two columns, so a badge is the same width
either way. A badge holds both forms and the framework's sheet shows one by the level
the renderer draws at, so it is right whatever level it was built at. Escape sequences and line breaks in the label are dropped, and an empty
label draws nothing.

`badge()` returns a string and the caller does the writing, which puts it on the
result side of `--quiet`, like `table()` and `note()`. **In a table, use
`badgeView()`**: a string cell has its escape sequences removed, so a styled
`badge()` string would lose its colour. A `table()` cell may be any
`{ element, width }` -- a `TableCellView` -- and the table sizes the column by the
`width`, aligns the tree by the column's `align`, and cuts it at the column's
`maxWidth`. A cascade built without the framework's sheet draws both forms, as
` PASS [PASS]`.

**`Badge` is the live form**, for a badge that changes -- a trend, a build status:

```js
import { Badge } from '@ttylabs/sigil/components/badge';

Badge({
  label: () => `${change.get() > 0 ? '+' : ''}${change.get()}%`,
  variant: () => (change.get() >= 0 ? 'success' : 'error'),
});
```

`label` and `variant` each take a value, a `State` or a `Computed`, or a function
of signals, as a chart's data does. It is one box holding the two forms, written to in
place when what it reads changes -- their text and their variant classes, nothing
rebuilt -- and what it draws is `badgeView()`'s, padding and level 0 brackets
included. Plain values start no effect. `colorLevel` is not read, since the
renderer's level decides, and `class` and `props` are the box's own -- except
`props.href`, which goes on the label, since a box paints no link.

`BadgeOptions` is what `badge()` takes: the styled options and a `variant`, a
`BadgeVariant` -- `'neutral'`, `'success'`, `'warning'`, `'error'` or `'info'`.
`BadgeProps` is what the `Badge` element takes: `label` and `variant`, each a
`BadgeSource<T>` -- a value, anything with a `get()`, or a function returning one, so a
badge follows live data -- and `class` and `props` for its box.

#### Rule

```js
import { rule } from '@ttylabs/sigil/components/rule';

console.log(rule({ label: 'Results', width: 32 }));
console.log(rule({ align: 'left', label: 'Results', width: 32 }));
console.log(rule({ width: 32 }));
```

```
─────────── Results ────────────
── Results ─────────────────────
────────────────────────────────
```

A divider across the terminal's width (or `width`), with an optional label set
into the line. The label is one line -- escape sequences are dropped and white
space is collapsed -- and is measured in columns, so wide characters and emoji
keep the rule the width it was asked to be. It is cut with an ellipsis where it
would not fit, and left out where there is no room for the line around it.

| Option  | Meaning                                                                   |
| ------- | ------------------------------------------------------------------------- |
| `label` | Words set into the line                                                   |
| `align` | `center` (default), `left` or `right`                                     |
| `line`  | `single` (default), `double`, `bold` or `ascii`                           |
| `role`  | `muted` (default), `accent`, `info`, `success`, `warn`, `error` or `none` |
| `width` | How many columns it spans. Defaults to `terminalWidth()`                  |

A rule is dim by default, because it is there to separate things and not to be
read, and the label is bold and **not** dim. Any other role colours the line and
the label both. The theme reaches it the usual way: `.sigil-muted` and the other
roles for the colour, `.sigil-rule-line` and `.sigil-rule-label` for one part,
`.sigil-rule` for the row. The character is not CSS -- there is no `content`
property to carry one -- so it is `line`, which falls back to ASCII where
`unicodeSupported()` says the terminal cannot be trusted with box drawing, as
`note()` does; `env` and `platform` override what it reads.

Like `note()` it returns a string and the caller does the writing, which puts it
on the result side of `--quiet`. `ruleView()` is the element tree behind it, for
an app that wants one inside its own tree; its width is fixed when it is built,
so a layout that resizes builds it again.

From `@ttylabs/sigil/components/rule`, `RuleOptions` is what `rule()` takes: `width`, `label`, `align`
-- a `RuleAlign`, `'left'`, `'center'` or `'right'` -- `line`, a `RuleLine` (`'single'`, `'double'`,
`'bold'` or `'ascii'`), and `role`, a `RuleRole` (`'accent'`, `'error'`, `'info'`, `'muted'`,
`'none'`, `'success'` or `'warn'`). `ruleView()` returns a `RuleView`: `{ element, width }`.

#### Diff

```js
import { diff } from '@ttylabs/sigil/components/diff';

console.log(
  diff({ old: 'one\ntwo\nthree\n', new: 'one\nthree and a half\nthree\n' }, { width: 32 })
);
```

```
@@ -1,3 +1,3 @@
1 1  one
2   -two
  2 +three and a half
3 3  three
```

A diff of two texts, or of a unified patch (`{ patch }`, as `diff -u` and
`git diff` print one), drawn with the removed lines in the error role, the added
lines in the success role and the context muted. Inside a line that was edited,
the words that changed are set in bold, so `foo(1)` against `bar(1)` shows which
word moved and not only that the line did. `diff()` returns a string and the
caller does the writing, like `rule()`, so it ignores `--quiet`; `diffView()` is
the element tree behind it, and also says which layout it ended up with and which
rows each hunk took.

| Option        | Meaning                                                         |
| ------------- | --------------------------------------------------------------- |
| `layout`      | `unified` (default) or `side-by-side`                           |
| `width`       | How many columns it spans. Defaults to `terminalWidth()`        |
| `lineNumbers` | Number the lines. Defaults to `true`                            |
| `context`     | Lines kept around a change when given two texts. Defaults to 3  |
| `intraline`   | Set the edited words apart. Defaults to `true`                  |
| `highlight`   | `(text, lang) => HighlightSpan[]`, the hook `multiline()` takes |
| `lang`        | The texts' language. Defaults to each file name's extension     |
| `wrap`        | A long line: `columns` (default), `words`, or `none` to cut it  |
| `offset`      | With `wrap: 'none'`, the columns scrolled past. Defaults to 0   |

Side by side needs `DIFF_SIDE_BY_SIDE_MIN_WIDTH` (60) columns and draws unified
below it, so the same call is safe in a narrow terminal. A line wider than its room
is folded onto the rows below, under the code and not the gutter: by columns unless
`wrap` says otherwise, at a space with `words`, which drops the run of spaces the
fold lands in, and not at all with `none`, which cuts the line at the edge with `…`.
Wide characters are measured as the columns they take. A tab is four columns.

The diff is computed here, by Myers' algorithm, and is exported on its own:
`diffLines()` and `diffSequence()` give the edit script, `diffHunks()` the hunks
with their context, `parsePatch()` reads a patch, `hunkPatch()` writes one hunk
of it back, and `diffInline()` finds the changed words of two lines. Past about two
thousand edits `diffSequence()` stops searching and reports the middle as replaced,
which is a correct script and not the shortest one.

`parsePatch()` keeps what it read as well as what it understood: each file's
`header`, from `diff --git` to its first hunk, and each hunk's `source`, exactly as written
-- a CRLF file's `\r` and `\ No newline at end of file` included -- and each line
says whether it is its side's last with no newline after it (`noNewline`). A file
git begins with `diff --git` is kept without hunks too, so a binary file
(`binary: true`), a rename and a mode change are there to be listed. That is what
lets one read serve both showing a patch and acting on it: `diffView({ files })`
draws the files without reading the patch again, and `hunkPatch(file, hunk)`
writes one hunk under its file's header as a patch of its own, which is how a
hunk is staged:

```js
import { diffView, hunkPatch, parsePatch } from '@ttylabs/sigil/components/diff';
import { execFileSync } from 'node:child_process';

const files = parsePatch(execFileSync('git', ['diff', '--no-color'], { encoding: 'utf8' }));
const [file] = files;
const { element } = diffView({ files });

// `git add -p`, for the first hunk
execFileSync('git', ['apply', '--cached', '-'], { input: hunkPatch(file, file.hunks[0]) });
```

A hunk that was not read from a patch, such as one from `diffHunks()`, is written
from its lines and its file's names.

`hunkLinesPatch(file, hunk, selected, { reverse })` writes some of a hunk's lines
instead -- `git add -p`'s `e`, which is lazygit's line staging. `selected` names lines
of `hunk.lines` by position. A selected added or removed line is written as it is;
one that is not is left as the file the patch applies to has it, so an added line is
dropped and a removed line is written as context, and the counts are written again
from what is left. `reverse` is for unstaging with `git apply --cached --reverse`,
where the file applied to is the hunk's new side and the two kinds trade places. It
returns `undefined` where no added or removed line is selected, and throws where a
patch cannot say what was asked: a line added after one that has no newline and was
not selected, and part of a file the patch creates or deletes (`new file mode`
with `reverse`, `deleted file mode` without). No context is added, so
a hunk read with none (`-U0`) is written with none, as `hunkPatch()` writes it.

```js
import { hunkLinesPatch } from '@ttylabs/sigil/components/diff';

// the first line of the hunk's changes, and nothing else
const changed = file.hunks[0].lines.findIndex((line) => line.kind !== 'context');
execFileSync('git', ['apply', '--cached', '-'], {
  input: hunkLinesPatch(file, file.hunks[0], [changed]),
});
```

`highlight` is the seam every component shares, so `highlight: highlightCode` is
enough. It is called with a whole side of the diff -- the old text and the new
text, or the two sides of a hunk when the input is a patch -- so a span can run
across lines, and with the side's language: `lang`, or else the extension of the
file's name, so each file of a `git diff` is read in its own language and a new
file's `/dev/null` side takes the other side's. The tokens it names become the
classes `sigil-token-<name>` on the cells they cover. On an added or removed line a
token is drawn in its own role (`keyword`, `string`, `comment` and the rest of
`TOKEN_ROLE`); on a context line it stays muted. The theme reaches the
view through the roles and through `.sigil-diff-add`, `.sigil-diff-remove`,
`.sigil-diff-context`, `.sigil-diff-change`, `.sigil-diff-number`,
`.sigil-diff-marker` and `.sigil-diff-hunk`. At colour level 0 the colours and the
bold are gone and the `+` and `-` markers say which side a line is on.

`DiffOptions` is what `diff()` takes: `context`, `layout`, `width`, `wrap`, `lineNumbers`,
`intraline`, `lang`, `highlight`, `offset`, `env`, `platform` and the styled options. A `DiffInput` -- two texts, a
`patch`, or `files` -- is what `diff()` and `diffView()` are asked to show. A patch is read
into `DiffFile`s, each with its `hunks`; a `DiffHunk` has its `DiffLine`s, and
`hunkLinesPatch()` takes `HunkLinesOptions`, `{ reverse }`. `diffSequence()` returns the
edit script as `DiffChange`s, each a `DiffOp` -- `'add'`, `'equal'` or `'remove'` -- and
the item. `diffView()` returns a `DiffTree`: the `element`, the `layout` it chose, and
where each hunk was drawn, as `DiffTreeHunk`s.

#### Diff view

```js
import { diffStops, hunkPatch } from '@ttylabs/sigil/components/diff';
import { DiffView } from '@ttylabs/sigil/components/diff-view';
import { State } from '@ttylabs/sigil/signals';

const content = new State({ patch }); // what `git diff` printed
const current = new State(0);
const view = DiffView({ content, current, props: { 'flex-grow': 1 } });

// Space, on the panel around it: stage the hunk under the cursor
const stop = diffStops(content.get())[current.get()];
if (stop?.hunk) {
  stage(hunkPatch(stop.file, stop.hunk)); // git apply --cached -
}
```

`diff()` and `diffView()` draw a diff once, for a width they are told. `DiffView` is
the element for acting on one, beside `diffView()` as `ListView` is beside `list()`:
its width is the layout's, it scrolls, and it has a cursor that stops on each hunk.
Every row sits behind a one-cell mark, blank except for the current hunk's rows,
which are marked `▌` in the accent role -- `>` in ASCII -- so the current hunk is
plain at colour level 0 too. `]` and `[` move the cursor and scroll its hunk into
view, with the file's `---` and `+++` above it where they fit; a click on any row of
a hunk, its `@@` row included, makes it current where it is, without scrolling; the
arrows, Page Up and Down, Home and End scroll. A line too long for the view is wrapped at words,
with the spaces a fold lands in dropped, so a padded table row does not become
rows of nothing; `w` keeps each line on one row instead, cut at the edge with `…`,
and the left and right arrows then scroll every line sideways together, eight
columns a press, as far as the widest line that has been in view; Home and End go
back to the start of the lines. The line numbers and the markers stay put, and so
do the `---`, `+++` and `@@` rows, which say which file and where.
`describeDiffView(router, view)` describes the keys for a `keyHelp()` footer.

Give it `lines` -- a `{ cursor, selected }` pair of `State`s -- and the cursor can go
inside the current hunk, which is how part of one is staged. Enter puts it on the hunk's
first added or removed line, and a second column of marks shows it: `▶` on the line,
`●` on a line picked, `◉` on both (`>`, `*` and `@` in ASCII). Up and down step it over
the added and removed lines, scrolling to keep it in view; `x` picks the line and `a`
picks every line of the hunk, or none where all are; `v` begins a range, and up and
down then pick every added and removed line from where it began to the cursor, over
what was picked before, until `v`, `x` or `a` ends it; Enter or Escape leaves the lines
and drops the picks, as moving to another hunk or new content does; a click on a line
of the current hunk moves the cursor to it, and pressing on a line and dragging to
another picks the range `v` would, which releasing keeps (a pointer past the view's edge
reads as the last row in view, so the wheel or `v` goes further). The view is drawn unified whatever
`layout` says, since side by side a removed line and the added line beside it share a
row. `selected` is positions in the current hunk's `lines`, which is what
`hunkLinesPatch()` takes:

```js
const lines = { cursor: new State(undefined), selected: new State(new Set()) };
const view = DiffView({ content, current, lines });

// Space: stage the picked lines of the hunk under the cursor, or the one line
const stop = diffStops(content.get())[current.get()];
const picked = lines.selected.get().size ? lines.selected.get() : [lines.cursor.get()];
stage(hunkLinesPatch(stop.file, stop.hunk, picked)); // git apply --cached -
```

| Prop        | Meaning                                                                            |
| ----------- | ---------------------------------------------------------------------------------- |
| `content`   | One diff (two texts, `{ patch }` or `{ files }`) or blocks; a `State` to change it |
| `current`   | The current stop, as a position, or a `State` that `]` and `[` write               |
| `layout`    | `unified` (default) or `side-by-side`, as `diffView()` takes it                    |
| `lines`     | `{ cursor, selected }` `State`s: a line cursor and picks inside the current hunk   |
| `wrap`      | Wrap long lines (default `true`), or a `State` that `w` writes                     |
| `position`  | A `State` the view writes `{ x, y, maxX, width }` to: where it is scrolled to      |
| `ascii`     | Draw the mark in ASCII. Defaults to what the terminal can show                     |
| `scrollbar` | Draw a scrollbar. Defaults to `true`                                               |
| `props`     | The host's own props: a size, a border, a class                                    |

`lineNumbers`, `intraline`, `highlight` and `lang` are handed to `diffView()` as
they are. `context` is not: two texts are diffed with the default context in the
view and in `diffStops()` alike, so the two count the same hunks, and hunks of
another context are handed over already made, as
`{ files: [{ hunks: diffHunks(old, next, { context }) }] }`.

`content` can be blocks rather than one diff: a diff (`{ diff }`) or a line or more
of prose (`{ text, class }`) between them -- a section's heading, a commit message, a
note that a file is binary. Prose marked `stop: true` is a stop of the cursor as a
hunk is, which is how a file with nothing to draw is still something to act on.
Each block's `data` is the app's and comes back on the stop.

The cursor is a position among `diffStops(content)`, and the view takes each diff's
hunks the way that function does, so what an app finds at the cursor is what the
view marks.
A hunk's stop carries its `file` and `hunk`, which is what `hunkPatch()` takes: the
hunk under the cursor is one call from a patch `git apply --cached` stages. A
position that is not a stop -- past the last, negative, fractional -- is brought to
the nearest one, whether the content changed or the app wrote it, and content with
no stops is shown from its start.

`diffView()` also says where each hunk went, as `hunks` -- the file, the hunk, and
the range of its rows -- which is what the view is built on, rather than on the
classes of the rows. The theme reaches the view through `.sigil-diff-view`,
`.sigil-diff-view-line` and `.sigil-diff-view-mark`, which carries `is-current` on
the current hunk's rows.

`DiffViewProps<T>` is what `DiffView` takes. A `DiffBlock<T>` is one part of its
`content`, a diff or lines of prose, and a `DiffStop<T>` is a place its cursor stops: a
hunk, or a block of prose marked `stop`. `DiffViewLines` is the `cursor` and the
`selected` lines a diff view keeps, which `lines` hands it, and `DiffViewPosition` is where
it is scrolled to -- `x`, `y`, `maxX` and `width` -- which it writes to `position`.
`DiffViewDescriber` is the part of a router that `describeDiffView()` needs, a
`describe(keys, options)`; an `InputRouter` is one.

#### Markdown

```js
import { markdown } from '@ttylabs/sigil/components/markdown';
import { readFileSync } from 'node:fs';

console.log(
  markdown(readFileSync('CHANGELOG.md', 'utf8'), {
    baseUrl: 'https://github.com/me/app/blob/main/',
  })
);
```

```
Release 2.1.0

The markdown release: markdown() draws a document like this one. See the
README (https://github.com/me/app#readme).

• Tables, with their columns lined up:

  Option      Default   Meaning
  ──────────  ────────  ─────────────────────────────────
  width       terminal  The columns to wrap at
  hyperlinks  detected  OSC 8, or the URL after the words
```

Markdown drawn as styled text, wrapped at the terminal's width (or `width`), so an
app can show its own README or a changelog entry without a dependency. It reads
**a subset** -- the one a README, a changelog and `sigil reference`'s pages are made
of -- and shows **everything outside it as written**:

| Read                                                                                   | Shown as written                                                |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| ATX and setext headings, paragraphs, hard breaks                                       | Raw HTML, inline or as a block                                  |
| `*emphasis*`, `**strong**`, `` `code` ``, backslash escapes, a few entities            | Bare URLs (which a terminal already makes clickable on its own) |
| Fenced and indented code blocks                                                        | A link reference definition spread over more than one line      |
| Bulleted and numbered lists, nested, tight and loose                                   | A single `~tilde~`, which GitHub would strike out               |
| Block quotes, nested; thematic breaks                                                  |                                                                 |
| Inline, reference (full, collapsed, shortcut) and autolinks; images, as their alt text |                                                                 |
| GitHub's pipe tables, `- [ ]` task lists, `~~strikethrough~~` and `[^1]` footnotes     |                                                                 |

A YAML front matter block at the very top is the one thing left out, since it is
data for a site generator. The parser follows CommonMark's own algorithm for
emphasis and links, so unterminated or overlapping emphasis comes out the way it
does everywhere else -- an `*` with no partner is an `*`.

**Links** are OSC 8 hyperlinks where the terminal is one known to draw them, which
puts the URL behind the words; anywhere else the URL is written after the words in
parentheses, so a pipe, a log or an unknown terminal still says where a link goes.
`hyperlinks` decides it outright, and by default `supportsHyperlinks()` from
`@ttylabs/sigil/ansi` is asked about `stream`: iTerm2, WezTerm, VS Code, Ghostty,
kitty, Windows Terminal, foot, Alacritty, Konsole and the VTE terminals say yes,
`FORCE_HYPERLINK` overrides it, and **an unknown terminal is a no**, because a wrong
yes loses the URL and a wrong no only shows it. Colour level 0 always writes the
URL out -- and for `markdownView()` that is the level the renderer draws at, not the
one the view was built at: a link holds both forms and the framework's sheet shows
the URL at level 0. A link in a table is the exception, because a column is as wide
as what is drawn in it, so it is decided at the level the view was built at. A relative link is resolved against `baseUrl` and is otherwise shown and
not linked, and a `#fragment` link is its words alone. An image is its alt text,
linked to the picture where links are drawn.

| Option       | Meaning                                                               |
| ------------ | --------------------------------------------------------------------- |
| `width`      | The columns to wrap at, never under 10. Defaults to `terminalWidth()` |
| `hyperlinks` | `true` for OSC 8, `false` for the URL after the words. Detected       |
| `baseUrl`    | What a relative link is resolved against                              |
| `stream`     | What `supportsHyperlinks()` and `terminalWidth()` ask about. stdout   |
| `env`        | The environment both read, and `unicodeSupported()` with `platform`   |
| `highlight`  | `(code, lang) => HighlightSpan[]`, for code blocks. See below         |

A table is narrowed to the room it has, widest column first, and its cells wrap; a
code line wider than the room is folded by columns rather than wrapped at a space.

GitHub's extensions are read by default, since GitHub is where most of what a CLI
renders is written. A **task** box stands where the item's bullet would, `☐` and
`☒` -- or `[ ]` and `[x]` where box drawing is not safe -- and after the number of
a numbered item. A **footnote** reference is drawn `[1]`, numbered by where the
document first refers to it, and the notes are gathered under a rule at the end; a
reference to a note nobody defined is shown as written, and a note nobody refers to
is still drawn. A **strikethrough** keeps its tildes on every terminal --
`~~--legacy~~` -- with a line through the words where colour is drawn: no terminal
says whether it drew that line, and piped or under `NO_COLOR` it is dropped, so
words with no mark on them would say the opposite of what their author meant. The
tildes are muted, so a struck flag's own dashes are not read as a third pair. An
app that knows its terminal draws the line can hide the tildes with
`.sigil-markdown-strike-marker { display: none }`.

**A code block is highlighted through the hook `diff()` and `multiline()` take**,
and `highlightCode()` is one:

```js
import { highlightCode } from '@ttylabs/sigil/components/highlight';

markdown(source, { highlight: highlightCode });
```

It is called once per fenced or indented block, with the whole block and the first
word of the fence's info string (`js` for a fence opened with three backticks and
`js`), or `undefined` where the fence names none. Spans are offsets into the whole
block, so a comment can run over several lines, and they are cut with the lines
and the folds. The tokens are `diff()`'s: each becomes `sigil-token-<token>`, and
`keyword`, `string`, `comment` and the rest of `TOKEN_ROLE` also draw in a role,
so one theme colours a diff's tokens and a document's the same way. In a block the hook marks anything in, what it did not mark is the plain
foreground, since the accent is the keyword's colour; a block it marks nothing in,
a language it does not know, is drawn in the accent as before. A span past the end
is clipped, a token no class can carry is refused, and a hook that throws throws
out of `markdown()`. **Inline code spans are never highlighted**: they have no
language to say what they are in.
Wide characters and emoji are measured in columns, so a table with CJK in it lines
up. Where `unicodeSupported()` says box drawing is not safe, the bullets, the quote
bar and the rules are ASCII.

Every colour is the theme's. A heading is `.sigil-heading` (and the first level
`.sigil-accent` too), inline and block code and a link are `.sigil-accent`, and a
list marker, the quote bar, a written-out URL, an image, an open task box and a
footnote reference are `.sigil-muted`, and a ticked box is `.sigil-success` -- so
restyling a role restyles the document with everything else. Emphasis, strong
emphasis, a link and a strikethrough are italic, bold, underlined and struck through
by `.sigil-markdown-em`, `-strong`, `-link` and `-strike`. A table is drawn by
`table()`'s own row builder and carries its classes, so a theme written for one
reaches both. `.sigil-markdown`, `-paragraph`, `-heading`, `-h1` to `-h6`, `-code`,
`-code-block`, `-code-row`, `-quote`, `-quote-bar`, `-list`, `-item`, `-marker`,
`-url`, `-image`, `-table`, `-cell`, `-strike-marker`, `-task`, `-task-done`,
`-footnote-ref`, `-footnotes`, `-footnote`, `-footnote-marker` and `-footnote-body`
are the narrower hooks.

`markdown()` returns a string and the caller does the writing, like `note()`, so it
ignores `--quiet`. `markdownView()` is the element tree behind it, and both take
blocks as well as source: `parseMarkdown()` is exported on its own and returns a
plain tree of `heading`, `paragraph`, `code`, `quote`, `list`, `table`, `rule` and
`footnotes` blocks over `text`, `code`, `emphasis`, `strong`, `strikethrough`,
`link`, `image`, `footnote` and `break` runs -- a list with a task in it carries
`checked`, one entry per item -- and `markdownText()` says what a list of runs says
without its formatting, except that a strikethrough keeps its tildes.
`text()` from `@ttylabs/sigil/element` takes an `href` for the same OSC 8 link on
anything else.

`MarkdownOptions`, from `@ttylabs/sigil/components/markdown`, is the table above, and
`markdownView()` returns a `MarkdownView`: `{ element, width }`, the tree and the width it was
built for. `MarkdownFootnote`, from `@ttylabs/sigil/components/markdown-parse`, is one note of a
`footnotes` block: its `label`, its `index` and its `children`.

#### Markdown viewer

```js
import { MarkdownViewer } from '@ttylabs/sigil/components/markdown-viewer';

const view = MarkdownViewer({ source: changelog, props: { 'flex-grow': 1 } });
```

A Markdown document in a scrolling pane that **builds only the part in view**.
`markdownView()` draws the whole document, and what a long one costs is not the
building but the layout, which a frame runs again over every element whenever any
text in the tree changes -- 105 ms a key beside a 51 kB file in the editor example.
`MarkdownViewer` reads the document, takes it apart into pieces -- a block, or one
**item of a list**, since a long list is one block and most of a long document, and a
**table** or a **code block** of more than fifty rows or lines is cut into pieces of
fifty -- and builds the pieces in view and the two spacers that stand in for the rest. A key in
the editor beside that file is 8 ms, and the preview no longer waits for a pause or
refuses a large file.

It takes its width from the layout, as `DiffView` does, and draws each piece exactly
as `markdownView()` draws it in the whole: the same options (`highlight`, `hyperlinks`,
`baseUrl`, `env` and `platform`), the same classes, and the same rows -- a document
that fits is the rows `markdown()` prints. `source` is a string, or anything with a
`get()` or a function, read in an effect so that a changed document is read again --
and only where it changed: a key reads the paragraph, the list item or the table it was
typed in, and not the whole file. The piece at the top of the view stays at the top when the document changes, and what was measured of
the pieces that did not change is kept.

What is not exact is how long a piece is before it has been drawn. The layout is the
only thing that knows, so a piece is held to a guess from its text until it is built,
and to the height the layout gave it from then on: the scrollbar's length is a
guess for the part of a long document nobody has scrolled through, and settles as it
is read. Scrolling up into a piece that has not been drawn keeps what is being read
where it is rather than letting the page slide. `End` goes to the end of the document
and not the end of what has been drawn, and `tail` keeps the view there while the
document grows, the way `ScrollBox`'s does: `tail: true` follows, scrolling up stops
it and reaching the end again resumes, and a `State` says whether it is following
and follows when it is written `true`. A table's pieces share the columns of the
whole table, and only the first has the heading; a code block is highlighted once
and each piece takes its stretch of it. The body is `.sigil-markdown-viewer`
and each piece `.sigil-markdown-unit`, which also carries `.sigil-markdown-list` for an
item of one. `markdownView()` is unchanged and is
still the whole document at once: it returns a tree for a width, which `markdown()`
renders to a string, and a tree is not something a window can be cut from.

`MarkdownViewerProps`, from `@ttylabs/sigil/components/markdown-viewer`, is what `MarkdownViewer()`
takes: `source`, `scrollbar`, `props` and `tail`, and the options of `markdown()` but `stream` and
`width`.

#### Syntax highlighting

```js
import { highlightCode } from '@ttylabs/sigil/components/highlight';

markdown(readme, { highlight: highlightCode });
diff({ patch }, { highlight: highlightCode });
TextArea({ highlight: highlightCode, lang: 'ts' });
await multiline({ message: 'Config', highlight: highlightCode, lang: 'yaml' });

highlightCode('const n = 1;', 'ts');
// [ { start: 0, end: 5, token: 'keyword' }, { start: 10, end: 11, token: 'number' } ]
```

A small lexer per language, for the four components that take a highlighter:
JavaScript and TypeScript (`js`, `ts`, and `mjs`, `cjs`, `mts`, `cts`, `jsx` and
`tsx` as names for them), JSON with JSONC's comments, shell (`sh`, `bash`, `zsh`),
YAML, Markdown and a unified diff (`diff`, `patch`). `codeLanguage(name)` says which
language a name means, case aside, and `CODE_LANGUAGES` lists them. A name it does
not know answers with no spans rather than a guess, which every seam draws as code
nobody highlighted.

Every seam takes the same `Highlighter`, `(code, lang) => spans`, and hands it what
it knows of the language: `markdown()` the fence's first word, `diff()` each file's
extension, `TextArea()` and `multiline()` the `lang` the app gave. So the same
function is the answer everywhere, and an app's own highlighter -- a grammar it
already has, a language this does not read -- is a function of that shape.

**A highlighter can also be incremental.** `TextArea()` re-highlights on every
edit, and a function of the whole value costs the length of the value each time.
One that carries a `lines` property -- a `LineLexer`, exported with `Highlighter`
from `@ttylabs/sigil/components/token` -- is read a line at a time instead, with
the state each line leaves carried to the next:

```ts
const quoted: LineLexer<boolean> = {
  // what the first line starts in; `undefined` for a language it cannot read this way
  start: (lang) => false,
  // spans are offsets into the line, and one past its end is the line break
  line: (text, inside) => ({
    spans: inside ? [{ start: 0, end: text.length, token: 'string' }] : [],
    state: text === '<<<' ? true : text === '>>>' ? false : inside,
  }),
  // optional: `Object.is` where omitted, which is right for a number or a boolean
  // equal: (a, b) => a === b,
  // optional: whether `line()` in this state reads `next`, the line after it
  // peeks: (state) => false,
};

const highlight = Object.assign((code, lang) => wholeValue(code, lang), { lines: quoted });
```

An edit lexes from the first line it changed and stops at the first line after it
that ends in the state it ended in before, so the cost is the lines changed plus
however far a state's change reaches -- a `/*` that closes ten lines down is eleven
lines, however long the file. The function is still there for every other seam and
for the languages `start()` answers `undefined` for. `highlightCode.lines` reads
JavaScript, TypeScript, JSON, the shell, YAML, a diff and Markdown this way.

A lexer that reads the whole value as one tree -- a parser's, which can answer a line only
from the tree round it -- also needs to be told what the edit was, and `line()` is handed
one line and never an edit. It can carry an optional `edited(state, first, removed,
inserted, lines)`, which the area calls once per edit before it lexes anything, and once
for a value it has just been given (reported as the start state's one empty line replaced
by the whole value). `first`, `removed` and `inserted` are the lines the edit replaced
and put there, `state` is the one line `first` began in, and `lines` is every line as it
now is, which the area changes in place, so copy what you keep. It may answer the first
line above `first` whose spans the edit may have changed, and the area lexes from there.
A lexer without it is read exactly as before.

It is a lexer and not a grammar: one pass that knows what a comment, a string, a
number, a keyword, a key and a command look like, and that guesses where every
quick highlighter guesses -- a `/` after an operand divides, a capitalized name is a
type, the first word of a shell command is what runs. A fenced block in Markdown is
highlighted in its own language. Every language reads in **linear time** whatever
it is handed, unclosed strings and comments included, since a highlighter runs on
every keystroke of a text area.

**The highlighter names tokens and the theme colours them.** A token is the class
`.sigil-token-<token>`, and `TOKEN_ROLE` from `@ttylabs/sigil/theme` maps the ones
it emits to roles: `keyword`, `property`, `link` and `code` are the accent;
`string`, `regexp` and `inserted` success; `number`, `constant` and `hunk` info;
`type` and `variable` warning; `function`, `heading` and `meta` the heading role;
`comment` muted; and `invalid` and `deleted` the error role. A theme that recolours
the accent recolours keywords with it, and `.sigil-token-keyword` is the narrower
hook for keywords alone. Markdown's `emphasis` and `strong` have no role and are
there for a sheet.

The module imports nothing at run time, so `@ttylabs/sigil/components/highlight`
costs its own 14 kB and no component behind it -- a pager or a log viewer that only
wants spans pays for spans.

`CodeLanguage` is a language `highlightCode()` reads -- `'diff'`, `'js'`, `'json'`,
`'markdown'`, `'sh'`, `'ts'` or `'yaml'` -- and `CodeHighlighter` is `highlightCode()`
itself: `(code, lang?)` to its spans, and `lines`, the same a line at a time.

#### A code view

```js
import { codeView } from '@ttylabs/sigil/components/code-view';
import { highlightCode } from '@ttylabs/sigil/components/highlight';

const view = codeView(source, {
  gutter: true, // line numbers
  highlight: highlightCode,
  lang: 'ts',
  width: 80,
  wrap: 'cut', // or 'fold'
});
```

Code as a column of rows, a row a line, in the runs of cells that share a token --
the lines `markdown()` draws in a fenced block, `diff()` draws a change with, and a
file preview draws behind its line numbers, written once and published. It returns
an element, so it goes in a `ScrollBox` or beside a list like anything else, and it
is built for the `width` it is told.

- **The gutter is optional, and gives way before the code does.** `gutter: true`
  numbers each line, right-aligned to the last number, from `firstLine` for an
  excerpt. A width with no room for a gutter and a cell of code draws the code
  alone. A line that wraps is numbered on its first row.
- **A long line is cut or folded.** `wrap: 'cut'`, the default, ends it at the edge
  as a pager does; `'fold'` carries it onto the next row at a grapheme boundary and
  never splits a wide character. A tab goes to the next multiple of `tabSize` (4) and
  is drawn as spaces.
- **The highlighter is the one every seam takes.** `highlight` is called once with
  the whole text and `lang`, so a comment over three lines is one span; or hand over
  `tokens`, a token per code unit, if you have them. A language it does not know is
  drawn plain. `plain` is a role class for the code with no token, for an app that
  wants one.
- **Classes name the parts.** `sigil-code-view`, `sigil-code-row`, `sigil-code` and
  `sigil-code-gutter`, and `class` renames the lot -- `markdown()` is
  `sigil-markdown-code`. A token carries `sigil-token-<token>` and its role, as it
  does in `diff()`.

`codeRun(text, token, { class, role })` is the one run of cells on its own, for a
view that arranges its rows differently and wants the same classes: it is what
`diff()` draws an edited line's stretches with.

`CodeViewOptions` is what `codeView()` takes, `width` required, and `CodeRunOptions` is
what `codeRun()` takes: `class` and `role`.

#### Outline

```js
import { outline } from '@ttylabs/sigil/components/outline';

console.log(
  outline(
    [
      'Install the package',
      { text: 'Configure it', items: ['Pick a theme', 'Pick a shell'] },
      'Ship',
    ],
    { enumerator: ['arabic', 'alpha'] }
  )
);
```

```
1. Install the package
2. Configure it
   a. Pick a theme
   b. Pick a shell
3. Ship
```

Bulleted, numbered and nested lists, for the "next steps" an app would otherwise
lay out by hand. An item is a string, or `{ text, items }` with the items nested
under it. A counting list is aligned on its full stops, an item that wraps hangs
under its own text rather than under its marker, and a nested list starts at the
column its parent's text does. It is named `outline` because `list()` is the
prompt that reads a line as an array.

| Option       | Meaning                                                                       |
| ------------ | ----------------------------------------------------------------------------- |
| `enumerator` | A style, a function, or an array of either read by depth (and cycled)         |
| `start`      | The number a counting list starts at. Defaults to 1                           |
| `indent`     | How far the block is indented                                                 |
| `width`      | The widest the block may be, never under 4. Defaults to `terminalWidth()`     |
| `ascii`      | ASCII bullets. Defaults to what `unicodeSupported()` says of `env`/`platform` |

The styles are `bullet` and `dash` (the defaults, by depth), `asterisk`, `none`,
and the counting `arabic`, `alpha`, `ALPHA`, `roman` and `ROMAN`. A counting
style past what it can write -- `roman` over 3999, or any number under 1 -- is
drawn as the number rather than as nothing, and `alpha` carries on past `z` with
`aa`, `ab`. An enumerator that is a function is handed
`{ index, depth, count, item }` and returns the marker, so a custom one is a
lambda:

```js
outline(steps, { enumerator: ({ index, count }) => `[${index + 1}/${count}]` });
```

Markers are right-aligned within their list, and are `.sigil-muted`; the item is
`.sigil-outline-text`, with `.sigil-outline-marker`, `-item`, `-body`, `-list` and
`-nested` for the rest, so a theme restyles them like anything else. Escape
sequences are dropped from items and markers -- colour is the theme's, as in
`note()`. A marker function that returns anything else a terminal would act on --
a tab, a bell -- throws a `TypeError`; a `\n` or `\r` is read as a space.

`outline()` returns a string and the caller does the writing, which puts it on the
result side of `--quiet`. `outlineView()` is the element tree behind it. The live
form is `createOutline(items, opts)`, for a list that changes on screen -- a
checklist whose items turn up as they are found: `update(items)` replaces the
list, `done()` leaves it where it is and `stop()` erases it. Where there is no
terminal nothing is written until `done()`, which writes the list once; a quiet
run writes nothing. That write is a document, so where the process's own output is a file that
took only part of it, `done()` throws `The output was cut off`, as `page()`'s
promise rejects.

From `@ttylabs/sigil/components/outline`, `OutlineOptions` is what `outline()` takes, and is the table
above. `createOutline()` returns an `Outline`: `update(items)`, `done()` and `stop()`. An
`enumerator` name is an `OutlineStyle` -- `'arabic'`, `'alpha'`, `'ALPHA'`, `'roman'`, `'ROMAN'`,
`'bullet'`, `'dash'`, `'asterisk'` or `'none'` -- and a function is handed an `OutlineMarkerInfo`:
`{ index, count, depth, item }`. `outlineMarkers()` takes `OutlineMarkerOptions`, which are the
`enumerator` and `start` of `OutlineOptions` and `ascii`.

#### Tree

```js
import { tree } from '@ttylabs/sigil/components/tree';

console.log(
  tree({ text: 'src', items: ['index.ts', { text: 'parser', items: ['argv.ts', 'tokens.ts'] }] })
);
```

```
src
├── index.ts
└── parser
    ├── argv.ts
    └── tokens.ts
```

Nested data drawn with `├──` and `└──`, as Lip Gloss's `tree` draws it. The items
are `outline()`'s -- a string, or `{ text, items }` -- so one value prints as a list
or as a tree. Handed a list, the tree starts at the margin; handed one object, its
text is a root on a line of its own. An item that wraps carries its guide down
beside the lines it wraps onto.

| Option       | Meaning                                                                         |
| ------------ | ------------------------------------------------------------------------------- |
| `guide`      | `plain` (`└──`, the default) or `rounded` (`╰──`)                               |
| `enumerator` | `outline()`'s, drawn after the guide: `'arabic'` numbers a tree. Default `none` |
| `start`      | The number a counting enumerator starts at                                      |
| `indent`     | How far the block is indented                                                   |
| `width`      | The widest the block may be. Defaults to `terminalWidth()`                      |
| `ascii`      | `\|--` and `` `-- ``. Defaults to what `unicodeSupported()` says                |

The guides and markers are `.sigil-muted` and the text is `.sigil-tree-label`.
`tree()` returns a string, on the result side of `--quiet`; `treeView()` is the
element tree behind it.

**`selectTree()`** asks for a node of one. Up and Down move and wrap; **Right**
opens a branch and on an open one steps to its first child, **Left** closes an
open branch and otherwise goes to the parent, **Space** toggles, and **Enter**
answers with the node's `value` (its `text` if it has none). A branch's `items` may
be a function, called the first time it opens and kept after -- a read on demand.
The rows are a window over what is open, with the key footer under them: `enter
pick`, and `space toggle` while the highlight is on a branch.

```js
const region = await selectTree({
  message: 'Which region?',
  items: [
    { text: 'Americas', items: async () => (await regions('amer')).map((r) => r.name) },
    { text: 'Europe', items: ['eu-west', 'eu-central'], expanded: true },
  ],
  leaves: true, // Enter opens a continent; only a region is an answer
});
```

| Option       | Meaning                                                                  |
| ------------ | ------------------------------------------------------------------------ |
| `items`      | A list, or one root node. A node may say `value`, `items` and `expanded` |
| `leaves`     | Only a leaf can be the answer; Enter on a branch opens or closes it      |
| `guide`      | As `tree()`                                                              |
| `enumerator` | As `tree()`                                                              |
| `loop`       | Whether the highlight wraps. Default `true`                              |
| `rows`       | How many rows are shown at once                                          |
| `short`      | What is shown once answered. Default: the node's text                    |
| `validate`   | Return a string to reject the answer with that message                   |

Keys that move or answer wait for a branch still being read, so a Right and a Down
typed together land on its first child; Left does not, so a slow branch can always
be closed. A function that throws closes its branch again and says why, and the
next Right calls it again.

**`directoryTree()`** is that prompt over the file system, as Textual's
`DirectoryTree` is: the root is the top node, open, and each directory under it is
read the first time it opens. That root node is `directoryRoot()`, published so a
`TreeListView` can browse the same tree. It takes `filePicker()`'s `directory`, `extensions`,
`hidden` and `root`, decided by the same function, and answers with an absolute
path. Enter opens a directory and answers a file; with `directory`, files are not
listed and Enter answers the directory, the root included.

From `@ttylabs/sigil/components/tree`, `TreeOptions` is what `tree()` takes, and is the first table above.
`SelectTreeOptions<T>` is what `selectTree()` takes, and is the second, and `DirectoryTreeOptions` is what
`directoryTree()` takes: `SelectTreeOptions<string>` with `root`, `directory`, `extensions`, `hidden` and
`value` in place of `items`, `leaves`, `short`, `enumerator` and `start`. `DirectoryRootOptions` is those five on their own, `directoryRoot()`'s. A `TreeRoot` is
one node, which is what `items` may be in place of a list.

#### Charts

```js
import { barChart, gauge, lineChart, sparkline } from '@ttylabs/sigil/components/chart';

console.log(`latency ${sparkline([12, 18, 15, 40, 22, 19, 31, 17])}`);
console.log(barChart({ build: 12.4, test: 7.2, lint: 2.1 }, { width: 32 }));
console.log(gauge(512, { label: 'Memory', max: 1024, detail: '512 MiB / 1 GiB' }));
```

```
latency ▁▃▂█▄▃▆▂
build █████████████████████ 12.4
test  ████████████▎          7.2
lint  ███▌                   2.1
Memory ██████████░░░░░░░░░░ 512 MiB / 1 GiB
```

Four functions that take numbers and return a string, drawn as an element tree
the way `note()` is, so the colour is a theme role and the caller does the
writing. Like `table()`, none of them is silenced by `--quiet`.
`sparklineView()`, `barChartView()`, `lineChartView()` and `gaugeView()` are the
trees behind them at a size the caller names. A chart that changes, inside a
full-screen app, is `Sparkline`, `LineChart`, `BarChart` or `Gauge` -- below -- and
not a view built again every tick.

- **`sparkline(values, { width, min, max })`** is one line of eight block heights,
  for a trend beside a command's name. A value that is not a finite number is a
  **gap**, not the lowest block. A series wider than `width` keeps its **latest**
  values, and the scale is the shown values' unless `min` and `max` are given --
  give them when two sparklines have to mean the same height.
- **`barChart(data, { direction, width, height, keep, barWidth, gap, labelWidth, showValues, format })`**
  takes `{ label, value }` objects, a `Map` of numbers keyed by label, or an object
  of numbers. `horizontal` (the
  default) is a label, a bar and a value in aligned columns, and a bar is measured
  in eighths of a cell. `vertical` is columns with the values and the labels under
  them. Bars grow from zero, or from the lowest value where some are negative; a
  value above the bottom is always at least an eighth of a cell, so a small number
  is not drawn as none. A vertical chart is never wider than `width` (the
  terminal's, by default): the columns narrow to fit, cutting a label or a value to
  the column, and past a column each it shows the **latest** bars, with the scale
  over the bars shown.
  A horizontal chart is a row a bar, and at most `height` rows (1,000 by default):
  past that it shows the **latest** bars, with the scale over the bars shown too.
  `keep: 'first'` keeps the **first** bars instead, in either direction, which is
  what a list sorted largest first wants: `keep` is `'last'` by default, and an
  unknown value throws a `TypeError`. A ranked list is an array of `{ label, value }`
  or a `Map`, which keep the order they were written in, and not an object, whose
  integer-like keys JavaScript lists ascending first: `{ 500: 900, 404: 300, 200: 50 }`
  is drawn 200, 404, 500 and keeps `200` first, where
  `new Map([['500', 900], ['404', 300], ['200', 50]])` keeps `500`. A value that is not
  a finite number is drawn as `-` for a `Map` as for an object.
- **`lineChart(values, { width, height, min, max, axis, format, xLabels, legend, step, fill })`**
  is braille, two dots across and four down a cell, from the same `Dots` grid the
  canvas draws with. `values` is a list of numbers, or several series as
  `[{ data, label, role }]`: they share the plot, each in its own role, a cell
  two lines cross is drawn with both lines' dots in the colour of the one listed
  **later**, and a series with a `label` is written in a legend under the axis.
  The axis names the top and the bottom of the scale, and a value every four rows
  or so between them on a plot tall enough to have room; `xLabels: ['10:00',
  '10:10']` sets the first and last points under it. Every sample is spread
  across the width unless `step` says how many dot columns apart they are, with
  the latest at the right edge. A value that is not a finite number **breaks** the
  line rather than being bridged. `fill: true` shades the plot under every line
  down to the bottom of the scale -- an area chart -- and `fill` on a series says
  so for that one alone. The shade is a quarter of a cell's dots, in the line's
  role, so the line stays the densest thing in the plot where there is no colour
  to tell the two apart; a line is never drawn under a shade, whichever series
  either belongs to. In ASCII the shade is `:` under the `*` line.
- **`gauge(value, { label, detail, width, style, thresholds, min, max })`** is a
  reading against its range. `value` is a ratio unless `max` says otherwise, so
  `gauge(0.63)` and `gauge(63, { max: 100 })` are the same line. `style: 'line'`
  draws a thin bar, and `thresholds: { warn: 0.7, error: 0.9 }` draws the bar in
  the `warn` and `error` roles from those ratios up. It is not `progress()`: that
  is live, moves, and falls back to a percentage where there is no terminal; a
  gauge is printed once. They share the bar arithmetic and the percentage, both
  rounded down, and nothing else.

Every chart takes `role` (`accent` by default, `none` for the terminal's own
foreground) and `ascii`. Unless `ascii` is given it follows `unicodeSupported()`,
and the ASCII forms are `_.:-=+*#` for a sparkline, `#` bars, a `*` line and `#`
and `-` in a gauge. `.sigil-chart-sparkline`, `-bar`, `-line` and `-gauge` are the
theme hooks, each with `-row` and `-part` classes inside; a line chart's series are
`.sigil-chart-series-1` and up, its legend `.sigil-chart-legend`, a shade
`.sigil-chart-area` beside its series' classes, and a crosshair
`.sigil-chart-crosshair`, with `.sigil-chart-crosshair-focus` and `.sigil-accent`
beside it while the chart has the focus, and the marker of a pinned sample the rule is
elsewhere from `.sigil-chart-pin` beside `.sigil-warn`. A bar takes
a `role` of its own in `{ label, value, role }`, over the chart's.

##### Live charts

```js
import { Gauge, LineChart, Series, Sparkline } from '@ttylabs/sigil/components/chart';
import { State } from '@ttylabs/sigil/signals';

const rx = new Series(120);
const tx = new Series(120);
const memory = new State(0.4);
setInterval(() => {
  rx.push(sample.rx);
  tx.push(sample.tx);
  memory.set(sample.used / sample.total);
}, 1000);

Sparkline({ data: rx, min: 0, props: { flex: 1 } });
LineChart({
  props: { 'flex-grow': 1 },
  series: [
    { data: rx, label: 'rx', role: 'success' },
    { data: tx, label: 'tx', role: 'warn' },
  ],
});
Gauge({ label: 'mem', thresholds: { warn: 0.75, error: 0.9 }, value: memory });
```

The same four charts as elements, for a full-screen app. Each reads its data from
a signal -- a `State`, a `Computed`, a `Series`, or a function that reads them --
and redraws when it changes, and each is drawn at the size **the layout** gave it,
learned through `onResize` the way `TextField` learns its width. They are the
drawings the printed charts are made of, so at the same size the two are the same
picture.

- **A chart is the size of its box.** Where the layout leaves the size to it, it
  asks for one -- `width` and `height`, or a default -- and where the layout
  decides, that is what it draws at: stretched across a column, given what a row
  leaves with `flex: 1`, as tall as a panel with `'flex-grow': 1`. Squeezed and then
  given room again, it grows back, because what it asks for is not what it last
  drew. `props` takes the rest of a box's props; `onResize` is the chart's own.
- **`Series(capacity)` is a ring buffer that is also a signal.** `push()` adds
  samples and drops the oldest past the capacity without building a new array,
  `get()` is the samples oldest first, built once per change and frozen, and
  `at(-1)` is the latest. A chart handed one redraws when it is pushed to. A
  `State` holding an array works too, at the cost of a new array a tick.
- **`Sparkline({ data, min, max, role, width, height })`** is a column a sample,
  the latest at the right, and the left left blank until there is history to fill
  it. Taller than a row, it stacks the eighths into an area, so three rows is
  twenty-four heights. Where the layout leaves its width to it, it asks for a
  column a sample of the series' capacity.
- **`LineChart({ data | series, step, min, max, axis, format, xLabels, legend, fill, crosshair })`**
  scrolls: the latest sample is at the right edge and each one before it a dot
  column further left, two to a cell, so a 40-column plot holds the last 80.
  `step: 3` spaces them three dots apart, and `step: 'fit'` spreads a whole
  series across the width as `lineChart()` does. The rows the axis, the x labels
  and the legend leave are the plot's. `fill` shades under the lines as
  `lineChart()`'s does.
- **`crosshair: { input, text }`** follows the pointer: a rule down the plot at
  the sample nearest it, a tick on the axis under that sample, and a tooltip
  beside the rule saying each series' value there -- `attachTooltip()` pointed at
  the rule, so it takes the tooltip's options, shows at once unless `delay` says
  otherwise, and goes on the right unless `side` does. `text(index, values)` writes
  the readout: `index` counts along the longest series and `values` holds each
  series' value there, `undefined` where it has none, so an app can put the day a
  sample stands for above the figures; an empty string draws the rule alone. It
  needs `mouse: { motion: true }`, since without motion nothing knows where the
  pointer is. There is no horizontal line, because the value is not where the
  pointer is: what the readout names is each line's value at that sample.
- **A chart with a `crosshair` takes the focus, and reads from the keyboard.**
  While it has the focus the rule stands at the newest sample, in the accent role,
  and Left and Right step it to the sample before and after -- every sample, even
  where `fit` puts several in one cell, which a pointer cannot tell apart. The
  readout is the one the pointer gets, the pointer takes the rule back while it
  moves over the chart, and the next arrow steps from where the rule is. Up, Down
  and an arrow with Shift, Ctrl or Alt are left to what is around the chart.
  `describeLineChart(input, chart)` describes the keys to a router for
  `keyHelp()`, scoped to the chart; `focusable: false` in `props` takes the focus
  and the keys back, and `props` may not carry an `onKey`, which the chart owns --
  the type leaves it out of a chart that has a `crosshair`, and only of that one.
- **The keys of a chart with a `crosshair`:**

  | Key         | What it does                                                         |
  | ----------- | -------------------------------------------------------------------- |
  | Left, Right | step the rule to the sample before and after                         |
  | `h`, `l`    | the same, with `vim: true`; off by default, as the treemap's is      |
  | Home, End   | the oldest sample the plot draws, and the newest                     |
  | Enter       | pin the sample the rule is on, or unpin it where it is already there |

  A pinned sample keeps its rule and readout on the chart while the focus is
  elsewhere and the pointer is not over it, in the muted role; a refocus starts
  from it and the pointer still takes the rule while it moves. While the rule is on
  another sample the pin is marked with a `▼` on the plot and a `▲` on the axis
  (`v` and `^` in ASCII). One pin per chart, and Enter at another sample moves it. `vim` without a `crosshair` throws, and
  `describeLineChart()` lists Home and End as `oldest` and `newest` and Enter as
  `pin`, and `h` and `l` after the arrows where the chart takes them.

- **`BarChart({ data, direction, ... })`** gives horizontal bars the width the
  labels and the values leave, and a row each up to the height the layout gave
  them, the latest bars being the ones drawn; vertical bars share the width out between them
  and take the rows the values and the labels leave, and the latest bars that
  fit are the ones drawn. `keep: 'first'` draws the first bars instead, for a
  top-N list. A horizontal chart asks for a row a bar up to 1,000, so one in a
  scroll box that must show every bar of more is given an explicit `height`, which
  is a number and does not follow live data.
- **`Gauge({ value, label, detail, thresholds, ... })`** gives the bar the width
  its label and its figure leave, and pads the percentage to four columns so the
  bar does not move a cell as the reading gains a digit. `label` and `detail`
  may be functions or signals too.

The scale follows what is shown unless `min` and `max` are given, which is how two
charts are made to mean the same height.

`SparklineOptions`, `BarChartOptions`, `LineChartOptions` and `GaugeOptions` are what the
four functions take: each is `ChartOptions` -- the styled options and `role`, a
`ChartRole` of `'accent'`, `'error'`, `'info'`, `'none'`, `'success'` or `'warn'` -- and
`ScaleOptions`, `min` and `max`. A `ChartView` is what the four `...View()` functions
return: the `element`, and the `width` it was built for. `BarData` is a list of
`BarDatum`s (`{ label, value, role }`), a `Map` or an object, and `BarKeep` is which end a
chart keeps, `'first'` or `'last'`. A `LineChartSeries` is one line -- `data`, `label`,
`role` and `fill` -- and `LineChartCrosshair` is a crosshair's options: the tooltip's,
with `text(index, values)` for the readout.

The live charts take `SparklineProps`, `LineChartProps`, `BarChartProps` and `GaugeProps`.
Each is `ScaleOptions` and `ChartElementProps` (`class`, `ascii`, `props`) beside what the
chart draws, and a `ChartSource<T>` is where that comes from: a value, anything with a
`get()`, or a function, which is how a chart follows live data. `LineChartProps` is
`PlainLineChartProps` -- no crosshair, so `props` may carry an `onKey` -- or
`CrosshairLineChartProps`, which owns the keys. `LineChartDescriber` is the part of a router
that `describeLineChart()` needs, a `describe(keys, options)`.

#### An image

```js
import { image, imageView } from '@ttylabs/sigil/components/image';
import { readFileSync } from 'node:fs';

console.log(image(readFileSync('logo.png'), { width: 40 }));

// or inside a tree, sized by the layout like anything else
const { element } = imageView(readFileSync('photo.png'), { fit: 'cover' });
```

A picture drawn in half blocks: a cell holds two pixels, one above the other --
`▀` with the top one as its foreground and the bottom one as its background, or
`█` where the two are the same colour and `▄` where only the bottom one is drawn --
so a row of cells is two rows of picture and, since a cell is about twice as tall as it is
wide, each pixel is about square. It is `Pixels` from `@ttylabs/sigil/canvas`
with a picture fitted into it.

- **The source is PNG bytes or RGBA.** Bytes -- a `Buffer` from `readFileSync()`
  is fine -- are decoded with `decodePng()` from `@ttylabs/sigil/png`. Anything
  else, a JPEG included, is the caller's decoder's: hand over
  `{ width, height, data }` with `data` as `width * height * 4` bytes of RGBA. A
  bad file throws when the view is built, not in a frame.
- **`maxPixels` limits the PNG it will decode.** It goes to `decodePng()`, and
  so defaults to 2^26 pixels; lower it for a file somebody else supplied. RGBA
  you pass in is already in memory and is not checked.
- **It is sized by layout and resampled to the box it got.** It asks for a column
  per pixel across and a row per two pixels down, or for the room offered at the
  picture's proportions where that is less. `width` and `height` ask for a size
  instead, in cells; either alone works the other out. Whatever box it ends up
  in, the picture is resampled to it with a box filter -- every source pixel under
  a cell's half averaged in -- which is what a large downscale needs.
  `resampleImage(image, width, height, from?)` in `@ttylabs/sigil/canvas` is that
  filter on its own.
- **`fit` is `contain` (the default), `cover` or `fill`**, as `object-fit` means
  them.
- **Alpha is mixed with what is under it.** Over a box with a background, a
  part-transparent pixel is blended with that colour. Over the terminal's own
  background, which nothing knows the colour of, a pixel more than half there is
  drawn and one less is not.
- **Colour depth is the frame's.** At 256 colours and at 16 each half cell is
  matched in Oklab, the way every stylesheet colour is. At level 0 -- a pipe,
  `NO_COLOR` -- a picture draws nothing: inside a tree its box is kept and left
  blank, and `image()` returns `''`.

`image(source, { width, height, fit, colorLevel })` is the string facade, as
wide as the picture or the terminal, whichever is less, unless `width` or `height`
says otherwise -- a height alone gives the width from the proportions, terminal
or not. `.sigil-image` is the
class on the element.

`ImageSource` is what `image()` draws: PNG bytes, or the `RgbaImage` a decoder makes.
`ImageOptions` is its `ImageViewOptions` -- `width`, `height` and `fit`, an `ImageFit` of
`'contain'`, `'cover'` or `'fill'` -- `maxPixels`, and the styled options; `imageView()` takes the
`ImageViewOptions` alone.

#### A treemap

```js
import { palette, rgb } from '@ttylabs/sigil/canvas';
import { describeTreemap, Treemap } from '@ttylabs/sigil/components/treemap';

const map = Treemap({
  root: tree, // or a State or a Computed of one
  size: (node) => node.bytes,
  children: (node) => node.children,
  key: (node) => node.path,
  label: (node) => node.name,
  color: (node, level) => (level === 1 ? palette(4) : rgb(78, 128, 226)),
  current, // a State of a key: the item outlined, which a click or an arrow moves
  onPick: (key, node) => reveal(key),
  onActivate: (key) => zoomInto(key), // Enter, or a double click on a tile
  props: { 'flex-grow': 1 },
});
describeTreemap(input, map, { activate: 'zoom' }); // for keyHelp(), once the router exists
```

Any tree with sizes -- disk use, a bundle's modules, memory by owner -- as nested
rectangles, each as big as its share and inside its parent's. The layout is
squarified, which keeps the rectangles near square, and done in half-block
pixels, which are about square on screen; edges are rounded rather than sizes,
so neighbours meet with no gap and no overlap.

- **The tree is read through accessors.** `size`, `children` and `key` over your
  own nodes, so nothing is copied into a shape of ours, and only as deep as there
  is room to draw: a tree of a hundred thousand items costs what is on screen. An
  item drawn smaller than three pixels a side is one tile, textured as "many
  things"; the children of an item too small to draw on their own are gathered
  into one tile named `37 more` (`moreLabel` and `moreColor` say otherwise). A
  `label` is drawn as plain text on one line, so a style in what it returns is
  dropped; a tile's colour is `color`'s. A
  new tree is a new `root`; the same root at the same size is not laid out again.
- **Colour is yours, and it degrades.** `color(item, level)` returns a colour for
  the level the frame is drawn at: an RGB is quantized to 256 or 16 colours, and a
  palette index the level can show is kept, which is how sixteen hues of your own
  choosing stay apart at 16. At truecolor each tile is shaded as a cushion, so the
  nesting shows inside a colour. At level 0 -- a pipe, `NO_COLOR` -- the map is
  blocks and spaces in the terminal's own colours and the edges between tiles are
  what show. Every tile keeps its last column and row in the terminal's own
  background, so two tiles never run together at any level.
- **`current` is outlined**, in bright white, and a left click on a tile moves it
  and calls `onPick(key, item)`; on a gathered tile, with the largest of them and
  the whole list as a third argument. An item with no tile of its own outlines
  what it was drawn in, and `parent(key)` is what lets one deep inside a tile
  drawn whole find it. While the map has the focus the outline is green, so the
  reader can tell where the arrows go; only the colour changes, so at colour
  level 0 a focused map looks like an unfocused one. The colour is the map's
  `border-color`: the framework's sheet says `.sigil-treemap:focus { border-color:
  green }`, a `:focus` rule of your own replaces it, and `.sigil-treemap {
  border-color: … }` colours the outline in both states.
- **`onHover(key, item, gathered?)` is told what is under the pointer**, as it
  moves onto another tile: what a click there would pick, from the same hit test,
  and `(undefined, undefined)` once it is off the map. `current` stays where it
  is. A small tile has no room for its name, so this is how a status line says
  what one is. It needs `mouse: { motion: true }`: it reads the router's `:hover`,
  which is kept only then, so without it nothing is reported, a drag included. It
  follows the pointer's reports, as `:hover` does, so a new tree under a pointer
  that is not moving is reported right at the next move. A drag that began on
  another element and holds the pointer is followed across the tiles too.
- **`tooltip` puts a bubble beside the tile under the pointer**:
  `attachTooltip()`'s options, with `text(key, item, gathered?)` for the words.
  It shows after `delay`, flips where there is no room, then follows the pointer
  from tile to tile, stays while the pointer is on it, and goes once the pointer
  has left both the map and the bubble; like `onHover` it needs
  `mouse: { motion: true }`.

  ```js
  Treemap({ ...props, tooltip: { input, text: (key, node) => `${node.name} ${size(node)}` } });
  ```

- **`empty`** is what is said where there is nothing to draw, and a function is
  followed, so a scan's progress can live there. The element asks for 40 by 12 and
  takes what the layout gives it; `flex-grow: 1` fills a panel. `.sigil-treemap`
  is its class.
- **The arrow keys move between tiles** once the map has the focus -- it is
  focusable, and `props: { focusable: false }` takes that back. An arrow moves
  `current` to the tile next to the one outlined on that side: of the tiles past
  that edge, the nearest, then the one sharing the most of it, then the one whose
  center is nearest in line. It is a pick, as a click is, so `onPick` hears it and
  a tile of gathered items picks the largest of them. With nothing outlined, an
  arrow starts at the top left tile. Enter calls `onActivate(key)` with what is
  outlined -- zooming in is your new `root` -- and with no `onActivate` it is left
  for what is around the map, as going back out is: Backspace is not the map's.
  A double click on a tile activates too, as on a list: the first click picks it
  and the second calls `onActivate` as Enter would, without picking it again.
  `describeTreemap(input, ...maps)` describes the keys for a footer, and takes the
  same options as `describeListView()` after the maps. `vim: true` adds `h`, `j`,
  `k` and `l`, moving as Left, Down, Up and Right do, as it does on a list.
- **`ascii: true` draws with printable ASCII only**, for a terminal that cannot
  draw block characters, and is the default where `unicodeSupported()` says so,
  as for the charts, the collapsible and the tooltip. The map is laid out in whole
  rows then, so a click, an arrow, `onHover` and the tooltip pick the tile the
  cell shows. One item is `#` and many are `.` at level 0, and above it a tile is
  its colour with many dotted in the second; each tile's last column and row are
  `|` and `-`, meeting in `+`, the outline is `+`, `-` and `|`, and a name cut
  short ends in `...`. Your names are drawn as you give them.

`TreemapProps<T, K>`, from `@ttylabs/sigil/components/treemap`, is what `Treemap()` takes, and is the
list above. `TreemapDescriber` is what `describeTreemap()` asks of its first argument: anything with a
`describe(keys, options)`, which an input router is.

#### A terminal view

Another program's screen, drawn in a box: a task runner that shows each job as it
really looks, a multiplexer, a panel for a build tool that redraws a progress bar.
`taskLog` shows output as lines, which stops working when a program moves the
cursor, clears the screen or switches to the alternate one. A `TerminalView`
draws what a terminal would, from an emulator you write the program's output to.

```js
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';

const vt = createEmulator({ scrollback: 2000 });
const child = spawnInEmulator(vt, 'npm', ['test']); // over pipes: see sigil/vt
const view = TerminalView({
  emulator: vt,
  onInput: (data) => child.write(data), // keys, pastes, the mouse: as a terminal sends them
  onResize: ({ cols, rows }) => child.resize(cols, rows),
  props: { 'flex-grow': 1, 'border-style': 'single' },
});
```

- **It draws the emulator's grid and nothing else.** A cell the program left in
  the terminal's own background shows the view's, so a theme shows through. While
  the view has the focus the terminal's own cursor is put where the program's is,
  with the shape and blink it asked for (so `vim` shows which mode it is in), and
  it goes back to the app when the focus leaves or the program hides it. It asks for 80 by 24 and takes what the layout gives it,
  down to nothing; `flex-grow: 1` fills a panel.
- **It sizes the emulator to its box** and calls `onResize` with the new size the
  first time it knows one and whenever the box changes. The view does not hold the
  child, so telling it is yours.
- **With `onInput`, every key the focused view gets is the child's**, Tab and
  Escape included, encoded for the child's own cursor mode (`ESC O A` or
  `ESC [ A` for Up, whichever it asked for) rather than as the host terminal sent
  them. A paste is bracketed when the child turned that on, and a mouse press, a
  release, a drag and the wheel go to a child that asked for them, in the encoding
  it asked for. Hold **Shift** to take the mouse back from a program that has it,
  as in a terminal, and drag to select (see below for where that reaches the view). Without `onInput` the view claims no key
  and is read-only.
- **Keep the keys that are yours as bindings**, `input.bind('ctrl+q', quit)`:
  bindings are consulted before the focused element, so a view can never swallow
  the one that quits the app.
- **It scrolls the history on the main screen**: Shift with Page Up and Page Down,
  and the wheel when the child has not asked for the mouse. Output arriving while
  you read does not move what you are looking at, and the next key you type takes
  the view back to the live screen. The alternate screen has no history, so those
  keys are the child's there, and the wheel is the Up and Down arrow keys instead
  (alternate scroll, DECSET 1007) for a program that has not taken the mouse --
  which is what lets the wheel scroll `less` and `man`. It is on unless the
  program turns it off with `ESC [ ? 1007 l`.
- **It follows the focus for a program that asked.** A child that turned on focus
  reporting is sent `ESC [ I` and `ESC [ O`.
- **With `onSelect`, a drag selects, and the selection is of the history as well as the screen.** It
  is anchored to rows of the output and not to cells of the screen, as in kitty,
  WezTerm and iTerm2: it stays with its text as the view scrolls and as output
  arrives, a drag held above or below the view reads the history as it goes, and the
  wheel does too. A child that has taken the mouse is sent the drag; **Shift** with
  the press selects instead, where the host terminal passes a shifted press on to
  the app (iTerm2 and Terminal.app do; xterm, kitty, WezTerm and Windows Terminal keep
  Shift for their own selection, which is of the screen and has no history) -- and
  **copy mode**, below, is the way in that works in every host. A row the program wrapped is joined to the next with no break, so a long
  command copies as one line. `onSelect(text)` is called when the button is let go,
  which is where the app copies it -- `copyToClipboard(app.terminal, text)`. There is
  no key for copying, because every key the focused view has is the child's; bind
  one and copy what `onSelect` last gave. A click clears the selection, and so does
  the program switching to the alternate screen or the view being resized. Without
  `onSelect` the view takes no drag and an app's `enableSelection()` selects the cells
  under it, as it did. A plain Alt or Ctrl drag over a view whose child has not taken the
  mouse is also left to `enableSelection()`, and `selectable: false` turns the view's
  own selection off.
- **A double-click selects a word and a triple-click a line**, and dragging on from
  either grows the selection by whole words or whole lines. A word is letters, digits
  and the punctuation of a path or a URL (`@-./_~?&=%+#`); a run of spaces, or of any
  other punctuation, is a word of its own, and a word that wrapped onto the next row
  is still one word. The fourth click starts again at a plain press. The router counts
  the presses: `MouseEvent.clicks` is `1`, `2`, `3` on a `mousedown`, a `mouseup` and a
  `click`, for presses of one button on one cell within `DOUBLE_CLICK_MS`.
  `enableSelection()` does not read it yet, so a double-click over the rest of the canvas
  selects what a click and no drag does, which is nothing.
- **Shift-click extends a selection**, moving the end nearer the click as xterm does,
  and Shift-drag starts another one. **Right-click extends** it too, wherever the view
  has the mouse (as xterm and kitty do), which is a way to extend that does not need
  the host to pass Shift on. Each calls `onSelect` when the button is let go.
- **Copy mode selects from a child that has taken the mouse, in every host.**
  `copyMode` is a boolean or a `State<boolean>`, and while it is on the mouse and the
  keys are the view's and the child is sent none of them: a plain drag selects, the
  wheel reads the history, and `j`/`k`, the arrow keys, the page keys, `g` and `G`
  move through it. Escape or `q` leaves, drops the selection and returns to the live
  screen. It is tmux's copy mode without its keyboard cursor. The key that turns it
  on is yours, like the key that copies -- every key the focused view has is the
  child's, so it is a binding, consulted before the view -- and the element has the
  class `is-copying` while it is on, for the app to say so.

  ```js
  const copyMode = new State(false);
  const view = TerminalView({ copyMode, emulator: vt, onInput, onSelect: copy });
  input.bind('ctrl+]', () => copyMode.set(true));
  ```

`TerminalViewProps`, from `@ttylabs/sigil/components/terminal-view`, is what `TerminalView()` takes:
`emulator`, `copyMode`, `onInput`, `onResize`, `onSelect` and `props`. `onResize` is handed a `TerminalSize`,
`{ cols, rows }`, to tell the child.

#### A paginator

```js
import { createPaginator } from '@ttylabs/sigil/components/paginator';

const pager = createPaginator({ perPage: 5, total: results.length });

console.log(pager.slice(results).join('\n'));
console.log(pager.indicator({ style: 'both' }));
input.bind('right', () => pager.next());
```

```
result-06.log  result-07.log  result-08.log  result-09.log  result-10.log
○ ● ○ ○ ○ 2/5
```

For content that is genuinely in pages -- a result set, a wizard, a help browser --
rather than one long list, which is what the prompts' window and `ScrollBox` scroll.
`createPaginator({ page, perPage, total })` is the arithmetic, over signals:

- **`page`** counts from zero and clamps when assigned; **`pages`** is at least
  one, so nothing to show is still `1/1`. `next()`, `previous()`, `first()`,
  `last()` and `goTo(n)` return whether the page moved, so a key handler can tell
  the end from a keystroke that did something.
- **`start`** and **`end`** are the indexes of the current page's items (`end` is
  exclusive), `onFirstPage` and `onLastPage` say where you are, and
  `slice(items)` is the page's items.
- **`total`** and **`perPage`** are assignable. A `total` that shrinks takes the
  page with it, once, so growing again does not spring it back; a `perPage` that
  changes keeps the page's **first item** on screen. A `perPage` under one is one.

Every read goes through a signal, so one made inside an effect or a computed is
tracked. `pager.state` is the three signals, `paginatorState()` makes them without
the facade, and `pageCount()`, `pageBounds()` and `clampPage()` are the arithmetic.

`pageIndicator(page, pages, options)` is the string, and `pager.indicator()` is
the same for the current page. `style: 'dots'` (the default) is one dot per page,
the current one filled -- `● ○ ○` -- `'numeric'` is `2/5`, and `'both'` is
`○ ● ○ 2/3`. Past `maxDots` pages (10) the dots give way to the number, whatever
the style said, because a row of forty dots wraps into a different shape on every
terminal width. `format(page, pages)` words the number, counting from one --
`Page 2 of 5` in your own language, since `2/5` is not prose and is not in the
catalog -- `active` and `inactive` replace the glyphs (one holding a control
character throws a `TypeError`), and `ascii` (by default what `unicodeSupported()`
says) draws `*` and `.`.

`paginatorView(state, options)` is the live indicator as an element tree, redrawn
when the page, the total or the page size changes, and `pageIndicatorView()` is
the static one behind the string. The current dot is `.sigil-accent` and the rest
`.sigil-muted`, with `.sigil-paginator`, `-active`, `-inactive` and `-numeric` as
the theme hooks. Nothing is bound to a key: a paginator is state, and which keys
turn the page is the app's.

From `@ttylabs/sigil/components/paginator`, `PaginatorOptions` is `createPaginator()`'s `page`,
`perPage` and `total`, and `PaginatorState` is `pager.state`: those three as `State<number>`.
`PageIndicatorOptions` is what `pageIndicator()` takes -- `style`, `maxDots`, `format`, `active`,
`inactive` and `ascii` -- and its `style` is a `PageIndicatorStyle`: `'dots'`, `'numeric'` or
`'both'`.

#### A collapsible

```js
import {
  Collapsible,
  collapsibleGroup,
  describeCollapsible,
} from '@ttylabs/sigil/components/collapsible';
import { text } from '@ttylabs/sigil/element';

const stack = Collapsible({ title: 'Show stack', children: () => text(err.stack) });

const faq = collapsibleGroup();
const answers = questions.map((q) =>
  Collapsible({ title: q.title, group: faq, children: () => text(q.answer) })
);

describeCollapsible(input, stack, ...answers); // for keyHelp(), once the router exists
```

```
▸ Show stack
▾ Why did it fail?
  Run it again with --verbose to see each step.
▸ Where do logs go?
```

A section whose title opens and closes what is under it: the long details of a
result, or the advanced half of a form. The title is focusable; **Enter** and
**Space** flip it, **Right** opens it and **Left** closes it, and a left click on
it flips it. An arrow that would change nothing -- Right on an open section -- is
left for the pane around it, and Up, Down and Tab are never claimed, so Tab walks
the titles and a section inside a `ScrollBox` still scrolls.

`open` is a boolean to start from, or a `State<boolean>` that the keys and the
mouse write and the app may write too. `children` is built **once** and hidden
with `display: none` while closed, so what is inside -- a scroll offset, a
field's contents -- is still there when it opens, and a closed body is not in the
focus ring. Opening and closing is instant: there is no height animation.

`collapsibleGroup()` makes an accordion: opening a member, by key, by click or by
writing its state, closes the others, and closing the open one leaves none open.
`group.closeAll()` closes them all.

`describeCollapsible(input, ...sections)` describes the four keys scoped to each
title, so a `keyHelp()` footer lists `enter/space toggle · → open · ← close` while
a title holds the focus; it returns a function that takes them off again. A
separate call because the router is built from the tree the section is in.

The marker is `.sigil-accent`, and `▸`/`▾` or `>`/`v` where `unicodeSupported()`
says no (or `ascii: true`). A focused title is drawn inverse by the framework
sheet. `.sigil-collapsible` (with `is-open` while open), `-title`, `-marker`,
`-label` and `-body` are the theme hooks, and `props` goes on the host.

`CollapsibleProps` is what `Collapsible` takes: `title`, `open`, `children`, `group`, `ascii`
and `props`. A `CollapsibleGroup` is the exclusive group `collapsibleGroup()` makes, and
`closeAll()` closes every member. `CollapsibleDescriber` is the part of a router that
`describeCollapsible()` needs, a `describe(keys, options)`.

#### Tabs

```js
import { describeTabs, Tabs } from '@ttylabs/sigil/components/tabs';
import { text } from '@ttylabs/sigil/element';
import { State } from '@ttylabs/sigil/signals';

const active = new State(0);
const tabs = Tabs({
  active,
  tabs: [
    { label: 'Logs', children: () => logPane() },
    { label: 'Settings', children: () => text('...') },
    { label: 'Summary', children: () => text('...') },
  ],
});

describeTabs(input, tabs); // for keyHelp(), once the router exists
```

```
 Logs  Settings  Summary
──────━━━━━━━━━━──────────────
(the Settings panel)
```

A row of labels with one active, and the panel that follows it -- how a
full-screen app holds several views on one screen. The row is focusable:
**Left** and **Right** move to the previous and next tab, **Home** and **End** to
the first and last, `1` to `9` to that tab, and a left click on a label picks it.
A key that would change nothing -- Right on the last tab, `5` with four tabs -- is
left for the pane around the row. The keys act while the **row** has the focus, so
a digit typed into a field inside a panel stays in the field.

`active` is a number to start from, or a `State<number>` that the keys and the
mouse write and the app may write too; an index past either end reads as the
nearest tab. `tabsActive(tabs)` hands back the state either way, so an app that
passed a number can still read and set the tab. Every panel is built **once**, and
the inactive ones are `display: none`: a panel keeps its scroll offset and its
fields while another shows, and a hidden panel is neither laid out nor in the
focus ring. A tab with no `children` is a label only.

`tabRowView({ labels, active })` is the row alone, for an app that draws the
panels itself. Under the labels runs a rule with the active tab's stretch drawn
heavy, which still says which tab is active where there is no colour. When the
labels do not fit the width the layout gives the row, it scrolls to keep the
active tab in view and shows `‹` or `›` on the side that is clipped (`<` and `>`
in ASCII); a label wider than the row is cut with an ellipsis. Labels are measured
by display width, so a wide character takes the cells it takes. Put the row in a
column, or give it a width: in a flex row with no width it is as wide as its labels
and never overflows.

The active label is `.sigil-accent` and `.sigil-heading` and the rest
`.sigil-muted`; while the row has the focus the active label is also drawn
inverse by the framework sheet. `.sigil-tabs` (the host), `-row`, `-labels`,
`-tab` (with `-active`), `-more`, `-rules`, `-rule`, `-panels` and `-panel` (with
`is-active`) are the theme hooks, and `props` goes on the host.
`describeTabs(input, ...tabs)` describes Left, Right, Home and End scoped to the
row and returns a function that takes them off again.

From `@ttylabs/sigil/components/tabs`, `TabsProps` is what `Tabs()` takes: `tabs`, `active`, `ascii`
and `props`. A `Tab` is `{ label, children? }`, and `tabs` and `label` may each be read live, a
`TabsLive<T>`: anything with a `get()`, or a function. `TabRowProps` is what `tabRowView()` takes, the
row on its own, whose `labels` are `TabLabels`, a list of strings or one read live.
`TabsDescriber` is what `describeTabs()` asks of its first argument: anything with a
`describe(keys, options)`, which an input router is.

#### A list view

```js
import { describeListView, listControl, ListView } from '@ttylabs/sigil/components/list-view';
import { State } from '@ttylabs/sigil/signals';

const pods = new State(await fetchPods());
const list = ListView({
  items: pods, // a State or a Computed is followed
  key: (pod) => pod.uid, // what the cursor and the selection hold
  row: (pod) => `${pod.name}  ${pod.status}`,
  disabled: (pod) => pod.status === 'Terminating',
  multiple: true,
  onActivate: (uid, pod) => openLogs(pod),
  props: { height: 20 },
});

setInterval(async () => pods.set(await fetchPods()), 1000);
describeListView(input, list); // for keyHelp(), once the router exists
```

```
❯ ◉ api-7d9f        Running
  ◯ worker-5c2a     Running
  ◉ cron-81bb       Completed
```

A scrolling list of rows with a current row and keys to move it, as one focusable
element: the workhorse of a file manager, a log viewer, `k9s` or `lazygit`. Only
the rows on screen are built, so ten thousand rows cost what twenty do. **Up** and
**Down** move the cursor, **Page Up** and **Page Down** by the view less one row,
**Home** and **End** to the ends, passing over disabled rows and stopping rather
than wrapping. **Enter** calls `onActivate(key, item)`, and so does a double-click;
a click moves the cursor to the row clicked, and the wheel scrolls the view without
moving it. A `multiple` list draws a mark on every row: **Space** ticks the current
row, **Ctrl-A** ticks every row (or, with all of them ticked, none), and a click
ticks the row clicked. A list with no rows shows `empty` -- a string, drawn muted,
or a function that builds an element -- and claims no key.

Rows are identified by `key`, which defaults to the item itself. `current` is a key
or a `State` of one, and `selected` a set of keys or a `State` of one, which the
keys and the mouse write and the app may write too -- the shape `Tabs`' `active`
has. Because they are keys, they survive the data changing: a new array of items
keeps the cursor on its key wherever that key now sits, and a key that disappears
puts the cursor on the row that took its place -- or, with `follow: false`, keeps the
cursor at its position, on whichever row is there now. The selection is **never pruned**
by the rows changing, since a row a filter hides or a tree collapses is not a row
that was deleted; an app that wants a deleted row unselected writes `selected`. A
row is rebuilt when its item is a different object from the one it was built from,
so replacing an object is how an update reaches the screen; for items changed in
place, `listControl(list).refresh()`. The view follows the cursor, and only the
cursor: an update that does not move the current row does not scroll back to it.
New items and a `current` key that only they hold can be written in one step, in
either order: the list keys the rows before it reads the cursor.

A key, a click and the calls on `listControl(list)` that read or move over the rows
-- `activate()`, `reveal()`, `rowElement()`, and the selection's moves and reads -- take the items
as they are **now**, not as the last frame drew them. So a filter typed and Enter
pressed in one read, which is a paste or fast fingers, opens a row of the filtered
list. `follow: 'first'` puts the cursor on the first row at every change of the
items, which is a list ranked as the user types, where the best match is what Enter
should open. The first items that hold anything are not a change, so a `current`
the app gave is where the cursor starts:

```js
const query = new State('');
const ranked = new Computed(() => rankBy(query.get(), commands, (c) => c.title));
const list = ListView({ follow: 'first', items: ranked, key: (r) => r.item.id, onActivate });
```

A list whose items also change for another reason -- data re-sorted under it every
second -- would have its cursor put back on the top row by each of those, so it
moves the cursor where the query changes instead, in the field's `onChange`:
`listControl(list).selection.first()`. Not in an effect over the query, which runs
with the next frame: an Enter in the same read as the typing arrives before it.

`tail` follows the last row as rows are added, the way `tail -f` and lnav do:

```js
const following = new State(true);
const log = ListView({ items: lines, key: (line) => line.id, tail: following });
// a label: () => (following.get() ? 'following' : 'paused')
// an F key: following.set(!following.get())
```

While the list is following, every change of the items puts the cursor on the
last row and scrolls to it. Moving off the last row stops it, and so does a scroll
-- the wheel, or an app's -- that takes the cursor's row out of view, so a reader
who wheeled up to read is not pulled back down by the next line. **End**, or a move
back onto the last row, starts it again. The state is the list's to write as the
reader moves and the app's to write too: `true` goes to the last row and scrolls to
it, wherever the view was. `tail: true` follows from the start, for an app that has
nothing to show about it.

`row(item, key)` returns an element or a string, and is called under an owner of
its own, so a row may hold effects; they are disposed when the row leaves the view.
It is not called again when the cursor or the selection moves: those are the
classes `is-current` and `is-selected` on `.sigil-list-row` around it. `rowClass(item)`
puts classes of the app's own on that box beside them -- a string or an array, as a
`class` prop takes -- so a stylesheet reaches a row by its state, and a role class
such as `sigil-error` colours the whole row. It is asked when the row is built, as
`row` is: again when the item is replaced, and not when a signal it read changes.
`updateRow(item, key, content)` changes that for a list that is replaced and
re-sorted on every reading: it is handed the element `row` returned, with the item and
key now at that row's place, and rewrites it, so nothing is built and no row moves
-- the list keeps its rows by place rather than by key while it has one, and a hook
that returns `false` builds that row again. `DataTable` supplies one for its text
cells. Every row is `rowHeight` cells tall (1 by default), fixed rather than measured.

Filtering is the app's: make `items` a `Computed` over a `TextField`'s value and
`rankBy()`, and the list sees only that its items changed. `find: true` turns on
type-to-find instead -- a letter moves to the next row whose `label` starts with
what was typed in the last second -- and `vim: true` adds `j`, `k`, `g` and `G`.
Both are off by default, because a list that takes letters takes the app's own keys
too -- the runner's `q` among them -- while it has the focus.

The pointer `❯` marks the current row whether or not the list has the focus, so an
unfocused pane still shows its selection, and `.sigil-focus` goes across the
current row while it does. `.sigil-list` (the host, with `is-multiple`),
`-scroll`, `-row` (with `is-current`, `is-selected`, `is-disabled`), `-pointer`,
`-mark`, `-content`, `-text` and `-empty` are the theme hooks, and `props` goes on
the host. `describeListView(input, ...lists)` describes the keys each list claims,
scoped to it. Enter is described as `open`, and options after the lists name what
it does instead -- `describeListView(input, list, { activate: 'show' })` -- for
every list in the call. The default is translated with sigil's own strings; a word
given here is shown as given, so an app that translates passes its own translation.
`describedHosts(args)` splits a describer's arguments into `{ hosts, options }`,
checking the options, for a component of your own that describes a list through
`describeListView()` and takes the same options -- it is what the tree's, the
table's and the treemap's describers use. It is published from
`@ttylabs/sigil/components/key-help`, beside the footer the describers feed, so a
describer with no list in it does not load the list view; the list view's subpath
exports the same function too.

`listControl(list)` is the handle: `selection`, `scroll` (the scroll box's
control), `reveal(key?)`, `rowElement(key?)`, `refresh()` and `activate()`.
`rowElement()` hands out the element a row was built as, the current row's with no
key, for an app that anchors a menu or a popover to a row. A row the scroll box
has not built -- scrolled out of view, or past the window of a long list -- has no
element and answers `undefined`, as does a key that is no row, so `reveal(key)`
first where it has to be there -- the current row too, since a move scrolls with the
next frame. The element is one build's: a row replaced by a
new item, `refresh()`, or a scroll away and back builds a new one, so ask where it
is needed and do not hold the answer across those. `createListSelection()` is
the selection on its own -- a current key, a set of selected keys, and the moves
over whatever rows it was last handed with `setRows(keys, disabled)` -- for a
component that draws its own rows, a table or a tree, and wants the same answer
the list gives.

`ListViewProps<T, K>` is what `ListView` takes. `ListSelection<K>` is the current row and
the selected set over rows identified by key, which `createListSelection()` makes from
`ListSelectionOptions<K>` -- `current`, `selected`, `multiple` and `follow` -- for a
list of your own.

#### A tree list view

```js
import { directoryRoot } from '@ttylabs/sigil/components/tree';
import { describeTreeListView, TreeListView } from '@ttylabs/sigil/components/tree-list-view';

const files = TreeListView({
  items: [
    directoryRoot({ root: '.' }), // a directory, read a level at a time
    { text: 'cluster', items: async () => (await namespaces()).map((ns) => ns.name) },
  ],
  onActivate: (value, node) => open(value),
  props: { height: 20 },
});
describeTreeListView(input, files); // for keyHelp(), once the router exists
```

```
❯ ├── ▾ sigil/
  │   ├── ▸ src/
  │   ├──   README.md
  │   └──   package.json
  └── ▾ cluster
      └──   Loading…
```

A tree you browse in a full-screen app -- the file sidebar of an editor, a JSON
viewer, a Kubernetes resource tree -- as one focusable element. On screen a tree is a
list of the rows that are open, so it **is** a `ListView` of them: Up, Down, Page Up,
Page Down, Home and End move the cursor, a click moves it, the wheel scrolls, Enter
and a double-click call `onActivate(value, node)`, `multiple` ticks rows, and only
the rows on screen are built. What the tree adds: **Right** opens a closed branch
and on an open one steps onto its first child; **Left** closes an open branch and
on anything else steps to the parent; **Space** opens and closes a branch in a
single tree (in a `multiple` one it ticks, as the list's); and a click on a branch's
twisty opens or closes it without moving the cursor. `vim: true` adds `h` and `l`
beside the list's `j`, `k`, `g` and `G`.

The nodes are `selectTree()`'s -- a string, or `{ text, value, items, expanded }` --
so one value is asked for by `selectTree()` and browsed here, and
`directoryRoot()` is the root node `directoryTree()` asks over. A node's `value`
(its `text` without one) is what the cursor, the selection and the open set hold,
so two nodes with one value throw. `expanded` is a set of values or a `State` of
one, the shape `current` and `selected` have: the keys write it and an app that
writes it opens and closes branches. Closing a branch leaves the branches under it
in the set, so they come back with it, and a node's own `expanded: true` opens it
the first time the node is seen. **When a branch closes over the cursor, the cursor
goes to that branch**, however it was closed; a node that was deleted leaves the
cursor on the row that took its place, as in a list.

A branch whose `items` is a function is read the first time it opens, and what it
returned is kept, so closing and opening again is instant. Kept until the app says
otherwise, since the tree cannot see what a function read: when the data behind it
changes, `treeListControl(tree).reload(value)` marks one branch out of date,
`reload(value, { subtree: true })` every read branch under it too, and
`reloadAll()` every one. An open branch reads again at once and a closed one when
it opens, and what it showed stays on screen until the new read lands, so the
cursor, the open branches and the scroll stay where they are. A function that returns a list is taken at once; one
that returns a promise draws `Loading…` under the branch until it lands. A read
that rejects -- or returns something that is not a list of nodes -- puts `Could not
load: <message>` there instead, keeps the branch open so the message has somewhere
to be, and is not kept: **Right** reads it again, and so does closing and opening
it. A branch closed while its read is in flight lets the read finish, and opens
again on what it found. The loading and error lines are rows the cursor passes
over.

`row(node, info)` draws a node's text -- an element or a string -- with the guide
and the twisty drawn in front of it either way; `info` says its `depth`, whether it
is a `branch` and `expanded`, and where its read stands (`status`). The guides are
`treeGlyphs()`'s, `guide: 'rounded'` among them, and `ascii` draws `|--` and `+`.
`.sigil-tree-list-view` is on the host beside `.sigil-list`, each node is a
`.sigil-tree-node` (with `is-branch` and `is-open`) of `-guide`, `-toggle` and
`-label`, and the lines under a branch are `.sigil-tree-loading` and
`.sigil-tree-error`. `treeListControl(tree)` is the handle: `current`, `expanded`,
`expand(value?)`, `collapse(value?)`, `toggle(value?)`, `reload(value, options?)`,
`reloadAll()`, `status(value)`, and `list` -- the list underneath, which `listControl()` answers for
too. `describeTreeListView(input, ...trees)` describes the list's keys and the
tree's, scoped to each, and takes the same options as `describeListView()` after
the trees.

A tree read again on a timer -- a process tree sampled once a second -- hands over a new
object for every node, and each replaced node is a row built again. `updateRow(node, info,
content)` is the list's hook for a tree: it is handed the new node, what `row` is told of
it and the element the row drew in the text's place (the text node, for a string `row`),
and rewrites that element. It is asked only for a node that is the same shape as the row
built for it -- the same depth, open or closed, branch or leaf, guide and disabled -- so
the guide and the twisty are never its to write; a node of another shape, or one the
hook declines with `false`, is built again. A row that is not on screen has nothing to
update and takes the node. A tree keeps its rows by value, as it always has, so opening a
branch moves no row, and siblings a reading re-sorts keep theirs and are asked; the list
moves them, which restyles the window, so a re-sort is not made cheaper.

From `@ttylabs/sigil/components/tree-list-view`, `TreeListViewProps<T>` is what `TreeListView()`
takes. `items` is a `TreeListItems<T>`, which is `selectTree()`'s: a list of nodes, or one root.
`row(node, info)` is handed a `TreeRowInfo`: `{ depth, branch, expanded, status, text }`, and a
branch's `status` is a `TreeLoadStatus`: `'idle'`, `'loading'`, `'loaded'` or `'failed'`.
`treeListControl(tree)` returns a `TreeListControl<T>`, the handle above.

#### A data table

```js
import { DataTable, describeDataTable } from '@ttylabs/sigil/components/data-table';
import { State } from '@ttylabs/sigil/signals';

const processes = new State(await readProcesses());
const table = DataTable({
  rows: processes, // a State or a Computed is followed
  key: (p) => p.pid, // what the cursor and the selection hold
  columns: [
    { key: 'pid', header: 'PID', align: 'right' },
    { key: 'user', header: 'USER', priority: -1 }, // the first to go when narrow
    { key: 'cpu', header: 'CPU%', align: 'right', descendingFirst: true },
    { key: 'rss', header: 'RSS', align: 'right', format: formatBytes },
    { key: 'command', header: 'COMMAND', grow: 1, minWidth: 10 },
  ],
  sort: { column: 'cpu', descending: true },
  props: { height: 20 },
});

setInterval(async () => processes.set(await readProcesses()), 1000);
describeDataTable(input, table); // for keyHelp(), once the router exists
```

```
      PID  USER             CPU% ▼    RSS  COMMAND
❯     412  chris            12.5   812M  node server.js
     1180  _windowserver     3.1   402M  WindowServer
        1  root              0.1    18M  launchd
```

htop's process list, k9s's resource view, a database client's result grid: a
`ListView` whose rows have columns, with a heading over them that sorts. Everything
the list does it does here -- only the rows on screen are built; **Up**, **Down**,
**Page Up**, **Page Down**, **Home** and **End** move the cursor; `multiple`,
`disabled`, `rowClass`, `onActivate`, `empty` and `vim` mean what they mean there -- because the
rows _are_ a list's, built through `row`. `rows` replaces `items`, as `table()` and
`selectRow()` call their data.

**Rows that change every second keep the selection.** Rows are identified by
`key`, so a new array of rows keeps the ticks on their keys wherever the sort puts
them, and a replaced row object writes its new text into the cells already on
screen, so a reading builds and restyles nothing (a row with a `TableCellView` in it
is built again, since a view is an element). The **cursor keeps
its place** on screen by default and takes whichever row is there now -- htop's
default, because a table sorted by CPU re-sorts every tick and a highlight that rode
with its row would jump every second. `follow: true` keeps it on its row's key
instead, wherever the sort carries it, with the view following; `follow` may be a
`State`, so an app can bind a key to it, as htop binds `F`. Following, a row whose
process exited hands the cursor to the row that took its place. Without a `key` a
row is its own object, so data fetched again every second wants one.

**Sorting** is a click on a heading or a digit -- `1` sorts by the first column, `2`
by the second -- and the arrow `▲` or `▼` (`^`/`v` in ASCII) goes on the heading. The
first press sorts the column its first way, which is ascending unless the column says
`descendingFirst`, the second the other way, and the third puts the rows back in the
order they came. `sort` is where it starts, or a `State` the clicks and digits write
and the app may write; `onSortChange(sort)` is called as a click, a digit or the control's `sortBy()` writes it
(`undefined` for the one that clears it), and not for the sort it started with or a
write of the app's own; the names it takes are the columns' `key`s, or their places --
`'0'`, `'1'` -- for a column with none. The default order is `selectRow()`'s: numbers,
dates and booleans by what they are, text case-folded, and an empty value last both
ways. A column's `compare(a, b)` replaces it, `sortable: false` takes the column out,
and the sort reads what the cell holds rather than what it draws: `value(row)` says
what that is for a cell the `key` cannot reach, and `format(value, row)` turns it into
a string or a `TableCellView` such as `badgeView()` returns, so `RSS` can draw `812M`
and order by the bytes. A string `format()` returns has its escape sequences
removed and is drawn as plain text; a cell that should be coloured is a
`TableCellView`. Rows that tie keep the order they were handed in.

**Column widths.** A column is as wide as its heading and the widest cell it has
held, up to `maxWidth`, with two columns kept back on a sortable heading for the
arrow; it grows when a wider cell arrives and does not give the width back when that
row goes, so a live table does not shift under the reader every tick. `width`
declares the width instead, which is what a large table or a column of views wants:
a measured column formats every row whose `key` it has not met, and the rows in view. When the table is wider than
that, the room left over goes to the columns with a `grow`, in proportion; when it
is narrower, a column with a `minWidth` gives way toward it first, and then columns
are **hidden** -- the lowest `priority` first, the rightmost among equals -- rather
than scrolled sideways, so the columns that say what a row is stay on screen. A
hidden column's digit does nothing until it is back. `columns` may be a `State`: an
app hides a column, adds one, reorders them, or changes a width, a format or an
alignment by replacing the array, and the rows in view are redrawn for it.

**Pages.** Handed a `paginator`, what `createPaginator()` returns, the table shows
its rows a page at a time: it sorts **every** row and then shows the paginator's
page of them, so page two carries on from page one and a sort by a heading orders
every page rather than the one in view. The table writes the paginator's `total` as
the rows come and go -- which keeps the page in range when the list gets shorter --
and the app turns the page and draws where it is with the paginator's own calls:

```js
const pages = createPaginator({ perPage: 10 });
const table = DataTable({ rows: results, key: (r) => r.id, columns, paginator: pages });
paginatorView(pages.state, { style: 'numeric' }); // beside it: 2/5
input.bind(']', () => pages.next());
```

The selection is by key, so a row ticked on one page is still ticked after a page
turn; **Ctrl-A** ticks the rows on the page shown, and unticks them where they all
are, leaving what is ticked on other pages alone. Column widths are measured over
every row, so a page turn moves no column.

**A row coloured by its state**, as k9s draws a crashing pod red across every
column, is `rowClass`: `(pod) => (pod.status === 'CrashLoopBackOff' ? 'sigil-error' :
undefined)` puts the role on the row's box and every cell takes its colour from
there. The cursor's highlight still reads over it, because the focus is `inverse`
and a role is a colour: the current row of a red row is red reversed. At colour level
0 neither draws and the pointer says which row is current, as it always does there.

The heading row is `.sigil-data-table-head`, its cells `.sigil-table-head
.sigil-heading` with `is-sortable` and `is-sorted`, and each row's cells are
`table()`'s, `.sigil-table-row` and `.sigil-table-cell`, inside the list's row.
`.sigil-data-table` is the host and `props` goes on it; the list inside it,
`.sigil-data-table-body`, is the element that takes the focus, which Tab reaches.
`dataTableControl(table)` is the handle: the list's `selection`, `scroll`,
`reveal()`, `rowElement(key?)` (a row's element, as the list's) and `activate()`, and `list` (the focusable element), `sort`,
`sortBy(column)`, `shown()` (the columns on screen) and `refresh()`, which measures
again and rebuilds the rows in view for rows changed in place.
`describeDataTable(input, ...tables)` describes the list's keys and a digit for
each column on screen that sorts, which a footer folds into `1/2/3 sort`, and
takes the same options as `describeListView()` after the tables.

`DataTableProps<T, K>` is what `DataTable` takes. `DataTableColumns<T>` is its
`columns`, a list of them (a bare string is a column named so) or a signal of one, and a `DataTableColumn<T>` is a column of
`table()` with a `value`, a `format`, `width`, `minWidth`, `grow`, `priority` and
`descendingFirst`. `DataTableSort` is `{ column, descending }`, what a table is sorted by.
`DataTableControl<K>` is what `dataTableControl()` finds for a table, a list's control with the
`sort` and `sortBy()`, and `DataTableDescriber` is the part of a router that
`describeDataTable()` needs, a `describe(keys, options)`.

#### A panel

```js
import { Panel } from '@ttylabs/sigil/components/panel';

Panel(
  {
    title: () => `processes · ${rows.get().length} of ${total.get()}`,
    annotation: () => `sort: ${sort.get()}`,
    footer: '↑↓ select · s sort',
    footerAnnotation: () => `${first.get()}–${last.get()} of ${total.get()}`,
  },
  table
);
```

```
╭─ processes · 12 of 340 ──────── sort: cpu ─╮
│ pid   name            cpu   mem            │
╰─ ↑↓ select · s sort ────────── 1–4 of 340 ─╯
```

A bordered region with words set into the border: `title` along the top, left by
default (`titleAlign: 'center'` or `'right'`), `annotation` at the top right, `footer`
along the bottom and `footerAnnotation` at its right. Each is a string or a function
of signals, re-read when what it reads changes. It takes its content as arguments,
or as `children` from a template, grows to fill its slot (that is a rule in the
framework sheet, `.sigil-panel { flex-grow: 1 }`, so `.card { flex-grow: 0 }` in your
stylesheet says otherwise, and so does `props: { 'flex-grow': 0 }`), and clips what is inside in a box of its own, so the labels are not
clipped with it.

When a border is too narrow the annotation goes first, then the label is cut with an
ellipsis, and at the extreme the border is plain. The top and the bottom are each on
their own, and the labels are fitted to the width the layout gave the panel, so a
terminal resize needs nothing from you:

```
╭─ processes · 12 of… ─╮
│ pid   name           │
╰─ ↑↓ select · s sort ─╯
```

The border is the box's own, so its colour is the theme's to set: `.sigil-panel {
border-color: cyan }`, or your own class on it with `class`. The title is
`.sigil-heading` and the three others `.sigil-muted`; `.sigil-panel`, `-title`,
`-annotation`, `-footer`, `-footer-annotation` and `-body` are the theme hooks. The
border is ASCII where `unicodeSupported()` says so (`ascii: true` forces it), and
`border` picks another character set. To light the panel the focus is in, say so in
the app's sheet or a theme: `.sigil-panel:focus-within { border-color: green }`.
`:focus-within` matches the focused element and every ancestor of it, so the panel
is lit whichever control inside it has the focus, and the framework sheet sets no
colour for it.

`PanelProps`, from `@ttylabs/sigil/components/panel`, is what `Panel()` takes: `title`,
`titleAlign`, `annotation`, `footer`, `footerAnnotation`, `border`, `ascii`, `class`, `children` and `props`. A
label is a `PanelLabel`: a string, or a function that returns one, read live.

#### A pane

```js
import { Pane, paneControl } from '@ttylabs/sigil/components/pane';
import { Panel } from '@ttylabs/sigil/components/panel';
import { box } from '@ttylabs/sigil/element';

box(
  { class: 'row' },
  Pane({ size: sidebarWidth, min: 16, collapsible: true }, Panel({ title: 'files' }, tree)),
  box({ class: 'main', 'flex-grow': 1, 'min-width': 0 }, editor),
  Pane({ size: 30, min: 20, edge: 'start' }, Panel({ title: 'log' }, log))
);
```

A region whose size is a number of cells, and the edge it can be resized from. Put
any number of them in any flex box -- there is no container -- and each owns its own
edge. `size` is cells along the parent's main axis, a width in a row and a height in
a column, and is a number or a `State<number>`: a drag writes the state, which is how
an app keeps the size between runs. `min` (default 1) and `max` clamp it, and a
terminal resize keeps the pane at its size, clamped to the room there is: where the
panes in one parent ask for more than the parent has, each keeps its `min` and the rest
is handed out in order, so every edge stays on the screen.

The edge is one cell laid over the pane's last column (`edge: 'end'`, the default) or
its first (`'start'`), and takes no space. Over a `Panel` it sits on the panel's
border, and it lights up in the accent under the pointer (needs `motion: true` on the
router), while it is dragged, and while it has the focus from the keyboard -- a click
focuses it without lighting it, as `:focus-visible` treats a click on the web, and the
first arrow or Enter lights it. A drag moves cells between
the pane and the neighbour on that side, which is looked up when the press lands: a
pane beside it gives or takes them within its own `min` and `max`, and a plain box
with `flex-grow` absorbs the difference -- down to the least the layout would let it be,
which is its `min-width` (or `min-height` in a column) or else the width of its longest
unbreakable word, so give it `min-width: 0` to let a drag take it to nothing. Click the edge to focus it, and the arrows
move it a cell and **Shift** with an arrow five; it is not in the Tab order. The other
direction's arrows, and any arrow with Ctrl or Alt, are left for the app. A Tab from the
edge carries on from where it sits in the document, as it does on the web.

The edge is on the pane's own last column, so a scroll box that fills a pane has its
scrollbar under it. A pane notices a scrollbar on its edge's cell and keeps that cell clear
of the content, so both work; a `Panel` between the two puts the bar a cell inside its
border and needs nothing.

`collapsible: true` lets the pane go to zero cells: double-click the edge, press
**Enter** or **Space** on it, or drag it below half of `min`. The edge stays, drawn
dim, on the neighbour's cell beside the boundary, and a drag or the arrow that makes
the pane bigger opens it again, to the size it had. A pane only collapses where
what is beside it can take all of its cells; beside a `Pane` whose `max` leaves too
little room, a collapse does nothing. `collapsed` is a boolean or a
`State<boolean>` to keep it too.

`paneControl(host)` hands an app the same moves for keys of its own:

```js
const sidebar = Pane({ size: 28, min: 16, collapsible: true }, files);
const { collapse, expand, resize, toggle, size, collapsed } = paneControl(sidebar);

input.bind('ctrl+b', () => toggle(), { description: 'sidebar' });
input.bind('ctrl+r', () => resize(size.get() + 4)); // asks for 4 more cells
```

`resize(n)` clamps like a drag and answers the cells it took; `size` and `collapsed`
are the states, and `edge` is the element that holds the focus. `.sigil-pane`,
`-body` and `-edge` are the theme hooks.

`PaneProps`, from `@ttylabs/sigil/components/pane`, is what `Pane()` takes: `size`, `min`, `max`,
`edge`, `collapsible`, `collapsed`, `ascii`, `class`, `children` and `props`. `edge` is a `PaneEdge`: `'start'` or
`'end'`, the side of the pane the edge is on. `paneControl(pane)` returns a `PaneControl`:
`size` and `collapsed` as states, `edge`, `resize(size)`, `collapse()`, `expand()` and `toggle()`.

#### Building an app's chrome

There is no `AppShell`: the chrome of a full-screen app is a header, a sidebar, the
main region and a status bar, and each is a box with a few declarations. What the
components give you are the parts that are not -- a `Pane` for the sidebar, a `Panel`
for a bordered region, `keyHelp()` for the status bar. The shape is a column, with a
row between the header and the status bar:

```js
import { keyHelp } from '@ttylabs/sigil/components/key-help';
import { Pane, paneControl } from '@ttylabs/sigil/components/pane';
import { Panel } from '@ttylabs/sigil/components/panel';
import { box, text } from '@ttylabs/sigil/element';
import { State } from '@ttylabs/sigil/signals';

const sidebarWidth = new State(28);

const sidebar = Pane(
  { size: sidebarWidth, min: 16, max: 48, collapsible: true },
  Panel({ title: 'files', footer: () => `${files.get().length} files` }, tree)
);

const chrome = box(
  { class: 'app', 'flex-direction': 'column', 'flex-grow': 1 },
  box({ class: 'header', height: 1 }, text('myapp', { class: 'sigil-heading' })),
  box(
    { 'flex-direction': 'row', 'flex-grow': 1, 'flex-basis': 0, 'min-height': 0 },
    sidebar,
    box({ 'flex-direction': 'column', 'flex-grow': 1, 'min-width': 0 }, editor)
  ),
  box({ class: 'status', height: 1 }, keyHelp(input))
);

input.bind('ctrl+b', () => paneControl(sidebar).toggle(), { description: 'sidebar' });
```

A few things the shape depends on, each learnt the hard way:

- **Every level of the column needs `min-height: 0`.** A flex item will not shrink
  below its content, so without it a tall editor pushes the status bar off the
  screen instead of scrolling.
- **The main region needs `min-width: 0` and `flex-grow`.** It is what a drag takes
  cells from, so it has to be able to give them up.
- **Persist a size by keeping the state.** `sidebarWidth` is a `State`; write it to
  your config when it settles (`effect`, or on `mouseup`) and read it back as the
  initial value.
- **A pane's own panel is the sidebar's frame.** Put the `Panel` inside the `Pane`
  and the edge sits on the panel's border; a pane around plain content shows its
  edge only when it is hot.
- **The status bar is one row.** `keyHelp()` lists the bindings that are live, so
  `input.bind()` the keys of your own -- `ctrl+b` above -- with a description and
  they appear there. The edge's own arrows are not described: it is a pointer's
  handle with a keyboard fallback, and a footer that listed them would list them
  whenever the pointer had focused it.

#### A modal

```js
import { confirmModal, openModal } from '@ttylabs/sigil/components/modal';

const sure = await confirmModal(view, {
  input,
  message: 'The branch has unpushed commits.',
  title: 'Delete it anyway?',
});

const dialog = openModal(view, {
  actions: [
    { label: 'Save', value: 'save' },
    { label: 'Discard', value: 'discard' },
  ],
  input,
  title: 'Unsaved changes',
});
const choice = await dialog.result; // 'save', 'discard', or undefined if dismissed
```

```
╭────────────────────────────────╮
│ Delete it?                     │
│ canvas.ts will be gone for     │
│ good.                          │
│                                │
│                   Yes   [ No ] │
╰────────────────────────────────╯
```

A dialog drawn over the current screen. It is appended to the root of the
renderer (or to any element the router was built over) and is `position: fixed`,
so it takes no space and moves nothing under it. While it is open **it has the
input**: Tab and Shift-Tab cycle through the dialog's own focusable elements and
nothing else, **Escape** dismisses it, a key typed at it reaches its focused
element and no further, and a click or a wheel turn outside the panel lands on a
transparent box the size of the screen instead of on whatever is beneath. When it
closes the focus goes back to the element that had it when it opened -- or, if
that element has gone, to the first focusable element that is left.

`openModal(host, opts)` takes the router as `input`, because the keys and the
focus are the router's. `actions` are the buttons (`OK` if there are none), each
with a `label` and a `value`; Enter, Space or a click presses the focused one and
`result` settles with its value. An empty list is allowed, and then the panel
holds the focus itself. `initial` is what starts focused: a number is a button, by
position, `'body'` is the first thing in the body that takes the focus, and an
element is that element, which has to be in the body and to take the focus itself
(a box around a field is not the field). `dismissible: false` makes Escape do nothing, for a dialog that must be answered;
`closeOnClickOutside: true` makes a click off the panel dismiss it. The press has to begin there: a drag from the
panel released on the backdrop leaves it open. `body` is a
string, which wraps, an element, whose focusable parts join the trap, or **a
function that builds one**. Use the function when the body has anything reactive
in it -- a field over a `State`, a `disabled` that reads one: a dialog is opened
from a key handler or an `onPress`, which have no owner, so an effect in an
element built there is never disposed and goes on running after the dialog has
gone. A function is called once, as it opens, under an owner of its own that is
disposed when the dialog closes, the way `Show` owns what it mounts.
`handle.close(value)` and `handle.dispose()` close it from outside, and closing
twice does nothing.

**A dialog can follow the terminal.** `width` and `maxHeight` (a cap on the panel's
height, which a body that can shrink, such as a `ScrollBox` with `min-height: 0`, gives way
to) take a `ModalSize`: a number, which is that many cells for good, or a `State`, a `Computed` or a function, read inside an
effect that belongs to the dialog. When what they read changes the panel is laid
out again, with the dialog still open, its body untouched and the focus and a
scroll box's offset where they were. The terminal's size is not a signal, so a
function that reads `terminal.width` is asked once: keep the size in a `State` written
from `terminal.onResize()` and read that.

```js
const columns = new State(terminal.width);
terminal.onResize((size) => columns.set(size.width));

openModal(view, { input, width: () => Math.min(100, columns.get()) });
```

**A dialog can be a form.** An action takes `disabled`, which is what a control's
`disabled` takes -- a boolean, a `State`, a `Computed` or a function, read live --
so Sign in can wait for the form to be valid. `onPress` replaces the `value`:
pressing the button runs it and the dialog stays open until the handler calls
`handle.close(answer)`, which is a submit that has to be checked first. And
`default: true` marks the action Enter presses from a field that leaves Enter
alone, only while it is enabled, the way a web page's default button works. A text
field with an `onSubmit`, a text area, which keeps Enter as a newline, and a
focused button take Enter for themselves. A field that is disabled keeps the focus
and hands Enter on, so a form that disables its fields while it submits puts the
same condition in the default action's `disabled`, or Enter submits twice. The buttons are built under the same
owner as a `body` function, so a `disabled` that follows the app's state stops
following it when the dialog closes.

```js
const dialog = openModal(view, {
  actions: [
    { default: true, disabled: () => !valid.get(), label: 'Sign in', onPress: signIn },
    { label: 'Cancel' },
  ],
  body: () => TextField({ value: user }),
  initial: 'body', // opens on the field, with the buttons still actions
  input,
  title: 'Sign in',
});
```

Open a second one and the topmost owns the input; closing it hands the keys and
the focus back to the one below.

`confirmModal(host, opts)` is a yes-or-no over the same thing: `message`, `yes`,
`no` and `initial: 'yes' | 'no'`, settling `true` or `false`. A dismissal is a
`false`.

The dialog is opaque without a colour: the panel fills itself with blank cells, so
the app does not show through between the words at colour level 0 either. Each
button is a `Button`, so a focused one is bracketed, `[ Yes ]`, with its label in
`.sigil-focus`. `.sigil-modal`,
`-backdrop`, `-fill`, `-title`, `-body`, `-actions` and `-action` are the theme
hooks; a background on `.sigil-modal-fill` colours the whole panel. A dialogue is
not progress, so `--quiet` does not hide one.

An app-wide `bind()` made **before** the dialog opened still sees every key first,
which is what keeps Ctrl-C working; one made after it does not see them, and
neither does a key sequence. A `mousedown` on the panel still bubbles, so that a
button can take the focus.

From `@ttylabs/sigil/components/modal`, `ModalOptions<T>` is what `openModal()` takes: `title`, `body`,
`actions`, `input`, `initial`, `dismissible`, `closeOnClickOutside`, `width`, `ascii` and `props`. An
action is a `ModalAction<T>`: `{ label, value?, onPress?, disabled?, default? }`, and `openModal()` returns
a `ModalHandle<T>`: `result`, `close(value?)`, `dispose()`, `element` and `open`.
`ConfirmModalOptions` is what `confirmModal()` takes: `title`, `message`, `yes`, `no`, `initial`, which is
`'yes'` or `'no'`, and the options of a modal but `actions`, `body` and `initial`.

#### A text field

```js
import { openModal } from '@ttylabs/sigil/components/modal';
import { TextField } from '@ttylabs/sigil/components/text-field';
import { State } from '@ttylabs/sigil/signals';

const name = new State('draft.md');
const dialog = openModal(view, {
  actions: [{ label: 'Rename', value: true }, { label: 'Cancel' }],
  body: () => TextField({ value: name, onSubmit: () => dialog.close(true) }),
  input,
  title: 'Rename',
});
if (await dialog.result) rename(name.get());
```

```
╭──────────────────────────────────────╮
│ Rename                               │
│ draft.md                             │
│                                      │
│                [ Rename ]   Cancel   │
╰──────────────────────────────────────╯
```

One line of editable text as an element, so it can sit in a form, a dialog or
any other tree -- `textPrompt()`'s editor without the prompt's live region
around it. It is focusable, and while it has the focus it draws a caret; a field
without the focus draws none, so a form of several shows one.

**A field is drawn on a background of its own**, across its whole width, so it
reads as a field before anything focuses it rather than as a label: palette index 8
(bright black) on a dark terminal and index 7 (white) on a light one -- the user's
own greys, never a fixed colour. The focus adds the caret and leaves the background
alone, and a disabled field keeps it with its value muted. At colour level 0 there
is no background, so a field at rest is its value and nothing more.
`.sigil-text-field { background-color: ... }` in a theme or an app sheet restyles
it, and `background-color: default` takes it away.

`value` is a string to start from or a `State<string>` that is the value itself:
the keys write it, and a write the app makes is shown at once with the caret moved
to the end. `onChange(value)` is called after every edit that changed it, and
`onSubmit(value)` on Enter. `placeholder` is shown, muted, while the value is
empty; `mask: '•'` draws a password; `disabled` (a boolean, or a `State`, a
`Computed` or a function read live -- see "Form controls") takes it out of the
focus ring and mutes it; `width` is its columns, and without
one it takes what the layout gives it -- the whole width in a column. What is
wider than the field scrolls sideways to keep the caret in view.

The keys are the prompt's: Left and Right by a character and with Ctrl or Alt by a
word, Home and End (Ctrl-A, Ctrl-E), Backspace and Delete by a character or with
Ctrl or Alt by a word, Ctrl-W and Alt-D, Ctrl-U and Ctrl-K, and Alt-B and Alt-F --
but the word keys do nothing when it is masked, as in `password()`, and are not
passed on to an app binding. A
bracketed paste goes in at the caret with its line breaks flattened, and reaches
the field before any `onPaste()` handler on the router -- inside a modal, before
one under the dialog.

**Tab and Escape are never the field's**, so inside a modal Tab still cycles
through the field and the buttons and Escape still dismisses. **Enter is the
field's only when it was given `onSubmit`**; without one it goes on to whatever is
around it. Up, Down and Ctrl-C are left alone too. Validation and an error line
are the form's or the caller's, not the field's. `.sigil-text-field`, `-before`,
`-caret`, `-after` and `-placeholder` are the theme hooks: the host carries the
background, and the caret of a focused field carries `.sigil-focus`, the role a
control puts on the part that shows its focus -- `sigil/theme/presets` below says which
controls do.

`TextFieldProps`, from `@ttylabs/sigil/components/text-field`, is what `TextField()` takes: `value`,
`width`, `placeholder`, `mask`, `disabled`, `onChange`, `onSubmit` and `props`.

#### A text area

```js
import { TextArea } from '@ttylabs/sigil/components/text-area';
import { State } from '@ttylabs/sigil/signals';
import { copyToClipboard } from '@ttylabs/sigil/terminal';

const message = new State('');
TextArea({
  value: message,
  lineNumbers: true,
  placeholder: 'Commit message',
  onCopy: (text) => copyToClipboard(app.terminal, text),
  props: { 'flex-grow': 1 },
});
```

```
 1 Fix the parser's handling of --
 2
 3 A value that starts with a dash is a value.
```

Several lines of editable text as an element -- the `multiline()` prompt's editor
without the prompt around it, for a commit message box, a notes pane, or the editor
a full-screen app is built around. It is focusable, and while it has the focus it
draws a caret.

**Only the lines on screen are laid out and painted.** The value is held as lines,
an edit touches the lines it spans, a line is one row -- the area scrolls sideways
rather than wrapping -- and a frame lays out as many lines as the area is tall, so
a fifty-thousand-line buffer scrolls the way a ten-line one does. What still costs
as much as the value is long is joining it into a string, which the area does only
when something reads it: a `State` handed in, `onChange`, or `highlight`.

`value` is a string to start from or a `State<string>` that is the value itself;
an app's write replaces what the area holds, with the caret at the end, and line
endings are normalized to `\n`. `onChange(value)` is called after every edit.
`placeholder` is shown, muted, while it is empty; `disabled` takes it out of the
ring and mutes it. `rows` is how many rows it asks for before it scrolls -- ten by
default, and it grows into them -- and a `flex-grow` or a `height` in `props`
gives it more; `width` is its columns, and without one it takes what the layout
gives it.

`lineNumbers` numbers each line, two digits at the least, with the caret's line
the one not muted; `gutter: '│ '` draws a mark after them. The gutter is never
copied with the text. `highlight(value, lang)` is `multiline()`'s hook, unchanged:
it is handed the whole value and `lang` whenever the value changes and returns
spans of offsets into it, each naming a token, which is a class --
`.sigil-token-<token>` -- and for the names in `TOKEN_ROLE` a role as well, so a
theme colours a text area, a prompt, a diff and a markdown code block with one
sheet. `TextArea({ highlight: highlightCode, lang: 'ts' })` is an editor for
TypeScript; see [Syntax highlighting](#syntax-highlighting). A highlighter that
carries `lines` is asked a line at a time instead, so an edit lexes the lines it
changed and not the whole value -- `highlightCode()` does for JavaScript,
TypeScript, JSON, the shell, YAML, a diff and Markdown, and a keystroke in a 50,000-line file costs the
same as one with no highlighter.

The keys are the prompt's: Enter is a newline, Left and Right move by a character
and with Ctrl or Alt by a word, Up and Down by a line keeping the column they aim
for, PageUp and PageDown by a screen, Home and End (Ctrl-A, Ctrl-E) to the ends of
the line and with Ctrl to the ends of the value; Backspace and Delete, Ctrl-W,
Alt-D, Ctrl-U and Ctrl-K delete, and a bracketed paste keeps its line breaks.
Shift with any move selects, and so does a drag; a press places the caret, a
Shift-press extends, and the wheel scrolls without moving the caret. Typing or
deleting over a selection replaces it. **With `onCopy`, Ctrl-Y copies and Ctrl-X
cuts**: the area hands the text over and the app puts it on the clipboard, since
an element has no terminal -- `copyToClipboard(app.terminal, text)` is OSC 52.
Ctrl-C is never a copy, because it is the abort. A selection is drawn the way the
screen selection is, reversed, and not at colour level 0, where it still copies.

**The caret and the selection are `State`s an app reads and writes.** `caret` is
`{ line, col }`, `col` an offset into the line in UTF-16 code units, and
`selection` is `{ anchor, caret }` -- the place it began and the place it ends,
which is the caret, in either order, with the two the same place while nothing is
selected. Every move and every edit writes them; an app that writes `caret` moves
it there with nothing selected, and one that writes `selection` selects, with the
caret at its `caret` end and in view -- which is how a match a search found is
selected, and how a footer says `Ln 3, Col 5 (12 selected)`. A place out of range
is the nearest one, and the state is written back with what the area made of it.
Written together in one turn, `selection` wins; written with `value`, both are
placed in the new text; a plain place is where it starts; and a write in the middle
of a drag ends the drag.

```js
const selection = new State({ anchor: { line: 0, col: 0 }, caret: { line: 0, col: 0 } });
TextArea({ value: message, selection });
selection.set({ anchor: { line: 0, col: 4 }, caret: { line: 0, col: 9 } });
```

**Tab is the focus ring's unless `tab` says what it types** -- `tab: '  '` for an
editor -- and Shift-Tab and Escape are never the area's, so an area that takes Tab
can still be left and a dialog around one can still be dismissed. There is no
submit key: an app binds its own, and a binding runs ahead of the focused element.
`.sigil-text-area`, `-body`, `-text`, `-caret`, `-selection`, `-placeholder`,
`-gutter` and `-gutter-active` are the theme hooks, and the caret of a focused area
carries `.sigil-focus`. There is no background: an area is a region, framed by
whatever holds it, and `.sigil-text-area { background-color: gray }` gives it the
text field's.

`TextAreaProps`, from `@ttylabs/sigil/components/text-area`, is what `TextArea()` takes. `caret` is
a `TextAreaCaret`, `{ line, col }` with `col` an offset in UTF-16 code units, or a `State` of one, and
`TextAreaSelection` is `{ anchor, caret }`, two of them: the place the selection began and the end
the caret is at.

#### Form controls

```js
import { Button, describeButton } from '@ttylabs/sigil/components/button';
import { Checkbox, describeCheckbox } from '@ttylabs/sigil/components/checkbox';
import { describeRadioSet, RadioSet } from '@ttylabs/sigil/components/radio-set';
import { describeSwitch, Switch } from '@ttylabs/sigil/components/switch';
import { box } from '@ttylabs/sigil/element';
import { State } from '@ttylabs/sigil/signals';

const digest = new State(true);
const level = new State('info');

const form = box(
  { 'flex-direction': 'column' },
  Checkbox({ label: 'Email me a weekly digest', checked: digest }),
  Switch({ label: 'Theme', inactive: 'light', active: 'dark' }),
  RadioSet({
    options: ['warn', 'info', 'debug', { label: 'trace', disabled: 'debug builds' }],
    value: level,
    direction: 'row',
  }),
  Button({ label: 'Save', onPress: save })
);
form.onKey = (event) => {
  if (event.key.name === 'enter') save(); // what no control claimed: the form's Enter
};

describeCheckbox(input, ...checkboxes); // and the other three, for keyHelp()
```

```
❯ [x] Email me a weekly digest
  Theme  ◉ light  ◯ dark
  ◯ warn    ◉ info    ◯ debug    ◯ trace debug builds
  Save
```

The controls of a settings screen or a login form, as elements: `Button`,
`Checkbox`, `RadioSet` and `Switch`. Each is focusable, each takes its value the
way `Collapsible` and `TextField` do -- a value to start from, or a `State` the keys
and the mouse write and the app may write too -- and each calls `onChange` after a
change it made and never after a write the app made, since the app already knows.

- **`Button({ label, onPress })`**: **Enter**, **Space** and a left click press it.
- **`Checkbox({ label, checked })`**: **Space** and a click tick and untick it. The
  box is `[x]` or `[ ]`. An empty `label` is allowed, for a checkbox something else
  labels.
- **`Switch({ label, value, active, inactive })`**: two named states, `on` and `off`
  by default, the inactive one on the left as `toggle()` draws them. **Left** picks
  the inactive state and **Right** the active one, **Space** flips it, and a click on
  a state picks it -- anywhere else on the switch flips it. Tab is _not_ the
  switch's, though `toggle()` flips on it: in a form, Tab belongs to the ring.
- **`RadioSet({ options, value, direction })`**: one of several options, as **one**
  stop in the focus ring. **Up**/**Down** and **Left**/**Right** select the option
  before or after straight away, stepping over a disabled one; **Home** and **End**
  the first and last; **Space** the highlighted option, which matters when nothing
  was selected yet; a click selects the option clicked. `options` are strings or
  `select()`'s choices -- `label`, `value`, `hint`, and `disabled` with a reason --
  so one list can feed both. Values are compared the way a `Map` compares keys, and
  two options with one value are refused. `direction: 'row'` lays them side by side.

**Enter is the form's everywhere but on a button.** A checkbox, a switch and a
radio set leave it unclaimed, so it reaches whatever holds them -- which is where a
submit lives -- and a button claims it, because Enter on a focused Cancel means
Cancel. Tab, Escape and Ctrl-C are never a control's, and an arrow that would
change nothing -- Right on a switch that is on, Up on the first option -- goes on to
the pane around it, as the tab row's does.

The focus is drawn twice: `.sigil-focus` on the label (on a radio set, the
highlighted option's), and as content that survives colour level 0 -- the prompts'
`❯` in a column every value control keeps blank, and a button's brackets in its
padding, `[ Save ]` against `  Save  `. Neither moves anything when the focus
arrives. The value is the marker, `[x]` or `◉`, in `.sigil-accent`; the switch's
other state is `.sigil-muted`.

`disabled` takes a control out of the ring, mutes it, sets `:disabled`, and makes
it ignore keys and clicks, which go on to the form; a control disabled while it has
the focus keeps it. A checked checkbox or switch and a selected option are
`:checked` too. A disabled flag is nearly always derived -- Save until something
changed, Sign in until the form is valid -- so `disabled` is a boolean, or anything
read live: a `State`, a `Computed`, anything else with a `get()`, or a function,
which is how a template spells a reactive prop. Every control that has one --
these four, `TextField`, `TextArea`, `Slider` and `Dropdown` -- takes the same
shapes, and follows what it reads:

```tsx
const unchanged = new Computed(() => !form.dirty.get());
Button({ disabled: unchanged, label: 'Save', onPress: save });
<Button disabled={() => !valid.get()} label="Sign in" onPress={signIn} />;
```

A control never writes `disabled`, which is why it can be a `Computed`; `checked`
and `value` are written by the keys and the mouse, so they stay a value to start
from or a `State`, and a `Computed` there is refused with a `TypeError`. That holds
where the value is the app's own type as well -- a radio set's and a dropdown's
`value`, a list's, a tree's and a treemap's `current`, a data table's `sort` --
which used to take a `Computed` as the value itself, select nothing, and never read
it again. The types refuse one too, so it is a compile error rather than a throw.
A radio set and a dropdown refuse a function `value` that none of their options
holds, because `value={() => level.get()}` was taken as the value itself and never
called; pass a `State`, and write it from an effect to follow something derived.

`describeButton()`, `describeCheckbox()`, `describeSwitch()` and
`describeRadioSet()` describe each control's keys scoped to it, for a `keyHelp()`
footer -- the switch's arrows by the names of its states, `← light · → dark` --
and return a function that takes them off. `controlFlag()` (a value the control
writes), `controlState()` (the same, for a value of any type, refusing only a
`Computed`), `Written<T>` (the type that leaves a `Computed` out of it),
`refuseUnheldFunction()` (a function no option holds, which is the template's live
prop and not a value), `controlCondition()` (a `ControlCondition` it only reads, such as
`disabled`), `controlDisabled()` and `describeControls()` (from
`@ttylabs/sigil/components/control`) are what the controls share, for a control of
your own. The theme hooks are `.sigil-button`
(`-bracket`, `-label`), `.sigil-checkbox` (`-pointer`, `-mark`, `-label`),
`.sigil-switch` (`-pointer`, `-label`, `-state`) and `.sigil-radio-set` with
`.sigil-radio` (`-pointer`, `-mark`, `-label`, `-hint`) per option.

`ButtonProps` is what `Button` takes -- `label`, `onPress`, `disabled` and `props` -- and
`CheckboxProps` what `Checkbox` does: `label`, `checked`, `onChange`, `disabled` and
`props`. From `@ttylabs/sigil/components/control`, a `ControlKey` is one key a control
describes -- `keys`, `description` and `priority` -- which `describeControls()` registers,
and a `LiveFlag` is anything with a boolean `get()`: a `State`, a `Computed` or anything
else that has one.

`RadioSetProps<T>`, from `@ttylabs/sigil/components/radio-set`, is what `RadioSet()` takes:
`options`, `value`, `direction`, `disabled`, `onChange` and `props`, and an option is a
string or a `RadioOption<T>`: the `label`, `value`, `hint` and `disabled` of a `select()` choice.
`SwitchProps`, from `@ttylabs/sigil/components/switch`, is what `Switch()` takes: `value`, `label`,
`active`, `inactive`, `disabled`, `onChange` and `props`.

#### A slider

```js
import { describeSlider, Slider } from '@ttylabs/sigil/components/slider';
import { box, text } from '@ttylabs/sigil/element';
import { State } from '@ttylabs/sigil/signals';

const volume = new State(40);
const slider = Slider({ value: volume, format: (v) => `${v}%`, onChange: (v) => mixer.set(v) });
const row = box({ 'flex-direction': 'row' }, text('Volume', { width: 8 }), slider);
describeSlider(input, slider); // for keyHelp(), once the router exists
```

```
Volume  ━━━━━━━━○───────────  40%
```

A number on a track, as an element: focusable, moved by the keys and dragged by
the pointer. `value` is a number to start from or a `State<number>` that is the
value itself -- the keys and the pointer write it, and a write the app makes moves
the thumb. `onChange(value)` is called after the keys or the pointer moved it, and
never for a write the app made. `min` and `max` default to 0 and 100 and `step` to
1; the value is always `min` plus a whole number of steps, so the top is the last
step at or under `max`, and a fractional step lands on `0.3` rather than
`0.30000000000000004`. A value the app writes outside the range or between two
steps is drawn at the nearest step and left as written.

Left and Right move a step, Page Up and Page Down a page -- `page`, in the value's
own units, defaulting to a tenth of the range and never less than a step -- and
Home and End go to the ends. They are claimed even at an end, so a held key that
overshoots does not reach whatever is around the slider; Up, Down, Enter, Tab and
any key with a modifier are left alone, so a form of rows can have them. A left
press on the track puts the thumb under the pointer and focuses the slider, and
holding the button drags it: the press captures the pointer, so a drag past either
end of the track, or off the canvas, clamps at that end and the release still ends
it. The wheel is left to whatever scrolls. `disabled` (a boolean, or a `State`, a
`Computed` or a function read live) takes it out of the focus ring, ignores the keys
and the pointer, and mutes it.

**The label is the app's, and the readout is the slider's.** A form lines its
labels up in a column only it knows the width of, which is why a text field has
none either. `format` draws a readout after the track, and it is as wide as the
widest thing `format` returns over the range, so the track does not move a column
as the value goes from `9%` to `100%`; without `format` there is no readout.
`width` is the track's columns; without one the track takes what the layout gives
it -- the rest of a column, or twenty columns in a row with no width of its own,
shrinking to its share where the row is short. Horizontal only.

The focused slider's thumb carries `.sigil-focus` and fills in, `○` to `●` (`o` to
`O` in ASCII), and the glyph is what shows the focus at colour level 0, where the
role is dropped. The filled stretch and the thumb are `.sigil-accent` and the rest
of the track `.sigil-muted`; `.sigil-slider`, `-track`, `-fill`, `-thumb`, `-rest`
and `-value` are the theme hooks. `describeSlider(input, ...sliders)` describes the
six keys scoped to each slider, for `keyHelp()`.

`SliderProps`, from `@ttylabs/sigil/components/slider`, is what `Slider()` takes: `value`, `min`,
`max`, `step`, `page`, `format`, `disabled`, `onChange`, `ascii`, `width` and `props`.
`SliderDescriber` is what `describeSlider()` asks of its first argument: anything with a
`describe(keys, options)`, which an input router is.

#### A toast

```js
import { showToast } from '@ttylabs/sigil/components/toast';

showToast(view, { message: 'Saved draft.md', title: 'Saved', variant: 'success' });
showToast(view, { message: 'Lost the connection', timeout: 8000, variant: 'error' });
```

```
                    ╭──────────────────────────────╮
                    │ Saved                        │
                    │ Saved draft.md               │
                    ╰──────────────────────────────╯
```

A short message in a corner of the screen that goes away by itself. It is appended
to the root of the renderer (or to any root element) and is `position: fixed`, so it
takes no space and moves nothing. **It never takes the focus**: nothing in it is
focusable, so Tab walks past it and the focus stays where it was when a toast
arrives and when it goes, and it takes no key, so what is typed still goes to the
focused element. A left click on a toast dismisses it, and no mouse report that
lands on one reaches what is under it -- a press included, so it never focuses what
the toast sits over either.

`position` is the corner: `bottom-right` (the default), `bottom-left`, `top-left` or
`top-right`. Toasts in one corner stack with the newest nearest the corner, and a
corner holds `max` of them (3 by default); one more pushes the oldest out. `timeout`
is how long it stays in milliseconds, 4000 by default, and `Infinity` keeps it until
it is clicked or dismissed. `title` is a heading above the `message`; `variant` is
`note`, `info`, `success`, `warning` or `error`, the roles `note()` uses; `width` is
its columns (32 by default, never more than the screen).

`showToast()` returns a handle with `dismiss()`, `dispose()`, `open` and `element`.
`onClose(reason)` is called once when it goes, with `timeout`, `dismiss`, `overflow`
or `quiet`. Raised inside a component -- its body or an effect -- a toast goes when
that component does; raised from a key handler or a promise it runs its course. Its
timer does not hold the process open.

**A toast is a remark beside the answer, so `--quiet` hides it**: under quiet it is
never drawn, starts no timer, and closes at once with `quiet`. `quiet: false` shows
one anyway, and `quiet: true` hides one; `terminal` is the terminal both are read
against. The question is asked once, when the toast is raised, so one already
showing when quiet is asked for runs out its own time.

The toast is opaque without a colour, as the modal is, and it is drawn above a modal
and below the debug overlay. `.sigil-toast`, `-stack`, `-fill`, `-title`,
`-message` and one class per variant (`.sigil-toast-success` and so on) are the
theme hooks.

From `@ttylabs/sigil/components/toast`, `ToastOptions` is what `showToast()` takes: `message`, `title`,
`timeout`, `variant`, `width`, `position`, `max`, `onClose`, `quiet`, `terminal`, `ascii` and `props`, and `position` is a
`ToastPosition`: `'top-left'`, `'top-right'`, `'bottom-left'` or `'bottom-right'`. `onClose` is told why,
a `ToastCloseReason`: `'timeout'`, `'dismiss'`, `'overflow'` or `'quiet'`. `showToast()` returns a
`ToastHandle`: `dismiss()`, `dispose()`, `element` and `open`, over a `ToastHost`, which is the
renderer or any element that is the root of the screen.

#### A tooltip

```js
import { attachTooltip } from '@ttylabs/sigil/components/tooltip';
import { createInput } from '@ttylabs/sigil/input';

const input = createInput({ mouse: { motion: true, surface: view.backend }, root: view.root });
const tip = attachTooltip(saveButton, { input, text: 'Writes the file to disk' });
```

```
[ Save ] [ Open ]
╭─────────────────────────╮
│ Writes the file to disk │
╰─────────────────────────╯
```

A line of text anchored to an element. It appears after `delay` (500ms) while the
pointer rests on the anchor, **or while the focus is on the anchor or inside it**,
and goes the moment neither is true. Hover needs the router's `mouse.motion`,
since without it nothing knows where the pointer is between clicks -- so a
keyboard-only app, or one with no mouse at all, still gets the tooltip by tabbing
to the anchor. The pointer may move from the anchor onto the bubble without losing
it. **Escape** hides it until the pointer and the focus have both left; the key is
not stopped, so the app's own Escape still happens.

`side` is where it goes when there is room: `bottom` (the default), `top`,
`left` or `right`. Where it does not fit it **flips** to the other side, and
where its start would run off the far edge it ends where the anchor ends instead,
so in a corner it flips both ways; `handle.side` says where it landed. It
**follows the anchor** while it is shown -- a scroll box scrolled under it, a row
above it that wrapped, an animation -- in the same frame the anchor moved, and is
hidden while the anchor is scrolled out of view, coming back when it does.
`maxWidth`
(40) is where the words wrap. `placeTooltip(anchor, size, screen, side)` is the
same arithmetic on its own, for anything else that wants to sit beside a box.

**`hold` is a third reason to show it**, beside the pointer and the focus: a
function that returns `true` while the bubble should stand with neither, read in
an effect so that a signal it reads shows or hides it the moment it is set. A line
chart's pinned sample keeps its readout through it.

**`area` points it at a rectangle inside the anchor** rather than at the whole of
it: a function returning `{ x, y, width, height }` in cells from the anchor's
top-left corner, or `undefined` where there is nothing to point at, which hides
the bubble until there is. It is asked after every layout and in an effect, so a
signal it reads moves a shown bubble the moment it is set -- which is how one
element with parts that are not elements, like a treemap's tiles, gets a bubble
beside the part under the pointer. While the pointer is on the bubble, an
`undefined` keeps it where it was, so it can still be reached.

```js
const part = new State(undefined); // set from your own hit test
const tip = attachTooltip(chart, { input, text: '', area: () => part.get() });
```

The bubble is added to the anchor's root as `position: fixed`, above a modal and
below the debug overlay, and is opaque without a colour. It is **never focusable
and never moves the focus**, and the anchor's own `onMouse` and `onKey` are left
alone. A tooltip is chrome rather than content, so **`--quiet` hides it**;
`quiet: false` says this one is content. `handle.setText()` changes the words,
`handle.hide()` is Escape, and `handle.dispose()` takes it off -- which happens by
itself, timer and all, when the component it was attached inside unmounts.
`.sigil-tooltip`, `-fill` and `-text` are the theme hooks.

`TooltipPlacement`, from `@ttylabs/sigil/components/tooltip`, is what `placeTooltip()` answers:
`{ side, x, y }`, the side of the anchor the bubble went on and its top left cell.

#### Menus: a dropdown select, a context menu and a menubar

```js
import { Dropdown } from '@ttylabs/sigil/components/dropdown';
import { attachContextMenu, openMenu } from '@ttylabs/sigil/components/menu';
import { Menubar } from '@ttylabs/sigil/components/menubar';

const bar = Menubar({
  input,
  menus: [
    {
      label: '&File',
      items: [
        { label: '&Open', hint: 'ctrl+o', value: open },
        { separator: '' },
        { label: '&Quit', value: quit },
      ],
    },
    { label: '&Edit', items: [{ label: '&Undo', disabled: 'Nothing to undo', value: undo }] },
  ],
  onSelect: (item) => item.value(),
});

const level = new State('warn');
const field = Dropdown({ input, options: ['debug', 'info', 'warn', 'error'], value: level });

attachContextMenu(fileList, {
  input,
  items: (row) => [
    { label: '&Rename', value: 'rename' },
    { label: '&Delete', value: 'delete' },
  ],
  onSelect: (item, row) => act(item.value, row),
});
```

```
[File] Edit
╭──────────────────╮
│❯ Open     ctrl+o │
│──────────────────│
│  Quit            │
╰──────────────────╯
```

A **menu** is a list of items in a box over the screen, anchored to an element --
below it, flipped above where there is no room, by `placeTooltip()`'s arithmetic --
or to a cell, which is a context menu at the pointer. An item has a `label`, a
`value`, an optional `hint` drawn at the right (the key that does the same -- a
label only: the menu binds no key for it, so bind it yourself, as
`input.bind('ctrl+o', open)`, and keep it off `ctrl+c`, which is the abort), an
`items` list that makes it a **submenu**, and `disabled`, which keeps it in the
list, muted, and steps the highlight over it; a string there is the reason, shown
where the hint would be. A **separator** is the prompts' own, `{ separator: '' }`
or `separator()`, drawn as a line across. An `&` in a label marks its
**mnemonic**: `Save &As` is chosen with `a`, and without one the first letter is.

While a menu is open **it has the keys and the mouse, and the focus stays where it
was**. Up and Down move the highlight, Home and End go to the ends, Right or Enter
opens a submenu beside its row and Left or Escape closes it, Enter or Space
chooses, a letter chooses the item it is the mnemonic of, and Tab closes the menu
and moves on. The pointer highlights what it is over and opens a submenu it rests
on, a click chooses, and a click outside closes the menu and reaches nothing under
it. Ctrl-C is never taken. A menu opened inside a modal holds the keys over it, so
Escape closes the menu and the next one the dialog.

- `openMenu(host, { at, input, items, side, minWidth, initial, onSelect })` opens
  one and hands back `result`, which settles with the item chosen or `undefined`
  for a dismissal -- Escape, a click outside, Tab, `close()`, a resize, or the
  renderer going.
- **`initial`** is which entry is highlighted when a menu opens: a position, or a
  function asked for one each time it opens. `openMenu()` takes it, a menubar's
  menu takes it, and so does an item with `items`, for its submenu -- which is how
  a submenu that offers a choice opens on the one in use:

  ```js
  const themes = ['System', 'Light', 'Dark'];
  const item = {
    label: '&Theme',
    items: themes.map((name, i) => ({ label: name, value: () => theme.set(i) })),
    initial: () => theme.get(),
  };
  ```

  A function is for a menu built once and opened many times, a menubar's above
  all, and is asked untracked; an answer that is not a position -- `undefined`,
  `-1` -- is the same as no `initial`. Without one, `openMenu()` highlights its
  first entry on offer, and a submenu or a menubar's menu does too when the keys
  opened it and highlights nothing when the pointer did; with one, that entry is
  highlighted however the menu was opened, as a dropdown's value is.

- **`check` and `radio`** make an item a thing that is on or off, and the menu
  draws the mark -- `✔` for a check, `●` for a radio, `x` and `*` with `ascii` --
  in a column every row of that menu reserves, blank while the item is off. Each
  takes a boolean, a `State` (anything with a `get()`), or a function, read each
  time the menu opens and not tracked (a radio function may be asked more than
  once), so the mark follows what the app holds. The
  menu never writes it: a chosen item reaches `onSelect()` like any other, and
  flipping the state is the app's. A radio group is the radio items of one menu,
  and the app's own state is what makes exactly one of them on:

  ```js
  const sorts = ['name', 'size', 'date'];
  const item = {
    label: 'Sort &by',
    items: sorts.map((by) => ({ label: by, radio: () => sort.get() === by, value: by })),
  };
  const hidden = { label: '&Hidden files', check: showHidden, value: 'hidden' };
  ```

  A menu made only of radio items and separators opens on the one that is on and on
  offer, so the choice is stated once; an `initial` given beside them wins, even a
  function that answers none. A menu that mixes in anything else does not, since
  it has no one current item to open on. An item has `check` or `radio`, not both,
  and an item with `items` has neither.

- `attachContextMenu(element, { input, items, onSelect })` opens one on a **right
  click** inside the element, at the pointer, and on **Shift-F10** or the
  **Menu** key with the focus inside it, under the focused element. `items` may be
  a function of what was clicked or focused. The element's own hooks are left
  alone, and Shift-F10 is listed in the key help.
- `Menubar({ input, menus, onSelect })` is a row of titles. **F10** opens the
  first and **Alt** with a title's mnemonic opens that one, from anywhere --
  as fallbacks, so a focused text field that reads Alt-F keeps it. While one is
  open, Left and Right move between the titles. A press on a title opens it, a
  press again closes it, the pointer moving onto another title opens that one, and
  a press dragged onto an item and released chooses it. The titles are not in the
  focus ring. `menubarControl(bar)` opens and closes it from code, and `keys:
  false` leaves F10 and Alt to the app.
- `Dropdown({ input, options, value, onChange, placeholder, disabled, width })` is a
  focusable field showing one choice. Enter, Space, Up, Down or Alt-Down open the
  list under it with the value highlighted; a letter picks the next choice
  starting with it without opening anything; a press opens it. `options` are
  `select()`'s, strings and `Choice`s and separators, and `value` may be a
  `State` the field writes and follows, but not a `Computed`, which it could not
  write. It is as wide as its widest choice unless
  given a `width`, and the list is never narrower than the field.

The highlighted item, the open title and a focused dropdown carry `.sigil-focus`,
and a pointer, brackets or both show the same at colour level 0. Every glyph has an
ASCII fallback, by `unicodeSupported()` or `ascii: true`. A menu draws above a
modal and a tooltip and below the debug overlay, opaque without a colour. The
theme hooks are `.sigil-menu`, `-list`, `-item`, `-pointer`, `-label`,
`-mnemonic`, `-hint`, `-arrow`, `-separator` and `-fill`; `.sigil-menubar`,
`-title`, `-face`, `-label` and `-bracket`; and `.sigil-dropdown`, `-face`,
`-label`, `-arrow` and `-bracket`. The decoder now names the function keys
`f1` to `f12` and the Menu key `menu`, so `bind('f5', ...)` works too.

A menu is drawn on the root rather than inside what opened it, so a rule written
under a menubar or a field -- `.mybar .sigil-menu` -- never reaches its menus. To
style one set apart from another, give the component a class for itself through
`props` and one for its menus through **`menuClass`**, which every entry point
takes and puts on each menu it opens, submenus included:

```js
const bar = Menubar({ input, menus, menuClass: 'tinted', props: { class: 'tinted-bar' } });
const css = `
  .tinted-bar { background-color: blue; color: white }
  .tinted { background-color: blue; color: white; border-color: cyan }
  .tinted .sigil-menu-fill { background-color: blue }
`;
```

`.sigil-menu-fill` is what paints the empty cells inside the border, so a
background meant to fill the menu goes there as well as on the box.

`DropdownProps<T>` is what `Dropdown` takes: `options`, `value`, `onChange`,
`placeholder`, `width`, `disabled`, `menuClass`, `ascii`, `input` and `props`.

From `@ttylabs/sigil/components/menu`, `MenuOptions<T>` is what `openMenu()` takes: `at`, `items`,
`input`, `side`, `minWidth`, `initial`, `menuClass`, `ascii` and `onSelect`. `at` is a `MenuAnchor`, an
element or a cell `{ x, y }`, and `check` and `radio` take a `MenuMark`: a boolean, anything with a
`get()`, or a function. `openMenu()` returns a `MenuHandle<T>`: `result`, `close()`, `dispose()`,
`element` and `open`, over a `MenuHost`, which is what `openModal()` takes too.
`ContextMenuOptions<T>` is `attachContextMenu()`'s, and `attachContextMenu()` returns a
`ContextMenuHandle<T>`: `dispose()`, and the `menu` that is open, if one is. `MenuSessionOptions<T>` is
what `openMenuSession()` takes: `host`, `input`, `onClose`, `bar`, `menuClass` and `ascii`. From
`@ttylabs/sigil/components/menubar`, `MenubarProps<T>` is what `Menubar()` takes, `menus` are
`MenubarMenu<T>` -- `{ label, items, initial?, disabled? }` -- and `menubarControl()` returns a
`MenubarControl`: `open(index?)`, `close()`, `dispose()` and `openIndex`.

#### A key-help footer

```js
import { keyHelp } from '@ttylabs/sigil/components/key-help';

input.bind('up', moveUp, { description: 'move', priority: 6 });
input.bind('down', moveDown, { description: 'move', priority: 6 });
input.bind('q', quit, { description: 'quit', priority: 9 });
input.describe('enter', { description: 'open', scope: list }); // list's own onKey

root.append(keyHelp(input, { expanded }));
```

```
↑/↓ move · enter open · q quit
```

The footer is `input.bindings()` read inside an effect, so the line cannot drift
from the keys that handle them: it follows the focus, follows a binding being
added or removed, and lists nothing that has no description. Bindings that share
a description are one line (`↑/↓`). `bind()` takes the description as a third
argument; a key an element handles in its own `onKey` is a function the router
cannot read, so `input.describe(keys, { description, scope })` declares it, and it
is listed while the scope element or anything inside it holds the focus. That is
the one half that can drift from its handler.

Wider than its box, the short form drops whole bindings, lowest `priority` first
and the later of two equals, and ends in `…`; it never wraps and never cuts a
binding in half. The box is whatever the layout gives it, learned through
`onResize`, so a terminal resize refits it: it asks for the width of every
binding, is never wider than its container, and in a row beside a status it takes
what the status leaves -- give the status `flex-shrink: 0` if it should keep its
width. `width: n` or `width: () => n` fits it to a number of the app's own
instead, and then the layout is not asked. `expanded` is a boolean or a
`State<boolean>`: set it true and the footer lists every binding under its
`group`, one to a line. Binding `?` to that signal is the app's job.

Key names that are words (`enter`, `esc`, `tab`, ...) and the `ctrl-`/`alt-`/
`shift-` prefixes go through the catalog; arrows are glyphs. Descriptions are
whatever the app passes, so it translates them where it writes them. The built-in
prompts draw this footer too, from a key table of their own rather than from a
router -- see [Prompts](#prompts).

`KeyHelpOptions` is what `keyHelp()` takes: `expanded`, `width` and `terminal`.

#### A pager

```js
import { keyHelp } from '@ttylabs/sigil/components/key-help';
import { createPager, page } from '@ttylabs/sigil/components/pager';

// the whole screen until q, like `gum pager`; piped, it writes the text out
await page(readFileSync('CHANGELOG.md', 'utf8'), { lineNumbers: true });

// or an element in a tree of your own, with its keys in the footer
const pager = createPager({ content: log, props: { height: 20 }, wrap: false });
pager.describe(input);
root.append(pager.element, keyHelp(input));
```

```
 1 ## 0.4.0                                                █
 2                                                         █
 3 - Add a pager: `less` keys, line numbers, and `/` search│
 4 - Fix the pager status line at narrow widths            │
/pager  match 2 of 2                                     40%
```

A document in a `ScrollBox` with the keys `less` taught
everybody: Space, `f` and PgDn page down and `b` and PgUp page up (a window less a
row, so a line of what you were reading survives the jump), `d` and `u` move half
a window, `j`, `k`, Enter and the arrows move a line, `g`/Home and `G`/End go to
either end, and `q` calls `onQuit` -- which `page()` passes, and which an element
in a bigger app leaves out so that `q` reaches the app. A scrolling key is claimed
only where the document is longer than the window, which is the scroll box's own
rule.

`/` opens a search on the status line; Enter runs it, Escape gives it up, and an
empty Enter repeats the last one. Every match is drawn reversed and the current
one in the accent as well, `n` and `N` step through them and wrap at the ends, and
after paging away `n` finds the next match below where you are rather than going
back to where you were. A query is **literal** by default, so `.` and `(` mean
themselves, and **smart case** -- lower case matches either case, a capital
matches exactly. `search: 'regex'` reads it as a regular expression: one that
does not compile is reported on the status line rather than thrown, and a
zero-length match counts once per line, so `^$` steps through the blank lines.

Lines **fold** at the window's edge by default, at the column rather than the
word, so every character is shown in order; `wrap: false` cuts them at the edge
instead and Left and Right shift the view by half a window, which is what a log
or a table wants. `lineNumbers: true` adds a gutter, numbering a folded line once.
Escape sequences in the input are stripped rather than drawn, and tabs go to the
next stop of eight.

A pager over a document that **grows** is a log viewer, and that is the same
component: `append()` adds lines, and what it costs is the lines it adds.

```js
const log = createPager({
  content: [],
  lineClass: (line) => (/\bERROR\b/.test(line) ? 'sigil-error' : undefined),
  maxLines: 100_000,
  tail: true,
  wrap: false,
});
log.describe(input);
stream.on('line', (line) => log.append(line));
```

A stream that hands over chunks rather than lines is `write()`'s:
`stream.on('data', (chunk) => log.write(chunk))`. A chunk is split on its newlines, and what
follows the last one is an **open** line, drawn as the last line now and replaced as more of
it arrives, until a newline ends it -- so a writer caught half way through a line is shown
as far as it got, and nothing has to hold the part until the rest comes. Only the open line
is read again (`lineClass`, `accept`, `&` and an active search each run on its new text, with
the same `index`), and the lines before it are not; an escape sequence cut between two
chunks is never drawn as its front half. A very long line written in small chunks costs its
length each time. `append()` adds whole lines and ends an open one first.

`tail` is the scroll box's: while the view is at the end, an append keeps the end
in view; scrolling up pauses it, reaching the end resumes, and `F` toggles it. The
status line says `following` or `paused`, and a `State` you pass as `tail` is
written as the reader scrolls, for a label of your own. `&` shows only the lines
that match -- read the way `/` reads a query -- and the gutter keeps the lines' own
numbers; an empty `&` clears it, and Escape clears the search and then the filter.
`&!pattern` is the other way round and hides the lines that match -- `&!health` drops the
health checks -- and a pattern that really starts with a `!` is written with a backslash, `&\!`. `m` and a
letter save the place the window starts on, and `'` and the letter go back to it: a mark
is a line of the document, so it survives an append and a filter, and where
`maxLines` dropped its line the status line says so and the view stays put. `G` and
End resume following even from the last line of a paused pager.
`accept(line, index)` is a filter of your own beside it, for a level or a source,
and `pager.accept(test)` changes it. `lineClass(line, index)` names a class for a
whole line, once, when it arrives -- a role such as `sigil-error`, so a theme
recolours it, since the escape sequences in the input are still stripped. `maxLines`
drops the oldest lines past it, and a line's `index` goes on counting from the first
one ever added.

A pager moves the window and selects nothing, which is all a reader needs and not what
an app that opens or copies a line can use. `cursor: true` adds one line the reader has
chosen, drawn in the focus role, that the arrows and `j` and `k` move and the window
follows. `pager.cursor` is its line, counted as `lineClass` and `accept` count -- from the
first line ever added -- and `pager.lineAt(pager.cursor)` is the text to act on. Pass a
`State` instead of `true` to read it reactively or to move it, the way `tail` takes one.
Enter is not claimed, so it is yours; a search, `n` and a mark's `'` put the cursor on the line
they land on, and `m` marks the cursor's line; the paging keys and the wheel move the window and the
cursor stays on screen; and while the pager is following the cursor is the newest line, a
cursor moved off it pauses the follow and `j` or `G` back onto it resumes. The status line
says `line 40 of 500`. A list whose rows have a selection of their own, marks and a
`selection.current` to read, is still `ListView`.

`page()` takes the alternate screen and gives it back on `q` or Ctrl-C. Where the
output or the input is not a terminal it writes the document out as it was given
and resolves, which is what `less` does when it is piped. It leaves the mouse
alone unless you pass `mouse: true`, because a terminal reporting the mouse stops
doing its own selection, and copying a line out is half of what a pager is for.
If a handler you passed in `props` throws, `page()` gives the screen back and
rejects with what it threw. A value that is not an `Error` is wrapped in one,
with the value as its `cause`.

`PagerOptions`, from `@ttylabs/sigil/components/pager`, is what `createPager()` takes, and
`PageOptions` is `page()`'s: the same without `content` and `onQuit`, with `stdin`, `terminal`,
`mouse` and `frameMs`. `createPager()` returns a `Pager`: `search()`, `next()`, `previous()`,
`filter()`, `append()`, `accept()`, `describe()`, `element`, and what it found -- `query`,
`matchCount`, `current`. `search` is a `PagerSearchMode`, `'literal'` or `'regex'`; a match is a
`PagerMatch`, `{ line, start, end }`; and `searchLines(lines, query, mode)` answers a `PagerSearchResult`:
`matches`, whether the list was `truncated`, and the pattern's `error`. `pager.search()` answers the count.

#### Building on a scroll box

The pager is a component built on `ScrollBox`, and what it uses to hear one is
public:

```js
import { ScrollBox, scrollControl } from '@ttylabs/sigil/components/scroll-box';

const rows = { count: 0, height: 1, row: (i) => text(lines[i]) };
const view = ScrollBox({
  onScroll: (control) => status.setText(`row ${control.viewport.scroll?.y ?? 0}`),
  props: { height: 20 },
  rows,
});

// a log that grows while nobody scrolls: the count is yours, so say it moved
lines.push(line);
rows.count = lines.length;
scrollControl(view).resync();
```

`onScroll` is called whenever the offset moved -- the keys, the wheel, the thumb,
`scrollIntoView()` from the focus ring, or your own `scrollTo()` -- and
`onResize` whenever a frame gave the viewport a new size, each **after** a
windowed list has rebuilt its window, so what they read is what is on screen.
`onResize` returns whether it changed the tree, so the frame lays out again
before it paints. `scrollControl()` hands back the viewport, which owns the
offset, and `resync()`, which re-windows a `rows` list against its `count` now:
the offset and the viewport's size each have a writer the box hears, and the
count is the one number only you can say moved.

A scroll box built from `children` is as tall as what is in it, and scrolls. So a windowed
list -- `ListView`, `DataTable`, `DiffView` or a pager -- placed in its `children` is laid
out at its full height and builds every row, which is the cost it exists to avoid: a
5,000-row list is about 25,000 elements instead of about sixty. Give the list a
`height` of its own, as you would in CSS (`props: { height: 10 }`), or let the list be the
scrolling box rather than nesting it; `rows` is the box's own window for the same job.

`tail: true` keeps a scroll box on its newest end, which is what a transcript, a log or a
chat wants, and it works for `children` as well as for `rows`: while the box is at the
bottom, content that grows keeps the bottom in view, scrolling up pauses it so what
you are reading stays where it is, and reaching the bottom again resumes. Content that
shrinks leaves the box at its new end, which is following again. Pass a `State` in
place of `true` to read whether it is following -- it is written as the reader scrolls,
so a `following` or `paused` label can show it -- or to write `true` and go to the end.

```js
const transcript = ScrollBox({ children: () => entries, props: { height: 20 }, tail: true });
```

A scroll box also **never draws an empty view**, bar the x of a `rows` list that declares no
`rows.width`, whose horizontal range is the widest row built and is not clamped. `scrollTo()` takes any number, so a large
constant or content that shrank under a valid offset is brought back to the end of the
content by the frame that laid it out, before anything is drawn -- and `scrollTo(0,
Number.MAX_SAFE_INTEGER)` is therefore a way to say "the end" that holds for content added
in the same tick. The correction is a scroll like any other, so `onScroll` hears it. It is
the scroll box's own, and a bare `arrange()` dispatches nothing. Content that is emptied for
a frame and refilled lands at the top, since the offset was past the end of what was there:
refresh a list in place to keep the reader's place.

A `rows` list keys its rows on their index unless it is given `key(index)`, and
then a built row is kept while its key is anywhere in the window -- moved, not
rebuilt, when the data is re-sorted -- and built again when a key it has not seen
arrives, so `resync()` after the data changed rebuilds exactly the rows whose keys
did. Each row is built under an owner of its own, disposed when the row leaves the
window, so a row may hold effects and components. `ListView` is built this way.

`sigil/components` also exports `decodeKeys()` and `renderBar()`, and the state
and the element tree behind each component -- `spinnerView()`, `progressView()`
`tableView()` and `noteView()`, with `spinnerState()` and `progressState()` driving the two
that animate -- so a component tree can use them directly rather than through
the imperative facade. Cutting a line to a width is
`truncate()` in [`sigil/wrap`](#sigilwrap); padding one is a declared width and
`text-align` on a `text` element.

`ScrollBoxProps`, from `@ttylabs/sigil/components/scroll-box`, is what `ScrollBox()` takes: `axis`,
`children` or `rows`, `onScroll` and `onResize`. `axis` is a `ScrollAxis`: `'vertical'`,
`'horizontal'` or `'both'`. `rows` is a `ScrollRows` -- `{ count, height, row(index), key?, width? }` --
and `rowWindow()` answers a `RowWindow`: `{ first, length }`, the rows to build.

#### The pieces the built-ins share

A component you eject with `sigil add` imports each sibling from that
sibling's own subpath -- `writeLine()` from `@ttylabs/sigil/components/mount`
-- so what the built-ins share is published there rather than copied into each
of them, and an ejected spinner loads no more than the built-in one did. It is
there for a component you write yourself too:

- `labelLine(value)`, from `@ttylabs/sigil/components/note`, is a label as the
  grid draws it: escape sequences gone and every run of whitespace one space. A
  note's title, a badge, a rule's label, a tab and a chart's labels all read it.
- `formatLine(format, ...args)`, from `@ttylabs/sigil/components/note`, is what a
  caller's `format()` wrote, as it is drawn: its escape sequences gone, a tab and a
  line break one space each, and anything else as it was written. A chart's
  `format(value)` and a page indicator's `format(page, pages)` both read it.
- `borderLabel()`, `borderLabelText()` and `fitBorder()`, from
  `@ttylabs/sigil/components/border-label`, set a label into a border: a note's
  title and a panel's title, annotation and footer. `fitBorder(width, start, end,
  align)` lays one border row out for a width, dropping the right-hand label
  first and then cutting the other with an ellipsis. A `BorderPlace`, which
  `borderLabel()` takes, is where a label sits: an `align`, or an `offset` in cells
  from the first label cell.
- `refusePrompt(message, what)`, from `@ttylabs/sigil/components/prompt`,
  rejects with the `PromptError` a prompt gives for an option it cannot use,
  naming the prompt by its question, with both written through `escapeControls()`.
- `writeLine(mounted, opts, line)`, from `@ttylabs/sigil/components/mount`, is a
  lazy component's `write()`: a line above the frame where one is mounted, and
  through the terminal where nothing is -- except under `--quiet`, asked at the
  moment of the write.
- `promptListRows(rows, height, reserved)`, from
  `@ttylabs/sigil/components/prompt`, is how many rows a list prompt's list has:
  the caller's `rows` read the way the multiline field reads it, bounded by what
  the terminal has left once `reserved` rows are taken.
- `pathFoldCase(text, flavour)`, from `@ttylabs/sigil/components/path`, is a
  file name as the file system compares it, lower case on Windows and as it is
  everywhere else.
- `rootOf(element)`, `opaqueFill(className)`, `holdInput(input, layer)` and
  `topLayer(input)`, from `@ttylabs/sigil/components/overlay`, are what a box
  over the screen needs: the root a `fixed` box resolves against, the blank fill
  that hides what is under it at every colour level -- its background under the
  box's border as well, unless the box has a background of its own -- and the
  per-router list of
  overlays holding the keys, of which only the top one answers. The modal, the
  toast, the tooltip and the menus all use them, and an overlay of your own that
  holds the input through `holdInput()` is one a modal stands aside for. `layer` is an
  `InputLayer`, `{ element, trap }`, where `trap` says whether the focus lives inside it, which a
  dialog's does and a menu's does not; `holdInput()` returns an `InputHold` -- `release()`,
  `isTop()`, `nearestTrap()` and `describe(keys, help)` -- and `topLayer()` answers the
  `InputLayer` on top.
- `openMenuSession()`, `parseMnemonic()`, `labelParts()`, `checkMenuEntries()`,
  `menuClasses()`, `checkMenuInitial()` and `menuInitial()`, from
  `@ttylabs/sigil/components/menu`, are the session the menubar and the dropdown
  open their menus in, the `&` read out of a label, a label drawn with its mnemonic
  set apart, the check that a list of items is one a menu can draw, all the way
  down, the check that a `menuClass` option is one, the check that an `initial` is
  a position or a function, and the position an `initial` names at the moment a
  menu opens -- which is what a session's `root()` takes, since it wants a
  position rather than the option. `menuInitial()` also takes the menu's entries
  as a third argument, which is how a radio group's current item becomes the
  default.
- `promptSeek(rows, from, { direction, loop })`, from
  `@ttylabs/sigil/components/prompt`, is where Up or Down moves a list cursor: the
  nearest row whose `offered` is true, wrapping when `loop` is, and `from` itself
  when nothing else is on offer. `promptCountComplaint(count, min, max)`, from the
  same subpath, is what a prompt that ticks several answers says when the count
  is wrong -- `Choose at least one`, `Choose at least 2`, `Choose at most 3` --
  or `undefined` when it is not. `promptCountBounds({ message, min, max, required })`,
  also from the `prompt` subpath, reads the options those two judge a count against:
  `{ min, max }`, with `required` as a `min` of 1 and no `max` as unlimited, or a
  `PromptError` for a fraction, a `NaN` or a `min` over the `max`. `multiselect()`,
  `groupMultiselect()`, `gridMultiselect()` and `autocompleteMultiselect()` all ask them.
- `promptBuiltRows(count, build)`, from `@ttylabs/sigil/components/prompt`, is a
  list prompt's list with only the rows on screen in it. `build(i)` makes row
  `i`, an object whose `row` is the element, the first time the window reaches
  it; `draw(start, room, paint)` takes out the rows that left the window, builds
  the ones that entered it, and hands every row on screen to `paint(row, i)`, so
  a key costs the height of the screen rather than the length of the list.
  `start` is what `listWindow()` answers. `promptBuiltRows()` returns a `PromptBuiltRows`: `list`, the
  box the rows are in, and `draw()`. `select()`, `multiselect()` and
  `groupMultiselect()` draw through it, and a theme's `:first-child` or `+` over
  their rows matches among the rows on screen.
- `clampProgress(value, total)`, `progressTotal(total, fallback)`,
  `progressStep(step)`, `progressRatio(state)` and `progressPercent(ratio, step)`,
  from `@ttylabs/sigil/components/progress`, are the arithmetic both progress bars
  share: a value held between 0 and the total, and 0 when either is not a finite
  number; a total kept only when it is positive and finite; a step in whole
  percents, 10 when it is not a positive, finite number; how far along a state
  is; and the whole percentage a bar shows. The clamp and the percentage never
  answer `NaN`; `progressRatio()` over a state built by hand can, and the
  percentage reads that as 0, as the bar does.
- `decimalPlaces(value)`, from `@ttylabs/sigil/components/slider`, is how many
  digits follow the point when a number is written out, exponent form included
  -- `1e-7` is 7 -- so that a sum of steps can be rounded back. The slider and
  `number()` read it.
- `DIGIT_COLUMNS`, from `@ttylabs/sigil/components/table`, is how many columns a
  digit key sorts by in `selectRow()` and `DataTable`: 9.
- `TREE_FIXED`, from `@ttylabs/sigil/components/tree`, is the frozen props of a
  run of a tree row drawn at its own width and never wrapped or squeezed -- a
  guide, a marker, a twisty -- which `tree()`, `selectTree()` and `TreeListView`
  spread into their texts.
- `noSize()`, from `@ttylabs/sigil/element`, is the measure of a `raw` element
  that takes no room of its own, such as an absolute one sized by its insets: the
  scroll box's track and thumb and the pane's edge.
- `finiteSize(size)`, from `@ttylabs/sigil/element`, is the size, or
  `undefined` for one that is not finite. A size option that is `Infinity` or
  `NaN` is read as not given by `rule()`, a progress bar's `barWidth`,
  `outline()`, `note()`, `tree()`, `table()`'s `gap` and `indent`,
  `markdown()`'s and `diff()`'s `width`, `calendar()`'s `indent`, a toast's
  `width` and the debug overlay's `height`. `renderBar()` draws nothing for one.
- `MAX_TIMER_DELAY`, from `@ttylabs/sigil/renderer`, is the longest a timer can
  be asked to wait, 2^31 - 1 milliseconds: past it the platform fires at once.
  The toast refuses a timeout past it and the clock waits in pieces no longer
  than it.
- `fitsTimer(delay)`, from `@ttylabs/sigil/renderer`, is whether a timer can
  wait that long: a finite number no greater than `MAX_TIMER_DELAY`. A
  spinner's and `tasks()`'s `interval`, a stopwatch or timer's `tick`, a
  typewriter's `interval` and a decrypt's `interval` and `revealInterval` take
  their default for one that does not fit, and a tooltip refuses such a `delay`,
  as `tasks()` refuses such a retry `delay`.
- `spinnerInterval(asked, frames)`, from `@ttylabs/sigil/components/spinner`,
  is how often a spinner draws: the interval asked for, else the set's, else 80.
  `tasks()` asks it for its spinner.
- `COMPONENT_NAMES`, from `@ttylabs/sigil/renderer`, is the name of every component the
  framework exports -- `For`, `Show`, `ScrollBox` and the rest -- as a read-only array. An
  owner path on a coded error is `in <For> > <Row> > effect`, and each name in it is
  `Function.prototype.name`, which a minifier renames. Hand the list to the bundler
  as `mangle.reserved` (`minify: { mangle: { reserved: [...COMPONENT_NAMES] } }` in
  rolldown, tsdown and the like) and those names survive minification at a cost of
  under 0.03% of a built app. `sigil build` does it for you. A top-level binding of your
  own with one of these names (a `function Pane` beside the framework's) makes the
  bundler rename one of the two to `Pane$1`, which is not on the list. `sigil build`
  writes the name back on that declaration with `Object.defineProperty(Pane$1, 'name',
  { value: 'Pane' })` after the bundler's rename and before the minifier's; a build of
  your own has to do the same, in a `renderChunk` step, to keep it.
- `handOver(handler, error, what, slot?)`, from `@ttylabs/sigil/renderer`, gives an error
  to a handler and never lets the handler's own throw out: one that throws is
  skipped, and what it was given and what it threw are written to stderr, each
  led by `what` (`Error in prompt: ...` and `Error in prompt error handler: ...`),
  with the exit code set. It is for a callback of yours that runs with nothing on
  the stack to catch it, such as the tail of a promise chain, and it is what the
  prompt uses for an `onError` that throws after the answer was given, and the
  decrypt for a `done` that rejected with nobody waiting on it. `slot` is the
  `main()` call's, from `captureSlot()`, and lets a callback that runs from a
  stream's listener print what the call's `crashes` says rather than the whole
  message.
- `captureSlot()`, from `@ttylabs/sigil/renderer`, takes the running `main()` call's
  slot, or `undefined` outside one. Call it where you make the thing that reports
  -- in the call, before any listener runs -- and hand the result to `handOver()`.
- `timed(on, run)`, from `@ttylabs/sigil/renderer`, wraps what a timer runs so
  that a throw goes where a test terminal is listening for one, and is uncaught
  where nothing is, as it is in an app. `on` is the stream the hook would be on --
  `terminal.stdin` -- and may be `undefined`. The toast, the clock and the decrypt
  arm their timers through it, and so does the input router.
- `decryptReveal(state, options)`, from `@ttylabs/sigil/components/decrypt`, is
  the helper `createDecrypt()` calls. `decrypt()` calls `createDecrypt()`. Run
  `decryptReveal()` inside a component body. It drives the effect for a `DecryptState`: one
  timer, rescheduled per tick, and none once nothing is hidden. The timer is
  unref'd unless `hold` says otherwise.

#### A typewriter

The typewriter itself is described with the element form of a component, below; its types are these.

`TypewriterOptions`, from `@ttylabs/sigil/components/typewriter`, is what `createTypewriter()` takes:
`text`, `cursor`, `chunk` -- a `Chunker`, `(value) => readonly string[]`, which `byWord` and `byLine`
are -- and `pace`, a `Pace`, `(chunk, index) => milliseconds`, or the flat `interval`. It returns a
`Typewriter`: `start()`, `append()`, `skip()`, `done()`, `stop()`, `write()`, `text`, `revealed` and
`revealing`. The three halves are `typewriterState()`, which makes a `TypewriterState` -- `text` and
`revealed` as signals -- `typewriterView(state, options)`, whose options are a
`TypewriterViewOptions`, the `cursor`, and `typewriterReveal(state, options)`, whose options are
`TypewriterRevealOptions`: `chunk`, `pace`, `interval` and `animate`, a function that says whether the
reveal is gradual. `revealSteps()` lays it out as `RevealStep`s, `{ chunk, end }`, with `end` how much
of the text is shown once the chunk has been taken.

#### Called on their own

These five are called on their own, rather than being a helper another built-in imports:

- `qrcode(value, options)`, from `@ttylabs/sigil/components/qrcode`, draws a QR code as
  text: the tree is painted onto a grid of its own and read back as lines. Its options
  are `QrcodeOptions`, which is `QrViewOptions` -- `QrEncodeOptions`, the `ecc` (a `QrEcc`: `'L'`,
  `'M'`, `'Q'` or `'H'`), `mask` and `version` of `encodeQr()`, and `QrLinesOptions`, the `form` (a
  `QrForm`: `'compact'` or `'large'`), `quietZone` and `invert` of `qrLines()`. A `QrMode` is how a
  payload was encoded: `'numeric'`, `'alphanumeric'` or `'byte'`.
- `enableDebugOverlay(view, options)`, from `@ttylabs/sigil/components/debug-overlay`,
  mounts a debug pane over a running renderer, appended to the root and out of flow.
  `DebugOverlayOptions` is what it takes -- `visible`, `height`, `follow`, `stats`,
  `input`, `key` and `log` -- and it returns a `DebugOverlayHandle`: `element`, `log`,
  `visible`, and `show()`, `hide()`, `toggle()` and `dispose()`.
- `largeText(value, options)`, from `@ttylabs/sigil/components/large-text`, renders
  a string as large text. The tree is painted onto a grid of its own and read back
  as lines, as wide as it came out rather than as wide as the terminal.
- `decrypt(text)`, from `@ttylabs/sigil/components/decrypt`, plays the effect and
  resolves when it is over.
- `createDecrypt(options)`, from `@ttylabs/sigil/components/decrypt`, is the
  same effect as a handle, returned not yet started, for a caller that wants to
  stop or retarget it rather than only wait. `decrypt(text)` is this, started
  and awaited. `start(text?)` plays it, assigning `text` restarts it over the
  new text, `stop()` snaps to the finished text and leaves it, `cancel()` erases
  what was drawn, `write(line)` writes a line that stays above the effect,
  `decrypting` says whether anything is still hidden, and `done` resolves when
  it is over, however it ended. With no terminal, or under a reduced-motion
  opt-out, the text is written once and `done` resolves.

#### The element form of a component, and what it is made of

A component with a tree in a full-screen app has its tree as a function of its
own, so that an app can place it. These are published, each from its own subpath
and not from `@ttylabs/sigil/components`, which is what an app calls:

- `calendarView(options)`, from `@ttylabs/sigil/components/calendar`, is the tree
  for one month: `date` is any day in it, `selected` the day to draw in reverse.
  It returns `{ element, width }`, the width the grid was built for.
- `qrcodeView(value, options)`, from `@ttylabs/sigil/components/qrcode`, is a QR
  code as a tree, and returns `{ code, element, width }`. Which modules are drawn
  follows the color scheme of whatever draws it, so a tree in a renderer redraws
  when `Renderer.setColorScheme()` moves it. `encodeQr(value, options)` is the
  encoder under it and returns a `QrCode`: `modules` is `[y][x]`, true for dark,
  without the quiet zone, with its `version`, `ecc`, `mask` and `mode`. It throws
  for an empty payload and for one that does not fit version 40.
- `largeTextView(value, options)`, from `@ttylabs/sigil/components/large-text`, is
  `largeText()` as a tree, and returns `{ element, width }`. The font is required:
  `parseFlf(source)` reads a `.flf` file into one and throws on a file that is not
  one, and `renderFiglet(value, font, options)` is what lays a string out in it,
  returning one string per row, padded to a rectangle. `LargeTextOptions` is what
  `largeText()` and `largeTextView()` take -- the `font`, a `layout` and the styled options -- and
  `FigletOptions` is what `renderFiglet()` does: a `layout`, a `FigLayoutMode` of
  `'full'`, `'kern'` or `'smush'`, in place of the font's. A `FigFont` is what `parseFlf()`
  returns: its `height`, `baseline`, `hardblank`, `comment`, `characters`, a
  `FigDirection` of `'ltr'` or `'rtl'`, and the `FigLayout` the file asked for, its
  `mode` and the six rules it smushes by, a `FigSmushRules`.
- `decryptState(text)`, `decryptView(state)` and `decryptReveal(state, options)`,
  from `@ttylabs/sigil/components/decrypt`, are the three halves of the decrypt
  effect for an app that places it in its own tree: the signals, the tree that reads
  them, and the timer that drives them, called inside a component body.
  `createDecrypt()` is the three put together. `DecryptOptions` is what `decrypt()`
  and `createDecrypt()` take, and a `Decrypt` is what the second makes. A
  `DecryptState` is the `text` and the `frame`, a `DecryptFrame` of rows of
  `DecryptFrameCell`s -- each `text`, `width` and whether it is still `hidden` -- and
  `masked`. `DecryptRevealOptions` is what `decryptReveal()` takes beside the
  `animate` that gates it, and it extends `DecryptPlanOptions`: how long each phase
  lasts, `jumble` and `reveal`, and the `random` source. `ASCII` and `CP437` are the
  `MaskAlphabet`s a cell is hidden with: `CP437`, the default, is the graphic
  characters of code page 437, and `ASCII` is for a terminal that cannot be trusted
  with anything else.
- `typewriterState(text)`, `typewriterView(state, options)` and
  `typewriterReveal(state, options)`, from `@ttylabs/sigil/components/typewriter`,
  are the same three halves for the typewriter. `createTypewriter(options)` is the
  three put together, returned not yet started: `start()` types the text, and where
  there is no terminal, or under a reduced-motion opt-out, the whole text is written
  at once. `byWord` and `byLine` are `chunk` functions, each from a string to the
  pieces it is revealed in; the default is a grapheme at a time.
- `createRepl(props)`, from `@ttylabs/sigil/components/repl`, is `Repl()` as a
  controller: `element` is the focusable prompt to place, `line` is a signal the
  app may also write, `history` is where its lines are kept, and `settle()` freezes
  it as left in the scrollback once a line is over. It is what a full-screen app
  uses when it holds the prompt itself rather than placing a component.

```js
import { createTypewriter } from '@ttylabs/sigil/components/typewriter';

const type = createTypewriter({ interval: 30 });
type.start('Compiling the answer...');
type.append(' done.');
type.done(); // reveals the rest and leaves the text behind
```

### `sigil/canvas`

A cell-addressable drawing surface, and the diff that puts it on screen.

```js
import { createCanvas, palette, ATTR } from '@ttylabs/sigil/canvas';

const canvas = createCanvas({ width: 20, height: 1 });

canvas.paint((p) => {
  p.text(0, 0, 'Loading', { fg: palette(4), bg: -1, attrs: ATTR.bold });
});

process.stdout.write(canvas.present().output);
```

A canvas is a rect of cells plus a way to reconcile it with what the terminal is
already showing. It is deliberately **not** a rect plus a position: where the
rect sits is a backend's business — inline at the bottom of a scrolling log, or
the whole alternate screen — and nothing above the canvas should know which.
Every coordinate here is relative to the canvas's own top-left, and every
movement the diff emits is relative to where the cursor started.

This is the bottom layer. It knows nothing about styles, elements or layout, and the layers above
draw onto it: see [The layers](#the-layers-under-the-renderer).

#### The diff is the point

Redrawing every cell on every frame flickers locally and is unusable over ssh. A
terminal is the one display where the wire between the renderer and the screen is
narrow enough to be the bottleneck, so `present()` compares the frame you painted
against the frame before it and emits only what differs:

```js
canvas.paint((p) => p.text(0, 0, 'hello'));
canvas.present().output; // the first frame is always full: "hello" and the blanks after it

canvas.paint((p) => p.text(0, 0, 'hallo'));
canvas.present().output; // moves the cursor and writes "a"
```

Unchanged runs shorter than a cursor move are painted through rather than
skipped, because a move costs bytes too. A style is emitted only where it
changes, and the frame always ends by resetting — the next thing written is the
app's own output, and it did not ask to be coloured.

#### Cells and wide characters

A cell holds one grapheme cluster. A cluster two columns wide — most CJK, most
emoji — occupies its own cell and leaves a **continuation** in the next one, so
the grid stays addressable by column even where the text is not.
`cellWidth(cluster)` is how many cells one grapheme takes: zero, one, or two.

```js
import { CellBuffer, StyleTable } from '@ttylabs/sigil/canvas';

const styles = new StyleTable();
const buffer = new CellBuffer(10, 1);

buffer.put(0, 0, '漢', styles.intern({}));
buffer.charAt(0, 0); // '漢'
buffer.charAt(1, 0); // '' — the continuation
```

`Painter.text()` takes **plain text**, one row per call. A cell grid expresses
styling as a style per cell, so a string carrying its own escape sequences has
nowhere to put them — they are stripped rather than painted, because painting
them writes `[31m` on the screen as visible text.

A control character is refused rather than dropped. A newline has no cell, so
dropping it painted a wrapped paragraph as one concatenated line; the caller has
to say which row each line goes on.

Overwriting either half takes the other with it. Left alone, the survivor is
half a glyph and every column after it on that row is shifted. A zero-width
cluster — a lone combining mark — is refused rather than given a cell, since
`graphemes()` has already attached it to whatever it modifies.

A cell that nothing has been painted into holds `BLANK`, a space, and the second column of a
wide cluster holds `CONTINUATION`, the empty string -- which is what `charAt(1, 0)` returned
above. `DEFAULT_STYLE` is the style of a cell nothing has styled: no colour of either kind, no
attributes and no link. It is frozen, and it is what a `StyleTable` holds at index `0`, so
`styles.intern({})` is always `0`.

A `paint()` callback is handed a `Painter`, whose calls are:

| Call                                          | What it does                                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text(x, y, text, style?)`                    | Paints one row of plain text and returns the columns it used. A glyph with a `DEFAULT_COLOR` background keeps the background already in that cell     |
| `fill(x, y, width, height, style?, cluster?)` | Fills a rectangle, with a blank unless `cluster` says otherwise. Unlike `text()`, a fill is a background, so it replaces what was under it            |
| `overlay(x, y, length, transform)`            | Restyles a run of cells already painted: `transform(style, x, y)` returns the style to leave, or `undefined` to leave a cell alone. Selection uses it |
| `clip(box, draw)`                             | Runs `draw` with every cell outside `{ x, y, width, height }` left alone. Clips nest by intersection                                                  |
| `inside(x, y)`                                | Whether a write there would land: on the grid and inside the clip                                                                                     |
| `backgroundAt(x, y)`                          | The background already in a cell, `DEFAULT_COLOR` where there is none, for something blending over it                                                 |
| `cursor(x, y, { shape?, blink? })`            | Asks for the terminal's own cursor at a cell once the frame is on screen: `shape` is `'block'` (the default), `'bar'` or `'underline'`. The last wins |

`ATTR` is the attribute bitmask: `bold` 1, `dim` 2, `italic` 4, `underline` 8, `inverse` 16,
`hidden` 32, `strikethrough` 64 and `overline` 128, with `none` 0, so `ATTR.bold | ATTR.italic`
is both. `selectedStyle(style)` is the style a selected cell is shown in, which is reverse video
**toggled** rather than set, so a cell already drawn inverse comes out un-inverted and the
highlight is visible on every cell. `seeded(seed)` is a small deterministic generator of
fractions in `[0, 1)` (a `Random`), which `dissolveMask()` and the other mask generators accept
in place of `Math.random` so a run can be reproduced. It starts small: the first draw is nearly
linear in the seed, so one generator across a loop is the shape to copy, not a fresh one per
round.

#### Styles

A cell's style is a foreground, a background, and a bitmask of attributes.
Colours are one number whatever their kind, so any two compare with `===`:

| Builder         | What it is                                                |
| --------------- | --------------------------------------------------------- |
| `DEFAULT_COLOR` | the terminal's own, whatever the user set                 |
| `palette(n)`    | `0`–`7` basic, `8`–`15` bright, `16`–`255` the xterm cube |
| `rgb(r, g, b)`  | 24-bit                                                    |

Styles are interned: a cell holds an index into a `StyleTable` rather than an
object, because a grid repeats a handful of styles across thousands of cells and
the diff asks "same style?" once per cell. `transition(from, to)` is the SGR
sequence that turns one cell style into the other, or nothing when they already
agree. A layer dissolving into the next is a mask and a threshold, below, not this.

Extended colours are emitted in the semicolon form (`38;2;255;128;0`), matching
`sigil/ansi`. That is the spelling every terminal that does 256 or 24-bit colour
accepts; the colon form the specification actually describes is implemented by a
strict subset.

Degrading a colour a terminal cannot show is not this module's job — what it is
handed is what it emits.

#### Reading a frame

`canvas.toString()` and `CellBuffer.toLines()` give the frame as plain text, with
no styling and with continuations contributing nothing — so a line reads the way
it renders. That is what snapshots want, and what makes a failing layout test
readable as a picture. `toString()` trims trailing blanks; `toLines()` does not,
for when the exact width matters.

#### Layers, masks, and transitions

A frame may have **layers** composited over it: a second grid plus where its
top-left sits relative to the canvas's, with an optional mask saying which of its
cells show. The screen position a canvas refuses to know is a backend's; a
layer's origin is canvas-relative, so it is a number the canvas may have.

```js
import { maskThreshold, wipeMask } from '@ttylabs/sigil/canvas';

const mask = wipeMask(canvas.width, canvas.height);
canvas.layers.push({ cells: canvas.snapshot(), mask, x: 0, y: 0 });

for (let frame = 30; frame >= 0; frame--) {
  mask.threshold = maskThreshold(frame / 30); // 1 reveals all of it, 0 none
  canvas.paint(drawTheNewState);
  process.stdout.write(canvas.present().output);
}
canvas.layers.length = 0;
```

`snapshot()` is the point. A dissolve can be faked in the `paint()` callback by
painting conditionally; what cannot is that a transition needs the **previous
screen's content**, and by the time anybody wants one the state that produced it
is gone. That snapshot is the only thing here a caller could not write for
themselves — the rest is `layers`, which is an ordinary array, and the last entry
is on top.

A mask is one byte per cell saying _when_ that cell shows, plus a threshold: a
cell is in when `values[i] <= threshold`. `masked(mask, x, y)` is that question
for one cell, and a cell outside the mask's rectangle is not in it.
`dissolveMask()` is a shuffled even
ramp, `blueNoiseMask()` is the same ramp spread so no step of it clumps (a
repeating 64x32 tile of blue noise, built once per process, so a mask costs about
a millisecond at any terminal size), `wipeMask()` is a hard edge, and
`irisMask()` is a circle opening out. Generate one **once** and ramp the
threshold; a per-frame random flickers. `maskThreshold()` is the arithmetic
between a fraction and a threshold, and it exists because both ends are off by
one.

`MASK_MAX` is the largest value a mask holds, `255`, and the threshold at which every cell
shows. `openMask(width, height)` is a mask that shows everything, for a slot that needs a mask to
exist before there is a ramp to put in it, and it is the start of one of your own: a mask's
`values` is a `Uint8Array` that can be filled with `values.set()` from whatever a spiral or a
Bayer matrix comes to, each value being that cell's position in the reveal, `0` to `MASK_MAX`.

A layer is live for as long as it is in `layers` — its style indices are swept
with the canvas's, so a buffer taken out and put back across a sweep holds
indices that moved. Leave it in with `threshold: -1`, which composites nothing. A
resize drops the stack, because a transition spanning one is undefined. And
`canvas.painter(cells)` is how a layer gets painted: a cell holds a style
_index_, so a grid painted through a table of its own means something else here.

Into a pipe the whole thing collapses to the end state, with no special case: a
backend with no terminal returns before `canvas.present()` -- `render()` does call
`backend.present()`, which is the method that writes the text and skips the diff
-- so there is nothing on screen
to snapshot, the layer composites nothing, and each frame of the ramp is the new
state.

A snapshot also says what it looks like: `snapshot.cellStyle(x, y)` is the `Style`
a cell is drawn in, read through the style table that painted it without the table
being handed out. That is what [`@ttylabs/screenshot`](https://github.com/ttylabs/sigil/blob/main/packages/screenshot/README.md)
reads to turn a frame into an SVG or a PNG, and `rgbChannels(color)` is the other
half -- a 24-bit colour's channels, `rgb()` read backwards.

#### Finer than a cell: `Dots` and `Pixels`

Two grids draw at finer than a cell by picking the character that looks like it.
`Dots` is braille, two dots across and four down a cell in one colour, for shape:
plots and sparklines. `Pixels` is half blocks, one pixel across and two down a
cell with a colour each, for pictures. Both are sized in cells, ignore a point
outside the grid, and leave a cell with nothing drawn in it alone, so either can
sit on a background something else painted.

```js
import { palette, Pixels } from '@ttylabs/sigil/canvas';

const pixels = new Pixels(20, 5); // 20 pixels across, 10 down
pixels.set(3, 7, palette(2));
canvas.paint((p) => pixels.blit(p, 0, 0, { colorLevel }));
```

`blit()` takes the colour level, and only 0 (or below) changes anything. With no
colour to write, a picture is drawn as **shapes** with no colour of their own: a
pixel set to anything but `DEFAULT_COLOR` is on, and a cell is `█`, `▀` or `▄` by
which of its halves are on. A shape keeps the background under it, as any text
does, which at level 0 is the terminal's own unless you filled one. So a caller
that wants a picture to mean something in a pipe or under `NO_COLOR` decides
there which pixels are on, setting the others to `DEFAULT_COLOR`. At every other
level, and with no options, each half keeps its colour; `Pixels` does not
quantize, so at 256 or 16 colours set colours already quantized.

#### A selection

A selection is two cells and a mode -- `{ anchor, focus, mode }` -- over the **painted grid**
rather than over the element tree, so it copies what is on screen, wrapped lines and columns
included. `createSelection(anchor, focus, mode)` builds one: `focus` defaults to `anchor`, and
`mode` to `'linear'`, which runs along the rows the way a terminal's own selection does, where
`'block'` is the rectangle the two cells span. Both ends are inclusive, so an anchor and a focus
on the same cell select that cell.

```js
import { createSelection } from '@ttylabs/sigil/canvas';

const view = render(App);
view.setSelection(createSelection({ x: 0, y: 2 }, { x: 11, y: 4 }, 'block'));
view.selectionText(); // the cells under it, as laid out
view.setSelection(undefined);
```

`Renderer.setSelection()` takes one and repaints, and `selectionText()` reads it back off the
last frame. `enableSelection()` makes the same selection from a drag, and can copy it to the clipboard on
release.

#### Where a canvas sits: a backend

A canvas is a rect and a backend is where the rect is. `createInlineCanvas({ height, width,
terminal })` anchors one to the last rows of the screen, so what it draws stays in the
scrollback when it is done: `height` rows (one by default), as wide as the terminal unless
`width` says otherwise, and following the terminal when it resizes.
`createFullscreenCanvas()` takes the alternate screen instead and gives it back, and
`createSinkCanvas()` draws nowhere, which is what a run asked to be quiet gets. Each returns a
`CanvasBackend`:

```js
import { ATTR, createInlineCanvas, palette } from '@ttylabs/sigil/canvas';

const backend = createInlineCanvas({ height: 2, width: 24 });

backend.render((p) => p.text(0, 0, 'building', { fg: palette(2), bg: -1, attrs: ATTR.bold }));
backend.write('a line that stays above the frame'); // a console.log() would land inside it
backend.resize(24, 3); // inline only: how many rows it needs is the content's to say
backend.done(); // leaves the last frame in the log and gives the cursor back
```

`render(draw)` paints and presents in one call. `canvas` is the grid underneath, for `paint()`
and `present()` by hand; `stop()` erases the frame instead of leaving it; `isLive` is `false`
for a pipe or a file, where each frame that differs is written once as plain text instead of
being repainted in place; and `terminal` is what it draws through. `toCanvas(column, row)`
turns a mouse report's one-based screen position into a canvas cell, and answers `undefined`
until `locate()` has asked the terminal where the canvas sits.

#### What a backend owes it

`present()` is `diffCells(previous, next, { styles, full })` over the grid on screen and
the one just painted: it returns a `DiffResult` whose `output` is the sequence that turns
one into the other, starting from the canvas's top-left, with `cells` drawn and the
`column` and `row` it left the cursor on. `full: true` repaints every cell, which is what a
resize needs, since the grid on screen described a terminal that no longer exists.

Movement is relative, and downward movement never scrolls — so **every row of the
canvas has to exist below the cursor before `present()`'s output is written.** A
canvas rendered with the cursor on the last row of the screen paints all of its
rows onto that one line. `DiffResult` also reports `wrapPending`, set when the
last thing written was a row's final column and the terminal's deferred wrap is
armed; any cursor movement clears it, so only a backend that writes immediately
afterwards has to care.

#### The types

Every shape the section above takes or hands back is exported as a type, and is covered by the
package's semver as the functions are.

- `CanvasOptions` is `{ height, width }`, the size of a canvas in cells: what `createCanvas()` takes.
- `Canvas` is what `createCanvas()` returns: `paint()`, `present()`, `snapshot()`, `painter()`,
  `clear()` and `resize()`, the `width` and `height`, the `layers` array, `toString()`, and `cells`, the grid the last frame
  was painted into, for reading.
- `CanvasStats` is `canvas.stats`: `bytes` the last `present()` wrote, `cells` it drew, how many
  `styles` are interned and how many `sweeps` the table has had. Every number is one the canvas
  already had, so reading it costs nothing.
- `Clip` is a rectangle of cells, `{ height, width, x, y }`, which `painter.clip(box, draw)`
  confines a draw to. It is the canvas's own four numbers rather than the layout engine's `Box`,
  because the canvas sits below layout.
- `CursorPlacement` is where a frame asked the terminal's own cursor to be -- `{ blink, shape, x, y }`
  -- which `painter.cursor()` records on the grid and a backend reads after the frame.
- `Layer` is one entry of `canvas.layers`: `{ cells, mask?, x, y }`, a grid, the canvas-relative
  position of its top-left, and the mask that says which of its cells show.
- `Mask` is `{ height, width, values, threshold }`: a byte per cell saying when that cell shows, and
  the threshold a frame ramps. `IrisOptions` is what `irisMask()` takes, `{ aspect?, x?, y? }` --
  where the circle opens from, and how many rows a column is worth -- and `WipeDirection` is which
  edge `wipeMask()` starts from, `'up'`, `'down'`, `'left'` or `'right'`.
- `DiffOptions` is `{ styles, full? }`, what `diffCells()` takes: the `StyleTable` both grids were
  painted with, and whether to repaint every cell. `present()` builds one for you.
- `Cell` is `{ x, y }` in the canvas's own zero-based coordinates, and `Selection` is
  `{ anchor, focus, mode }` of two of them. `SelectionMode` is `'linear'` or `'block'`.
- `PixelsBlitOptions` is `{ colorLevel? }`, what `pixels.blit()` takes as its fourth argument.
- `ImageRect` is a rectangle of a picture in its own pixels, `{ height, width, x, y }`, fractional
  where it needs to be: the `from` of `resampleImage()`.
- `CanvasBackend` is documented above. Each backend is made from its own options:
  `InlineCanvasOptions` is `{ height?, terminal?, width? }`, `FullscreenCanvasOptions` is
  `{ terminal? }`, `Draw` is `(painter, canvas) => void`, the callback `render()` takes, and
  `CursorProbe` is the `() => Promise<{ column, row } | undefined>` that `locate()` is handed to
  ask the terminal where its cursor is.

### `sigil/input`

One thing owns stdin: a router that reads it, decodes it, and dispatches.
Components subscribe rather than attaching their own `data` listeners, because
two of those fight over the stream and neither can see what the other consumed.

```js
import { createInput } from '@ttylabs/sigil/input';

const input = createInput({ root: view.root });

input.bind((event) => {
  // every key, ahead of the tree
  if (event.key.ctrl && event.key.name === 'c') quit();
});

input.onPaste((event) => insert(event.text)); // a bracketed paste the tree did not take
input.onResize(({ width, height }) => redraw());
input.stop(); // puts back only what it turned on
```

A key reaches the bindings, then the focused element, then its ancestors, then
the fallbacks, then the default action. Bindings come first so that quitting
always works — an app that cannot be quit because a focused text input swallowed
Ctrl-C is the failure that ordering prevents. **Tab is last**, so a component that
wants Tab keeps it by stopping the event rather than by asking to be left out of
the focus ring.

The layer between is for an app-wide key that a focused field outranks:

```js
input.fallback('/', () => input.focus.focus(filter), { description: 'filter' });
input.fallback('s', () => sortNext(), { description: 'sort' });
```

A `bind('q', fn)` is consulted before the focused element, so it quits while
somebody types a word into a field, and an `onKey` on the root is reached only by
bubbling up from a focused element, so with nothing focused no key reaches it. A
fallback is after the focused element and its ancestors: a field that takes `q`
stops the event and the fallback never sees it, anywhere else `q` falls through
to it — and with **nothing focused** it is the one layer that still runs. It is
one key, modifiers allowed (`'ctrl+r'`); a spec naming two throws, and a sequence
stays with `bind()`. A key a fallback matches is claimed, so the Tab default does
not also see it; a pasted key never reaches one. `fallback()` returns the function
that removes it.

[`runApp()`](#sigilapp) already registers one for `q` (its `quitKey`), described as
`quit`, so an app does not write that one. An app's own `fallback('q', …)` runs
**as well as** the runner's -- every fallback on a key runs -- unless it passes
`quitKey: false`.

An element that is unmounted or stops being displayed gives up the focus to the stop
that took its place, the way a browser blurs one. `runApp()` does it in the frame, after
the layout, so the key help and `:focus` agree with the screen before a key is typed; an
app that draws its own frames calls `input.reconcile()` there, which answers whether the
focus moved. A key and a paste ask as well, so nothing reaches a hidden element in the
window before a frame, and a box a handler has just shown with an inline `display` is
shown to the very next key in the same read, so a handler that shows a box and focuses
something inside it keeps that focus. The one thing an inline `display` cannot beat is an
`!important` rule in a sheet; `runApp()`, `page()` and the prompts ask their cascade for
it, and an app that draws its own frames passes `hiddenBySheet(cascade)`, exported from
`@ttylabs/sigil/input`, as the `hiddenBySheet` option of `createInput()` if it has such a
rule. Without it a shown element is shown.

A bracketed paste goes the other way round, which is the mouse's order: the
focused element's `onPaste` and then each ancestor's are offered it first, the
router's `onPaste()` handlers see what none of them stopped, and what nothing
stops is typed in as keys flagged `paste`. So a focused [text field](#a-text-field)
has a paste that an app-wide handler registered at startup would otherwise have
taken. A paste cannot quit anything, so nothing about it needs the bindings first.

A router refuses to exist where stdin is not a terminal. It exists to read keys,
so one that never can is a bug in the app rather than a state to carry through
every dispatch as a branch.

`canReadKeys({ terminal, stdin })` asks that question without building
anything: `true` when the terminal and its input are both a TTY. Both default
the way `createInput()`'s do. Every prompt asks it before asking anything, so it
is how to skip work that only a prompt or a router needs. `sigil package` uses
it to refuse without fetching the runtime releases its picker would have
offered.

#### Describing a binding

```js
input.bind('ctrl+s', save, { description: 'save', group: 'file', priority: 5 });
input.describe('enter', { description: 'open', scope: list });
input.bindings(); // what applies to the focus right now, in dispatch order
```

A description is read by a listing and by nothing in dispatch: a binding without
one behaves as it always did and is simply not listed. `bindings()` returns
app-wide entries first, then the scoped ones from the focused element outwards,
then the `fallback()` ones, and subscribes whatever effect reads it to the focus
and to the set changing. A fallback is listed wherever the focus is: the router
cannot know whether the focused field will take the key, so with a text field
focused a footer still shows `q  quit` and pressing `q` there types it.
`describe()` is for a key an element's `onKey` handles, which the router cannot
read; `scope` is the element whose focus -- or whose descendants' -- makes it
apply. [`keyHelp()`](#a-key-help-footer) is the footer built on it.

A dialog or an open menu takes every key, so while one is up the app's keys are
dead and `bindings()` stops listing them: it returns what the overlay on top
describes about itself, then the scoped entries for elements inside it. The
built-in `openModal()` and the menus do this on their own. An overlay of your own
that takes every key with `input.bind(fn)` says so with `input.hold(element)`, and
describes the keys it answers with the hold's `describe(keys, { description })`;
`release()` hands the footer back. A key of your own inside a dialog's body is
declared the usual way, with `input.describe(keys, { description, scope: body })`.

#### Key specs, sequences and a leader

A key is written as a **spec**, which is what `bind()`, `fallback()`, `describe()`
and `leader()` all take: modifiers joined by `+`, then the key, so `'ctrl+s'`,
`'alt+up'`, `'shift+tab'` and `'q'`. A sequence is specs separated by whitespace,
`'g g'` or `'ctrl+x ctrl+s'`. `alt`, `meta` and `option` are three spellings of
one modifier, and `alt` is what is printed. A spec that cannot be a key throws a
[`KeySpecError`](#inputerror-and-keyspecerror) where it is written rather than
becoming a binding that never fires: an empty spec, a repeated modifier, a name
of more than one character the decoder does not produce, and `shift+a`, because a
terminal sends Shift-A as `A` with no shift flag -- write `'A'`.

```js
import { parseKeys, formatKey, formatKeys, KEY_NAMES } from '@ttylabs/sigil/input';

const patterns = parseKeys('Ctrl+X g'); // [{ ctrl: true, meta: false, name: 'x', shift: false }, ...]
formatKeys(patterns); // 'ctrl+x g'
formatKey(patterns[0]); // 'ctrl+x'
KEY_NAMES.has('pagedown'); // true: every name that is not a single character
```

`parseKeys(spec)` returns one `KeyPattern` per key. `formatKey()` and `formatKeys()`
are the one canonical spelling -- modifiers in the order `ctrl`, `alt`, `shift`,
then the name, one space between keys -- for a spec and for a decoded `Key`
alike, so what an app prints in a status line and what a binding is looked up by
cannot disagree. `KEY_NAMES` is the set of names the decoder gives a key that is
not a character (`up`, `enter`, `f5`, `space` and the rest): a name outside it
that is longer than one character is a `KeySpecError`.

`parseFallbackKey(spec)` is `fallback()`'s own reading of its spec -- exactly one
key, or a `KeySpecError` -- for a caller that wants to refuse a bad spec before it
has a router to give it to, as `runApp()` does for `quitKey`.

A sequence binding is consulted after every function binding and before the
focused element. The keys of one that is part way through are `input.sequence`,
a signal, and `formatKeys(input.sequence.get())` is what a status line shows:

```js
input.bind('g g', () => scrollToTop(), { description: 'top' });
input.bind('ctrl+x ctrl+s', () => save(), { description: 'save' });

const space = input.leader('space'); // one declaration, however many sequences
space.bind('f', () => openFile(), { description: 'open' }); // `space f`
space.bind('b', () => openBuffers(), { description: 'buffers' });
space.dispose(); // takes off everything bound through it

input.sequence.get(); // the keys so far, [] when nothing is pending
```

While a sequence is pending, the next key is claimed only where a continuation
was bound on it; anything else cancels the sequence and is dispatched from the top,
so a key nobody named is never swallowed. A key that is **both** a binding and the
start of a longer one -- `g` and `g g` -- waits `SEQUENCE_TIMEOUT` (500 ms) for the
next key, and `createInput({ sequenceTimeout })` says another number. A key that
is only a prefix waits for as long as it takes. A function binding sees every key
before the trie, so a pending sequence cannot make an app unquittable.

`createTrie()` and `addBinding(root, patterns, handler)` are the structure the
router keeps those bindings in, for a program that wants the same behaviour
without a router: `createTrie()` is an empty root, `addBinding()` adds a binding
and returns the function that takes it off again, and **that function prunes**,
so unbinding `g g` does not leave `g` holding keys back for ever. A `SequenceNode`
has `children`, `handlers`, `parent` and `spec`.

`isAbort(key)` is whether a key means give up and go away: Ctrl-C, or Ctrl-D.
Every prompt asks it, and an app's own key handler can ask it for the same two
keys.

It is also on `@ttylabs/sigil/components/keys`, beside `decodeKeys(chunk)`, the
decoder under the router: it turns what a terminal wrote in raw mode into the
`Key`s it carries, for a program that reads stdin itself.

#### `InputError` and `KeySpecError`

Two classes an app may catch, both plain `Error`s with a `name` of their own, and
neither a `CLIError` -- they are what is thrown when the **program** is wrong, not
when its user is, so an uncaught one is a [crash](#a-crash).

```js
import { createInput, canReadKeys, InputError, KeySpecError } from '@ttylabs/sigil/input';

try {
  createInput().stop(); // throws InputError when stdin or the terminal is not a TTY
} catch (err) {
  if (err instanceof InputError) console.log('no terminal to read keys from');
}

if (canReadKeys()) {
  const input = createInput();
  try {
    input.bind('shift+a', () => save());
  } catch (err) {
    if (err instanceof KeySpecError) err.message; // 'A terminal does not report shift with a character: write "A" ...'
  }
}
```

`InputError` is `createInput()` being asked for a router where nobody can type:
stdin or the terminal's output is not a terminal. Ask `canReadKeys()` first and
build the router only when it says yes, which is also what [`runApp()`](#sigilapp)
does, answering with a `CLIError` of its own. `KeySpecError` is a spec that
`parseKeys()`, `bind()`, `fallback()`, `describe()` or `leader()` refused.

#### The types an app names

A component or an app that takes a router, a key or a mouse event as a parameter
names these, all exported as types from `@ttylabs/sigil/input`:

| Type                                                         | What it is                                                                                                                                                                                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InputRouter`                                                | what `createInput()` returns: `bind`, `fallback`, `describe`, `hold`, `bindings`, `leader`, `onMouse`, `onPaste`, `onResize`, `onEnd`, `query`, `sequence`, `keyboard`, `focus`, `hovered`, `reconcile`, `feed` and `stop` |
| `InputOptions`, `InputStream`                                | what `createInput()` takes: `root`, `terminal`, `stdin`, `mouse`, `paste`, `keyboard`, `sequenceTimeout`, `onError`, `hiddenBySheet`; and the narrow shape of a readable stream it reads                                   |
| `Key`                                                        | a decoded key: `name`, `ctrl`, `meta`, `shift` and the `sequence` of bytes the terminal sent                                                                                                                               |
| `KeyEvent`, `KeyHandler`                                     | a key on its way through the tree -- `key`, `paste`, `current`, `target`, `stop()` -- and a function that takes one                                                                                                        |
| `FallbackHandler`                                            | what a `fallback()` runs: the `Key` alone, because a fallback that matches has claimed it                                                                                                                                  |
| `PasteEvent`, `PasteHandler`                                 | pasted text and its `stop()`, and a function that takes one                                                                                                                                                                |
| `BindingHelp`, `DescribeOptions`                             | a description, a `group` and a `priority`; and the same with the `scope` element for `describe()`                                                                                                                          |
| `BindingInfo`                                                | one entry of `bindings()`: `description`, `group`, `keys`, `priority`, `scope`                                                                                                                                             |
| `KeyHold`, `LeaderBindings`                                  | what `hold()` and `leader()` hand back                                                                                                                                                                                     |
| `KeyPattern`, `SequenceHandler`, `SequenceNode`              | one key of a spec; what a sequence binding runs, handed the keys that completed it; a node of the trie                                                                                                                     |
| `FocusRing`, `FocusSignal`, `FocusMove`                      | `input.focus`: `current` (a signal that also has `onMove(listener)`, called at every move with the element left and the one reached), `focus(element)`, `next()`, `previous()` and `ring()`                                |
| `MouseEvent`, `MouseHandler`, `MouseOptions`, `MouseSurface` | see [the mouse](#the-mouse)                                                                                                                                                                                                |
| `MouseButton`, `MouseEventKind`, `WheelDirection`            | the buttons (`left`, `middle`, `right`, `extra1` to `extra4`), the kinds and the wheel directions the mouse's events carry                                                                                                 |

`input.keyboard` is a signal that is `true` once the terminal has answered
`createInput({ keyboard: true })`'s query and the Kitty keyboard protocol is on,
which is when `shift+enter` is a key of its own and not Enter. `input.onEnd()` is
told when stdin ends or errors, since nothing will be typed again; `input.feed()`
hands the router bytes as though the terminal had sent them, which is how a test
types; `input.hovered` is the element under the pointer and is `undefined`
without `mouse.motion`. `onError` is where a throw from any handler goes, since
a handler runs inside the stream's `data` listener where nothing else catches
it; `runApp()` supplies one that ends the app with the terminal given back.

#### How long the router waits

Each of these is a number of milliseconds or of code units, exported so that a
program that reads stdin the router's way can use the router's figures, and so
that a test can wait exactly as long as one does.

| Constant           | Value  | What it bounds                                                                                                                                                        |
| ------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ESCAPE_TIMEOUT`   | 50     | how long a partial escape sequence waits for the rest of itself, so a lone Escape is a key                                                                            |
| `SEQUENCE_TIMEOUT` | 500    | how long a key that is both a binding and a prefix waits for the next one; `createInput({ sequenceTimeout })` overrides it                                            |
| `PASTE_TIMEOUT`    | 1000   | how long a bracketed paste may go quiet before what was held is handed over as the paste and keys are read again                                                      |
| `PASTE_LIMIT`      | 32 MiB | how much of a paste whose end marker has not come is held, in UTF-16 code units, before it is handed over                                                             |
| `HELD_LIMIT`       | 16 KiB | how much of an unfinished escape sequence is held before it is read as it would have been on a timeout, which bounds garbage on stdin                                 |
| `QUERY_TIMEOUT`    | 250    | how long a [capability probe](#asking-the-terminal-what-it-is) waits for a terminal that answers nothing                                                              |
| `DOUBLE_CLICK_MS`  | 400    | two presses on one cell this close together are a double-click, which is what `MouseEvent.clicks` counts against; a component that counts its own clicks reads it too |

#### The mouse

Opt in, per router. Nothing is reported until you ask for it.

```js
const input = createInput({
  root: view.root,
  mouse: { surface: view.backend, motion: true },
});

input.onMouse((event) => {
  // everything the tree did not stop, and what it stopped with stop({ router: true })
  event.kind; // click mousedown mouseup mousemove wheel mouseenter mouseleave
  event.x; // the canvas's own cells, not the screen's
  event.y;
  event.button; // left middle right extra1..4, or undefined
  event.wheel; // up down left right, on a wheel event
  event.target; // the element hit, if any
  event.origin; // on a click, the element the press landed on
  event.paired; // on a mouseup, false when the router saw no press behind it
  event.clicks; // on a mousedown, mouseup and click: 1, 2, 3... presses in a row
  event.stop(); // a stopped mousedown suppresses click-to-focus
});
```

`event.clicks` counts presses of one button on one cell, each within `DOUBLE_CLICK_MS` of the
last, measured press to press: `2` is a double-click and `3` a triple-click, and a release and
the click it ends carry the count of their press. A press on another cell, or after a pause,
is `1` again.

`event.stop({ router: true })` ends the walk of the tree and still runs these handlers, for an element that
keeps the event from everything above it but not from a handler that reads the gesture, such as a
selection. A stopped `mousedown` still suppresses click-to-focus.

`surface` is the canvas backend, because translating a report is the backend's
job: a report is absolute and a canvas is relative to its own top-left. Full
screen is free — the alternate buffer starts at the origin — while an inline
canvas has to learn which screen row it begins on, which costs one cursor report
and is re-learnt whenever the anchor is thrown away by a resize or a write above
the region.

Only the SGR encoding (`1006`) is read. The legacy one writes a coordinate as a
single byte, so it runs out at column 223 — an ordinary width on a wide monitor —
and there is no reason to accept an encoding that cannot describe the screen it
is reporting about. A terminal too old for SGR reports nothing rather than
reporting the left two thirds of itself.

`motion: true` is xterm's `1003`, which reports **every cell the pointer crosses**
for as long as the app runs, over what may be an ssh link. That is what `:hover`,
`mouseenter` and `mouseleave` cost. Without it they match nothing — which is what
they did before there was a mouse at all, so no stylesheet changes meaning by
turning tracking on.

A press captures the pointer, so a drag that wanders off the region still reaches
whatever it started on. The consequence is that `x` and `y` may be outside the
canvas on a captured event, exactly as `clientX` is during a drag in a browser.

Meanwhile `:hover` follows the pointer, and an element the drag crosses is told
`mouseenter` and `mouseleave` but none of the moves between them, which are the
holder's. An element that wants those too sets `hearsDrags`: under `motion: true`
it is then handed each move of somebody else's drag while the pointer is over it,
as a `mousemove` addressed to itself and not bubbled, after the holder has had
it. The holder still gets every move and the release. A `Treemap` sets it, so a
drag that begins elsewhere reports the tiles it crosses.

```js
element.hearsDrags = true;
element.onMouse = (event) => {
  if (event.kind === 'mousemove') {
    showDropTarget(event.x, event.y); // an app's own
  }
};
```

`MouseEvent` is what a handler is handed, and what a component that takes a mouse
event as a parameter names. `kind` is one of the four a terminal reports
(`mousedown`, `mouseup`, `mousemove`, `wheel`) or one of the three the router
derives (`click`, `mouseenter`, `mouseleave`); `button` is `left`, `middle`,
`right` or `extra1` to `extra4`, and the extras are buttons 8 to 11 on the wire,
which a terminal maps to whatever it likes, so they are not named `back` and
`forward`; `wheel` is `up`, `down`, `left` or `right`. `ctrl`, `meta` and `shift`
are the modifiers held. `MouseOptions` is `{ surface, motion? }`, and
`MouseSurface` is what the router asks of a canvas -- its `width`, `height` and
`origin`, a way to `locate()` itself and `toCanvas(column, row)`, which translates a
screen coordinate -- and every canvas backend answers it.

`MouseReportKind` is the four kinds a terminal reports, and `MouseEventKind` those four with the three the router derives.

`parseMouseReport(sequence)` reads one SGR report, `ESC [ < Cb ; Cx ; Cy M` (`m`
for a release), into a `MouseReport`: the `kind`, `button`, `wheel`, the
modifiers, and the terminal's own **one-based** `column` and `row` in screen
coordinates. It returns `undefined` for anything else. The router asks it of
every sequence it decodes, so call it only on a sequence of your own, from a
`feed()` or a test. **Never print a report's own bytes where the user can see
them**: iTerm2 reads a run of them in the next 100 ms of screen text as an echo
and offers to turn mouse reporting off mid-run, so a debug line says what a report
meant, or spaces the bytes.

#### Turning the mouse on takes text selection away

This is the cost to know about before reaching for any of the above, and it is
not a bug in sigil or in the terminal.

Normally _the terminal_ does the selecting. You drag, it highlights characters,
it remembers which ones, and the system copy shortcut copies them; the program
running inside is not involved and does not even know you dragged. The moment an
app enables mouse reporting, the terminal stops interpreting the mouse and
forwards it to the app instead — so it has no selection of its own, and **the
user's usual copy shortcut stops working.**

Most terminals let the user override that by holding a modifier while dragging,
but which modifier is the terminal's own choice and is nothing an app can detect
or influence: shift in xterm and most of what followed it, and **alt/option in
iTerm2, where shift does nothing at all.**

The system shortcut itself cannot be made to work, and it is worth knowing why
rather than looking for the option. Cmd-C on macOS, and Ctrl-Shift-C in many
Linux terminals, is a menu command belonging to the terminal application: it is
consumed before anything is sent to the program, and there is no byte sequence
for it that a terminal program can receive. There is nothing for sigil to decode,
so nothing it could offer to handle.

So an app that turns tracking on owes the user a way to copy, which is
`enableSelection()`, exported from `@ttylabs/sigil/renderer`:

```js
import { enableSelection } from '@ttylabs/sigil/renderer';

const selection = enableSelection(view, input);

// there is no default binding for copy -- pick one and call copy()
input.bind((event) => {
  if (event.key.ctrl && event.key.name === 'y') {
    event.stop();
    const copy = selection.copy(); // OSC 52, so it works over ssh
    status(copy.written ? `sent ${copy.bytes} bytes` : `refused: ${copy.refused}`);
  }
});
```

Drag to select. Alt-drag selects a rectangle, which is what copies one pane of a
two-column layout without the other. Shift and an arrow key extend a selection
while nothing is focused. A `text` element is selectable by default and a `raw`
one is not, so a sparkline's block characters stay out of the clipboard — the
`selectable` prop overrides either, and it inherits.

An app that would rather not claim a key passes `{ copyOnRelease: true }`: letting go
of a drag copies what it selected, through the same `copy()`. Only the release that ends
a drag the driver began does -- an unshifted left press, then the left release -- so a click copies nothing and neither does a stray release.

Five things about it that are decisions rather than gaps:

- **The selection is over the painted grid, not over the element tree.** The grid
  is what the user is pointing at, it handles wide characters because the cell
  grid already does, and a flexbox tree has no reading order to walk — a
  `row-reverse` of three texts has no answer, and neither does an absolutely
  positioned overlay lying across a paragraph. The cost is that a wrapped
  paragraph copies with its wrap points in it, which is what selecting from a
  terminal has always given you.
- **There is no default binding for copy.** Ctrl-C is the abort and the binding
  order above exists so that an app cannot become unquittable; Ctrl-Shift-C
  reaches a terminal as that same byte. Claiming either would be claiming a key
  the framework cannot hear or one it must not take, so you bind what suits your
  app — the demo uses Ctrl-Y, which keeps vi's yank mnemonic and is a chord a
  text field cannot swallow.
- **The block modifier defaults to `alt`**, which is what Windows Terminal and
  iTerm2 both use for a rectangular selection. In iTerm2 alt is _also_ the
  mouse-reporting override, so an alt-drag there never reaches the app and the
  user gets the terminal's own selection instead — which is the thing they were
  reaching for, so it is left alone. `block: 'ctrl'` is xterm's spelling, for an
  app that wants the block mode reachable everywhere.
- **Nothing is drawn at colour level 0, and the selection still copies.** The
  highlight is reverse video, and at level 0 every attribute is dropped — so a
  piped or `NO_COLOR` run shows no highlight while `copy()` returns the same
  text. The gesture is not the drawing.
- **A scroll under a selection clears it.** The selection is two cells, so a wheel notch,
  a key or a dragged thumb that moves the text under them would leave the highlight
  marking text nobody dragged over. A box that scrolls and overlaps the selection
  drops it, which is what many terminals do when their own screen scrolls; a box that
  does not overlap it leaves it alone. A terminal view and a text area draw their own
  window rather than scrolling a box, and say the same when it moves, as does a pager or
  a diff view scrolled sideways. A component of your own that moves its text without an
  offset says it with `element.moved()`, which marks a repaint and not a layout; one that
  moves its offset together with its text, such as a list that drops its first rows and
  scrolls up by as many, passes `scrollTo(x, y, { carried: true })` so that a selection
  over text that stayed put is kept. A layout that pushes a box down with nobody scrolling it
  -- a sibling above grows -- clears a selection over that box by itself, for a box that clips,
  scrolls or draws with `raw` and itself moved; text that shifts inside a box that stayed, and
  plain text a layout shifts, are not watched. A component that
  works out where its window is while it paints says `element.moved({ painting: true })`, which
  records the move and asks for no further frame. The pickers and prompts that slide a window of
  rows -- `select`, `autocomplete`, `palette` and the like -- do not say it: they
  rebuild their rows for every key, so the text under a highlight changes with each one
  anyway, and `ListView` is the component to keep on screen while somebody reads. A log
  that follows its tail therefore clears a selection over it on every append. `copyOnRelease` copies
  what the drag last showed, so a drag that an append cut short still copies the text
  that was highlighted before it, and further motion of that drag selects nothing: the
  next press begins a new one.

#### Asking the terminal what it is

The router owns stdin, so it is also what a question to the terminal goes
through: a reply arrives on stdin interleaved with whatever the user is typing,
and a private listener for it is the failure the router exists to replace. A
reply is taken out of the key stream before it reaches anything focused, and one
nobody is waiting for is dropped rather than typed into a field.

```js
import {
  createInput,
  detectCapabilities,
  queryCursor,
  queryKeyboard,
  queryMode,
} from '@ttylabs/sigil/input';

const input = createInput();

const caps = await detectCapabilities(input, { background: true, palette: true, colorLevel: 2 });
caps.responded; // whether anything answered at all
caps.name; // 'ghostty': XTVersion's name, lowercased
caps.colorScheme; // 'dark' or 'light', from the terminal's own background
caps.colorLevel; // 3 when the terminal's name raises the `colorLevel` passed in; absent without one

await queryMode(input, 1006); // 'set', 'reset', 'unrecognised', ... or undefined for silence
await queryCursor(input); // { row: 12, column: 1 }, one-based
await queryKeyboard(input); // the Kitty keyboard flags in effect, or undefined
```

`detectCapabilities(router, options?)` writes every question in **one** write
and ends the wait at the reply to the last one, a DA1, which every terminal
answers: the cost is one round trip however many are asked, and a terminal that
answers nothing resolves, after `QUERY_TIMEOUT`, with `responded: false` rather
than rejecting. The options say which to ask -- `version` (on by default),
`background`, `foreground`, `palette` (sixteen entries), `geometry` (the cell and
text-area pixel sizes) and `keyboard` -- plus `colorLevel`, the environment's own
guess, and `timeout`. `Capabilities` is what comes back: `name` and `version`
(XTVersion), `device` (DA1's parameters), `background` and `foreground` as
`{ r, g, b }` on 0-255, `palette` as sixteen of those with a hole wherever an entry went unanswered, `colorScheme`, `colorLevel`, `cell` and `pixels`, `keyboard` and `replies`, every reply in the order it arrived. A
field is absent when the terminal did not say, which is not the same as saying
no. A level a reply refines is only ever **raised**, never lowered and never from
zero: `NO_COLOR` and a pipe are choices the user made, and a probe does not
overrule them. [`runApp()`](#sigilapp)'s `detect` option does this once the app
is up.

`router.query({ write, timeout?, until?, cursor? })` is the primitive under all
of them: it writes the bytes, collects every `CapabilityReply` that arrives, and
resolves when `until` says so or the deadline passes. `cursor: true` is the one
a probe has to ask for, because a cursor position report, `CSI 1 ; 2 R`, is also
Shift-F3 and is only a reply while a request for one is outstanding. A write that
fails outright rejects, since a broken stream is not a quiet terminal.

The sequences themselves are exported for a probe of your own, and each is
written out beside what answers it:

| Name                                   | Asks for                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `DA1`, `DA2`                           | device attributes, which every terminal answers, so DA1 is written last as the sentinel; and the firmware version |
| `XTVERSION`                            | the terminal's name and version                                                                                   |
| `CURSOR_POSITION`                      | where the cursor is                                                                                               |
| `TEXT_AREA_PIXELS`, `CELL_PIXELS`      | the text area and one cell, in pixels                                                                             |
| `KEYBOARD_QUERY`                       | the Kitty keyboard protocol's flags                                                                               |
| `BACKGROUND_COLOR`, `FOREGROUND_COLOR` | OSC 11 and OSC 10                                                                                                 |
| `PALETTE_COLORS`, `PALETTE_SIZE` (16)  | the sixteen palette entries a theme sets, in one string                                                           |
| `requestMode(mode)`                    | whether a private mode is set (DECRQM)                                                                            |
| `requestPaletteColor(index)`           | one palette entry, 0-255, or a `TypeError`                                                                        |

`parseCapabilityResponse(sequence)` reads a whole sequence as a `CapabilityReply`
-- `kind` (`device`, `version`, `mode`, `cursor`, `size`, `keyboard`, `osc` or `string`),
`prefix`, `params`, `text` and the `sequence` itself -- or `undefined`.
`QueryOptions` is what `query()` takes, `DetectOptions` what `detectCapabilities()` takes, `CapabilityKind` the kinds a reply
is, and `ReportedColor` the `{ r, g, b }` a colour reply is read into.

`isCapabilityResponse(sequence)` is the narrower question the router asks of every
decoded sequence, whether it is unambiguously a reply and not a key: any framed
OSC or DCS, DECRPM, device attributes, a window-op reply and the Kitty keyboard
reply -- and **not** a cursor position report, a mouse report or a focus report.
`parseReportedColor(text)` reads the payload of an OSC 10 or 11 reply,
`rgb:RRRR/GGGG/BBBB`, scaling sixteen bits per channel to eight, and returns
`undefined` for an X11 colour name. `readCapabilities(replies, inferred?)` turns
a list of replies into a `Capabilities`, which is how to test against replies you
wrote rather than a terminal, and `refineColorLevel(name, inferred)` is the rule
that raises a level for a terminal that names itself, `undefined` when nothing
changes. `ModeState` is DECRPM's five answers: `set`, `reset`, `permanently-set`,
`permanently-reset` and `unrecognised`, the last being a mode the terminal has
never heard of, which is not the same as off.

### `sigil/app`

One call from a component to a running full-screen program: the terminal check,
the router, the framework sheet, the alternate screen, a quit key, and all of it
put back on the way out. It resolves an **exit code**.

```js
import { runApp, useApp } from '@ttylabs/sigil/app';
import { box, text } from '@ttylabs/sigil/element';

function App() {
  const app = useApp(); // read in the body; `app.input` is already the router
  app.input.bind((event) => {
    if (event.key.name === 'enter') {
      event.stop();
      app.exit(); // 0
    }
  });
  return box({ 'flex-grow': 1 }, text('Enter saves, Ctrl-C quits'));
}

process.exitCode = await runApp(App, { sheets: ['.title { font-weight: bold }'] }).exited;
```

| Option                         | Default       | What it does                                                                                                                                         |
| ------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fullscreen`                   | `true`        | The alternate screen; `false` draws inline and leaves the last frame in the log                                                                      |
| `sheets`                       | none          | App stylesheets, over `theme`, over the framework's own sheet                                                                                        |
| `theme`                        | none          | A theme: source text, or a sheet from `parseTheme()` (any other origin throws)                                                                       |
| `cascade`                      | themed        | The whole cascade, in place of the themed one; `app.setTheme()` throws with it                                                                       |
| `quit`                         | Ctrl-C        | Which key ends the app, with 130; checked before anything else sees the key. `false` binds nothing                                                   |
| `quitKey`                      | `'q'`         | The key that ends it with 0, as a `fallback()`: a focused field that takes `q` keeps it. `false` binds nothing                                       |
| `console`                      | `true`        | Captures `console.*` while it runs, into `app.logs`; `false` leaves the console alone                                                                |
| `mouse`                        | off           | `true`, or `{ motion: true }` for `:hover`                                                                                                           |
| `keyboard`                     | off           | Asks for keys the legacy encoding cannot tell apart, Shift-Enter above all, if the terminal says it can send them                                    |
| `paste`                        | on            | Whether a paste arrives whole, rather than as the keys it is made of                                                                                 |
| `detect`                       | `true`        | Asks the terminal for its colour depth once the app is up (`{ background: true }` adds the background); a `colorLevel` the app named is never raised |
| `onError`                      | one line      | Where a failure goes; by default one line on stderr, after the screen is back                                                                        |
| `terminal`, `stdin`, `backend` | the process's | Injected for a test or an unusual destination                                                                                                        |

The table is `AppOptions`, the second argument of `runApp()`, and it is the type to reach
for in a function that builds options for one -- a shell that runs a different app per
command, or a test helper that adds a `backend` -- as `const opts: AppOptions = { sheets }`.
It also takes the `Renderer`'s own `colorLevel`, `colorScheme`, `effects`, `frameMs`,
`gatherStats`, `now` and `reducedMotion`, under the names `render()` gives them.

`runApp()` returns an `App`: `exit(code = 0)` (an integer, or it throws), `exited`, `ready()`,
`whenReady`, `input`, `view` (the `Renderer`), `cascade`, `setTheme()`, `logs`, `terminal`,
`interactive` and `running`.

**`app.ready()` says the app has finished loading, and `whenReady` is what something
else waits on.** An app that draws a first frame and reads a command tree, a config
or a directory behind it knows when that is over and nothing outside it does. A
component calls `useApp().ready()` when it has, and a caller that needs to know --
a test, or a recorder that must not take its first slice of time before the answer has
landed -- awaits `app.whenReady` in place of a timer:

```js
const app = runApp(Shell);
if (await app.whenReady) {
  // the tree has loaded
}
```

It is opt-in, and nothing in the framework waits on it. An app that never calls
`ready()` leaves `whenReady` pending for as long as it runs, so a caller that waits on
an app that is not going to say should race it with its own deadline. A second call
does nothing. `whenReady` resolves `true` for the call, and `false` for an app that
went without making it -- `exit()`, a failure, a throw from the body, a refusal to
start -- so that nothing waits for ever on an app that is not coming. It never
rejects, as `exited` never does; how the app ended is `exited`'s to say.

**`app.setTheme(theme)` swaps the theme under the running app.** It takes source
text, a `Stylesheet` made by `parseTheme()`, or `undefined` for the framework's
defaults, and the screen follows on its own: the theme sheet the runner holds is
replaced in place, so what the old theme set and the new one does not is gone —
there is nothing to reset and no defaults to restate. A `Stylesheet` at any origin
but `theme` throws, here and for the `theme` option: the origin is what places a
sheet, and `parseStylesheet(css)` makes an app one. Source that does not parse
throws before anything moves, leaving the old theme on screen. `setTheme()` owns
the one sheet it set: if the app took it out of `app.cascade` itself, the next call
adds a new one and leaves yours alone. An app given its own `cascade` gets a
`setTheme()` that throws, because the runner cannot know which of those sheets is
the theme; swap it there with `app.cascade.replace(old, next)`.

```js
import { runApp, useApp } from '@ttylabs/sigil/app';
import { AMBER, VIOLET } from '@ttylabs/sigil/theme/presets';

const app = runApp(App, { theme: VIOLET });
app.setTheme(AMBER); // the next frame is amber
app.setTheme(undefined); // and back to the framework's own colours
```

**`exited` is the exit code, and setting the process's is yours.**

| How the app ended                              | `exited`                                       |
| ---------------------------------------------- | ---------------------------------------------- |
| `exit(code)`, or `exit()`                      | `code`, or `0`                                 |
| The quit key (Ctrl-C)                          | `130`, what a shell reports for Ctrl-C         |
| `quitKey` (`q`)                                | `0`, the app choosing to go                    |
| A failed frame, after `onError` has written it | `1`                                            |
| A throw from the component's body              | `1`, and the throw propagates from `runApp()`  |
| No terminal on both ends -- a refusal          | `1`                                            |
| stdin ended under it, or ended in an error     | `129`, a terminal hanging up; `1` for an error |
| `view.dispose()` from the app's own code       | `0`                                            |

Of two intentional codes the first wins, and a failure beats both: an `exit(0)`
followed by a frame that throws, or by stdin failing, settles `1`. A cleanup that
throws while the app is ending by `exit()` or `view.dispose()` is written and does
not change the code.

`runApp()` touches neither `process.exitCode` nor `process.exit()`, and does not
hand a value back up through the layers that called it: the exit code is global
state, and setting it is one line in the app rather than a side effect of a
library call. **The cost is that an author who ignores the code exits `0`** --
including after Ctrl-C or a failure. An app that wants a stateful object with an
`exitCode` property builds one on top. Inside a command, set it and return
nothing, so the code is not mistaken for the command's result -- which `main()`
hands back, and serializes when `--format` was asked for:

```js
command({
  run: async () => {
    process.exitCode = await runApp(Dashboard).exited;
  },
});
```

- **The router exists while the component is being built.** The component goes
  inside a host box the router was built over, so `useApp().input` is there in
  the body. `useApp()` throws outside an app, and for an app handed to `AppContext` with no `input`; a component that works with or
  without one reads `useContext(AppContext)` instead. `view` is the one thing that
  is not there yet, because the body is how the renderer gets its tree -- read it
  in `onMount()`. The host is a column the size of the screen, so give your root
  `flex-grow: 1` to fill it.
- **Every way out puts the terminal back.** `exit()`, the quit key, stdin ending,
  `view.dispose()` and a frame that throws all end the app the same way; a throw
  from the component's body propagates from `runApp()` with the terminal already
  restored, as it does from `render()`. A signal is the terminal's own business,
  as it always was.
- **The console is captured while the app runs.** A `console.log()` from your code
  or a library it calls would write into the alternate screen, where the next frame
  does not know those cells changed and the line stays as garbage until something
  repaints over it. So `runApp()` patches `console.debug`, `error`, `info`, `log`
  and `warn` into a ring of the last 1,000 lines, `app.logs` (also on `useApp()`),
  along with `dir` and `dirxml`, and nothing reaches the screen. `trace`, `table`,
  `group`, `time`, `count` and `assert` are captured through those, so a trace
  arrives as `error` lines, one per stack frame:

  - **Full screen** writes nothing while the app runs. **When the app fails** -- a
    throw from the component's body, a failed frame, the process ending under the
    app (an uncaught throw, an unhandled rejection, `process.exit(n)`), or an exit
    code other than `0` and `130` -- the ring is written to the main screen once it
    is back, in order, _before_ the error report: `log`, `info` and `debug` to
    stdout, `warn` and `error` to stderr, as `console` would have printed them, with
    no prefix. If the ring dropped lines, a note on stderr says how many first.
    **A clean exit (`0`) discards the ring, and so does `130`:** Ctrl-C is the
    habitual way out of a healthy app, and an app that hangs never reaches its quit
    binding. `129` (the terminal hung up) replays. A **signal** (`SIGTERM`,
    `SIGHUP`) ends the process without an `exit` event, so it loses the ring.
  - **What a custom `onError` logs through `console`** is never discarded and never
    drawn into the screen: it is written to the main screen after the replay, on
    any exit code.
  - **Inline** (`fullscreen: false`) writes each line above the live region as it
    arrives, to the same two streams, and holds nothing.
  - `console: false` leaves the console alone. So does a `captureConsole()` you
    installed before `runApp()`: the patch is global and only one can be live, so
    the runner does not take yours over and `app.logs` is `undefined`. The same goes
    for a second app that starts while the first holds the capture: its `logs` is
    `undefined`, and once the first exits its lines reach its screen.
  - Not the console, and still written straight to the screen: a bare
    `process.stdout.write()`, and a child process's stderr.

  To watch the lines live, hand the overlay the same ring:
  `enableDebugOverlay(app.view, { input: app.input, log: app.logs })`. The overlay
  never installs a capture of its own.

- **No terminal means a refusal.** Where stdin or the output is not a terminal,
  inline or full screen, `runApp()` builds and draws nothing, writes one line to
  stderr and settles `exited` with `1`. A frame of a full-screen app in a pipe is
  not useful output; a refusal a script can detect is. `myapp | cat` exits `1`.
- **Testing** is the same call over `createTestTerminal()`, whose streams claim to
  be a terminal:

  ```js
  const term = createTestTerminal({ columns: 40, rows: 10 });
  const app = runApp(App, { detect: false, terminal: term.terminal });
  app.view.frame();
  expect(term.viewport[0]).toContain('Enter saves');
  await term.press(KEYS.enter);
  expect(await app.exited).toBe(0);
  ```

The debug overlay is one line on top, rather than an option, so that an app that
never opens it does not load it:
`enableDebugOverlay(app.view, { input: app.input, log: app.logs })`.

### `sigil/renderer`

Components, effects and the frame loop -- what [`runApp()`](#sigilapp) is built on,
and what to reach for when the thing being drawn is a spinner or one live line and
not a screen. A component is a function that builds elements. Its body runs
**once**: there is no re-render, no virtual tree and no diff. The reactive parts of
what it built are effects that write to nodes in place, so a signal change runs the
one effect that reads it and touches the one node it wrote.

```js
import { box, text } from '@ttylabs/sigil/element';
import { For, Show, createEffect, onCleanup, render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';

const steps = new State(['build', 'test']);

function Pipeline() {
  const seconds = new State(0);
  const timer = setInterval(() => seconds.set(seconds.get() + 1), 1000);
  onCleanup(() => clearInterval(timer)); // runs when the component is unmounted

  const heading = text('');
  // runs now, and again when `steps` or `seconds` changes, and writes this one node
  createEffect(() => heading.setText(`${steps.get().length} steps, ${seconds.get()}s`));

  return box(
    { flexDirection: 'column' },
    heading,
    Show({ when: () => steps.get().length > 0, children: () => text('Running:') }),
    For({
      each: () => steps.get(),
      props: { flexDirection: 'column' },
      children: (step) => text(`- ${step}`),
    })
  );
}

const view = render(Pipeline);
steps.set([...steps.get(), 'ship']); // marks the effect stale, which asks for a frame
await new Promise((resolve) => setTimeout(resolve, 100));
view.dispose(); // disposes the owner: the effect, and the interval with it
```

`render(component, opts)` mounts a component and returns a `Renderer`: `frame()`,
`invalidate()`, `dispose()`, the `backend` it draws on, and the
selection. It draws **inline** unless given a `backend`, on a canvas that follows
its content, so a build log is not taken over; pass `createFullscreenCanvas()` from
[`sigil/canvas`](#sigilcanvas) for a dashboard, or let `runApp()` do that along with
the input router and the quit key. **Nothing dirty means no frame, and no frame
means no timer**: a CLI that prints one line never starts a loop, and frames
coalesce to `frameMs`, thirty a second by default.

Everything a component creates belongs to an **owner**, which is what lets an
unmount take the effects with it. `createEffect()`, `createResource()` and `onCleanup()` register with
the owner (`effect()` and `resource()` from [`sigil/signals`](#sigilsignals) have no owner, and
live until their disposer is called), `onMount()` runs after the first frame, and `createRoot()` starts an
owner of your own. Disposing one disposes its children first and then runs its
cleanups in reverse, the order things were built in, undone. A `Cleanup` is that
function. An `onCleanup()` inside an effect runs before the effect runs again;
anywhere else it runs on unmount. A callback that outlives its component -- a
promise settling, a key handler -- borrows the owner back with `getOwner()` and
`runWithOwner()`.

`Show` mounts a branch while a value is present and disposes it when it is not, and
`For` keeps a row per item, so a list that grows builds only the new row. Both are
handed an accessor and not a value, so what a branch shows follows the signal that
changed. `Loading` is `Show` over a resource: `<Loading resource={files} fallback={...}>`
draws the fallback until the first load lands and its children after, keeps them
while a later load is in flight (`reload` draws the fallback again instead), and
takes an `error` branch for a load that failed -- without one the children are
drawn and read `error()` themselves. `createContext()`, `provideContext()` and `useContext()` pass a value down
the owner tree without threading it through props, and `createResource()` is
`resource()` from [`sigil/signals`](#sigilsignals) that belongs to a component: its
load starts in the app's scope, and unmounting aborts the one in flight.
`enableSelection()` wires a drag over the painted frame to the input router and the
clipboard.

Four more exports are for a component of your own. `useFeature(name)` is a
[feature](#features) as a read-only `Computed<boolean>` that follows `setFeature()`
and a watched config, and stops following when the component unmounts; a name nothing
declares is always `false`. `trackedRaw(options, props)` takes what `raw()` takes, but
what its paint and its measure read through `get()` is what it is repainted and laid
out again for, so no effect has to sit beside it. `createBranch()` makes a child owner
and its disposer, which is what `Show` and `For` mount a branch into. `MAX_TIMER_DELAY`
(2^31 - 1 ms) is the longest a `setTimeout()` can wait; a longer delay fires at once, so
a timer that may be longer waits in pieces. `fitsTimer(delay)` is whether a delay is a
finite number within that limit. `COMPONENT_NAMES` is the framework's own
component names, for a bundler's `mangle.reserved`, so an owner path in an error still
reads `<For>`; `sigil build` passes it for you.

#### The types

- `Component<P>` is `(props: P) => Element`: a function of props that builds one element, once.
- `RenderOptions` is what `render()` takes. `backend` is where frames go, an inline canvas that
  follows its content when it is left out, with `height` rows and a `width` in
  columns, or `'auto'` to follow the content, sizing that canvas. `cascade`, `colorLevel`, `colorScheme` and `reducedMotion` say what to
  resolve styles for, and `pinColorLevel` says the level is yours to decide, so a terminal's
  reply may not raise it. `frameMs` paces the loop, `now` is the clock it reads, `effects` is the
  effect scope (one of its own by default), and `gatherStats` turns on the `FrameStats` a frame
  hands `onFrame()`, and `terminal` is the one to draw through, the process's by default. `onError`
  hears an error thrown from a component, an effect or a frame, and `onReady` is called with the
  `Renderer` once it exists.
- `FrameHandler` is `(stats: FrameStats | undefined) => void`, what `renderer.onFrame()` takes. It
  is called at the top of every frame, before the effects run, with the stats of the frame
  before it, or `undefined` when there are none.
- `ShowProps<T>`, `ForProps<T>` and `LoadingProps<V>` are what `Show`, `For` and `Loading` take.
  `Show` takes `when`, `children(value)` and an optional `fallback`; `For` takes `each`,
  `children(item, index)` and an optional `fallback`; `Loading` takes `resource`, `children`,
  `fallback` and the optional `error` and `reload`. Each takes `props` for the host box it
  builds.
- `Context<T>` is what `createContext()` returns and `provideContext()` and `useContext()` take:
  an opaque key with the `defaultValue` a lookup falls back to when nothing above provided one.
- `EffectFactory` is `(fn, options?) => Cleanup`, how an owner tree makes its effects. It is the
  second argument of `createRoot()`: pass the `effect` of your own `Effects` to run a root's
  effects through that scope.
- `SelectionOptions` is what `enableSelection()` takes: `block`, the `BlockModifier` that makes a
  drag rectangular, `'alt'` unless you say `'ctrl'` or `'none'`; `keys`, whether to bind keys; `clipboard`, the options a copy is made with; and `copyOnRelease`. `SelectionHandle` is
  what it returns: `current`, `begin()`, `extend()`, `clear()`, `stop()`, `text()` and `copy()`.

### `sigil/style`

CSS over a grid of cells: a stylesheet, the cascade that resolves it against an element, what a
change restyles, how a colour degrades to what the terminal can show, gradients, light and dark,
and `--quiet`.

```js
import { declare } from '@ttylabs/sigil/style';

const style = declare({ padding: '1 2', color: 'red', 'flex-grow': '1' });
style.paddingLeft; // 2
style.flexGrow; // 1
style.color; // 1, the palette's red
```

`declare(declarations, parent?)` is a complete style -- every property at its initial value, with
those declarations applied over the top -- and it is what a single block of declarations means on its
own. It is not the cascade: there is no origin, no specificity and no source order, and the parent
it inherits from is the one you pass. A bad value is a `StyleError`, and a cascade keyword
(`inherit`, `initial` or `unset`) is taken, which is something only a call with a parent can answer.

This is the layer above [`sigil/canvas`](#sigilcanvas) and under [`sigil/layout`](#sigillayout)
and [`sigil/element`](#sigilelement): see [The layers](#the-layers-under-the-renderer). Nothing in it needs an
element, a renderer or a terminal -- a selector is matched against a plain object -- so
everything it exports can be called on its own, and the sections after the gradients say what
each name is for.

**The stylesheet engine is not exported.** What a stylesheet is read with -- the selector and
declaration parsers, the value readers, the property tables, the origin and layer tables, and the
easing and interpolation helpers -- is the runtime's own, and nothing in a component, an example, a
demo or another package imported any of it, so an app has `parseStylesheet()` and writes CSS (SIG-1272).
What only the toolchain reads of it is the toolchain's own, and an app gets no promise about that. The types stay, because a `Stylesheet`, a `Style` and a `Rule` are made of them.

#### What is in, and what a terminal cannot have

Watering CSS down means dropping what a grid of character cells cannot express,
not dropping the model. Out permanently: `font-family` and `font-size` (the cell
size is the user's, set in their terminal, and not ours to ask about),
`border-radius`, `box-shadow`, transforms, and any fractional length.

The nearest analogues survive under their own names. Weight is `bold`, and its
opposite is `dim` — a terminal attribute rather than a point on an axis, which is
why `font-weight: 600` is an error and `font-weight: bold` is not.

In: the flex properties, the box model, `position`/`top`/`right`/`bottom`/`left`/
`z-index`/`overflow`, and the text properties. Plus one that is terminal-shaped
rather than CSS-shaped — `border-style` names a box-drawing set (`single`,
`double`, `round`, `bold`, `ascii`) rather than a rendering mode, because which
characters to draw with is the only question a terminal border has.

`position` takes `static`, `relative`, `absolute` and `fixed`; `sticky` is an error rather than
a keyword that parses and lays out in flow anyway. A `relative` box is offset by
its insets from where the flow put it, without moving anything else. An `absolute` box is
taken out of the flow and takes no space, and is placed by its insets inside the padding box of
the nearest positioned ancestor; a `fixed` box is placed against the root, which is the screen.
An inset on a `static` box does nothing, which is CSS and is why `position` starts at `static`.

#### One unit, and it is a cell

```css
.a {
  width: 3; /* three cells -- a bare number needs no unit */
}
.b {
  width: 4ch; /* the same, for people used to writing it */
}
.c {
  width: 50%; /* a share of the parent */
}
.d {
  width: auto;
}
.e {
  width: 1.5; /* an error: a terminal cannot draw half a cell */
}
```

A fractional length is refused rather than rounded. Rounding silently is how a
layout ends up a column out with nobody able to say which declaration did it.
`none` is no limit, which is what `max-width` and `max-height` start as, and it
is a different answer from `auto`: a width of `auto` sizes to the content, and a
maximum of `none` is unbounded.

#### Colours

```css
.a {
  color: red; /* palette index 1 */
}
.b {
  color: #ff8800; /* 24-bit */
}
.c {
  color: rgb(255, 136, 0);
}
.d {
  color: ansi(208);
}
.e {
  color: default; /* the terminal's own */
}
```

A named colour stays a **palette index** rather than becoming an RGB value: the
basic sixteen are whatever the user's terminal theme says they are, and resolving
`red` to a specific RGB overrides a choice they already made.

#### Inheritance

The CSS rule, because it is the one people already know: text properties inherit,
box and layout properties do not.

```js
const parent = declare({ color: 'red', padding: '4' });
const child = declare({}, parent);

child.color; // 1, red -- inherited
child.paddingTop; // 0 -- a box is not
```

Setting `color` on a container and having the text inside pick it up is the
single most common thing anyone wants, and it is most of why a cascade beats
styling through props.

#### Shorthands

`padding`, `margin`, `inset`, `gap`, `border`, `flex`, and `flex-flow`, filled
the way CSS fills them — one value for every edge, two for vertical then
horizontal, three leaving the left to match the right.

```js
declare({ padding: '1 2' }).paddingLeft; // 2
declare({ flex: '1' }).flexGrow; // 1, shrink 1, basis 0 -- as in CSS
declare({ flex: '0 0 10' }).flexBasis; // 10 cells: a third number is a basis in cells, which CSS refuses
declare({ border: 'red' }).borderStyle; // 'single'
```

That last one is a deliberate divergence too: in CSS a `border-color` with no
style draws nothing, which surprises everyone. Here a border given only a colour
is still a border.

A bad value inside a shorthand is reported against the longhand that could not
take it — `padding: 1 nonsense` fails at `padding-right`, which is more use than
saying the shorthand failed.

`transition` and `animation` are shorthands too, and they are the one place a
time needs its unit — see below.

#### Transitions and animations

A terminal is a frame loop, so CSS animation works here. A `transition` animates
a style change caused by anything at all — a class, a theme, a resize, a
`:focus` that just matched — and `@keyframes` plus `animation` runs a named
sequence.

```css
.bar {
  width: 4;
  transition: width 300ms ease-out;
}
.bar.wide {
  width: 30;
}

@keyframes march {
  from {
    left: 0;
  }
  to {
    left: 20;
  }
}
.runner {
  position: relative;
  animation: march 1600ms ease-in-out infinite alternate;
}
```

Nothing in the component changes: adding `wide` is an ordinary class write and
the frame loop does the rest.

**Geometry interpolates in whole cells.** A bar going from 4 to 30 columns has
twenty-seven visible states however long it takes, so the timing function decides
which frames land on which integer — and the frame loop does not wake for a frame
that would paint what is already on screen.

**Colours interpolate in Oklab**, which keeps the perceived lightness two
endpoints average to rather than dipping dark in the middle. Only two 24-bit
colours interpolate: a palette colour is whatever the user's terminal theme says
it is, so there is no honest path between two of them and the value snaps at the
midpoint — which is what CSS does with anything it cannot interpolate. So do
`bold`, `border-style` and `display`.

**A time carries its unit in a shorthand** and may leave it off in a longhand,
because a bare number in `animation` is CSS's iteration count:

```js
declare({ transition: 'width 300ms linear' });
declare({ 'transition-duration': '300' }); // milliseconds, like every time here
declare({ animation: 'march 1s linear 0s infinite alternate' });
```

The timing functions are `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`,
`step-start`, `step-end`, `steps(n, position)` and `cubic-bezier(a, b, c, d)` —
whose y coordinates must stay in `[0, 1]`, because an overshoot resolves to a
value no declaration could have written.

One transition and one animation per element: `transition-property` takes a list,
so several properties at one duration is `transition-property: width, height`,
and a comma-separated list of whole transitions is refused rather than read as
its first entry.

#### Nothing moves where there is nothing to move on

`@media (prefers-reduced-motion: reduce)` is an ordinary media query, and the
answer comes from `RenderOptions.reducedMotion`, then `SIGIL_REDUCED_MOTION`,
then whether there is a terminal at all. A pipe, a file and a CI log have no
frames, so every animation there collapses to the state it would have ended on
rather than writing a line per tick.

```sh
SIGIL_REDUCED_MOTION=1 mycli    # or just: mycli | cat
```

`Renderer.animating` says whether anything is in flight. There is no `onfinish`
yet.

#### `--quiet`: nothing is drawn at all

That axis has a third state. Reduced motion means an animation that has
**already finished** — the spinner draws its final frame, the bar prints its
percentage, the typewriter prints the whole string — which is what a CI log
wants. `--quiet` means **nothing at all**, so the three are ordered by how much
reaches the screen: `live`, `reduce`, `quiet`.

Every app gets `-q, --quiet` on its root for free, the way it gets `--help` and
`--version`, and nothing is added over a declaration: an app whose `-q` means
something else keeps it and gets the long form alone, and one that declares
`--quiet` itself owns what quiet means. `schema.quiet: false` turns it off.

```sh
mycli build --quiet > out.json     # the data, and no progress beside it
```

**A result is not a progress report**, and that is the line the flag is drawn
along. What a command _says_ survives: diagnostics, an error, `--help`, a
`table()`, and a prompt — a dialogue is not progress, and silencing one would
hang the program waiting for an answer to a question nobody was shown. What it
says _while working_ does not: a spinner, a bar, a typewriter, a decrypt, and the
notes and summaries the toolchain writes.

Nothing is wired by hand. The flag reaches one fold, `resolveOutput()`, and every
built-in reads its answer — so a spinner an app never told anything about goes
quiet too. There is deliberately **no environment variable**: the other two are
the user's override of a _detection_, and quiet is a request, which argv already
has a spelling for.

```js
import { setQuiet, resolveOutput } from '@ttylabs/sigil/style';

setQuiet(true); // the programmatic door, which is what `main()` uses
resolveOutput({ live: process.stdout.isTTY === true }); // 'quiet'
```

A component that is the answer rather than the progress says so where it mounts,
with `quiet: false` on its `MountOptions` — which is what `textPrompt()` and the other
prompts do.

It is `mountLive()`'s rule and never `render()`'s, which is the line on the
drawing side: a full-screen app **is** the program, so quiet does not blank one.
So a `ScrollBox` reads nothing — it is a view of content, on `table()`'s side —
and `table()`, `largeText()` and `qrcode()` are results by their own shape, since
each hands a string back and the caller does the writing. An app that wants a
quiet view of its own gives `render()` a `createSinkCanvas()` backend, which is
the spelling that exists.

`sigil` itself is the acceptance test: `sigil check --quiet` prints its
diagnostics and nothing else, and `sigil build --quiet` prints neither its
summary nor the two tables of what it produced. `sigil new --quiet` deliberately
does nothing beyond reaching its prompts — the install it runs writes through
`stdio: 'inherit'`, so suppressing our one progress line while the package
manager went on writing its own would be worse than leaving both.

#### Gradients: a colour ramp across a string, and around a box

`gradient()` returns its text coloured along a list of stops, and `gradientBox()`
draws a border whose cells are coloured the same way. They are helpers that hand
a string back, not a `color: linear-gradient(...)` — a property would be a new
value type the cascade, the animator and the canvas would each have to learn, for
an effect whose use is a banner.

```js
import { gradient, gradientBox, gradientColors } from '@ttylabs/sigil/style';

const stops = ['#ff5f6d', '#ffc371', '#47e1c8'];

console.log(gradient('Sigil builds command line apps', stops));
console.log(gradientBox('Deployed in 4.2 seconds', stops, { border: 'round' }));

gradient('abc', stops, { level: 2 }); // pinned to a depth, for a test or another stream
gradientColors(stops, 12); // twelve colours, for something painting its own cells
```

Stops are hex or `rgb()` colours (or a value built with `rgb()`), evenly spaced,
and mixed in Oklab — the mix a transition uses, so a red-to-blue ramp does not
dip through grey. A stop has to be a 24-bit colour: a palette colour such as
`red` is whatever the user's theme says, has no channels to blend, and is refused
at every level rather than only on the terminals where it would show.

A string is ramped per grapheme cluster and by display column, so an emoji or a
wide character is never split and takes two columns of the ramp. Several lines
share one ramp across the widest of them, so a column is one colour. Escape
sequences already in the text are kept and take no column; the ramp owns the
foreground of what it covers.

The depth is the one the cascade degrades to, and it is an option rather than a
global: `level` defaults to `ansi.level`, the level detected for stdout.

| level | what comes back                                                        |
| ----- | ---------------------------------------------------------------------- |
| 3     | a colour per cell                                                      |
| 2     | the same ramp, each cell quantized to the xterm cube like any colour   |
| 1     | **one** colour: the first stop's nearest of the sixteen, never banding |
| 0     | the text, unchanged — which is a pipe, and `NO_COLOR`                  |

`gradientBox()` takes `border` (`round` by default; `single`, `double`, `bold`,
`ascii`) and `padding`. The ramp runs across the columns of the whole box, so the
top and bottom edges blend from the first stop to the last, the left edge is the
first stop and the right edge the last, and the text inside is untouched. It does
not wrap, so wrap to the width wanted first.

Neither reads `--quiet`: each returns a string and the caller does the writing,
which puts them on `table()`'s side of the line.

#### Stylesheets, selectors and the cascade

`parseStylesheet(source, { origin, layer })` reads a stylesheet and `new Cascade(sheets, media)`
holds them. A sheet's **origin** (`app` by default) is where it came from, and the origins are in
cascade order, with the later beating the earlier: `framework`, `theme` and `app`. Its **layer**
is where a rule that is not inside an `@layer` block sits, and the layers are in the same order:
`base`, `components` and `utilities`. Three layers, fixed: an author cannot declare a fourth. A rule
inside `@media` applies when its lists all hold for a `MediaContext` (`width`, `height`,
`colorLevel`, `colorScheme` and `reducedMotion`, which `DEFAULT_MEDIA` fills in as an 80 by 24
truecolour dark terminal with no preference), and a media query is comma-separated alternatives of
`(feature: value)` tests joined by `and`, with no media types, `not` or `only`.

A selector is a compound of a type, `.class`, `#id`, `:first-child`, `:last-child`,
`:nth-child()`, `:not()` and the state pseudo-classes an element can carry (`:checked`,
`:disabled`, `:focus`, `:focus-within` and `:hover`), joined by the child, descendant and
sibling combinators. The cascade resolves anything with a `type`, and optionally
`classes`, `id`, `states`, `parent` and `children`, which a literal does as well as an element:

```js
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';

const cascade = new Cascade([parseStylesheet('.warn { color: yellow } text { padding: 0 1 }')]);

const style = cascade.resolve({ type: 'text', classes: ['warn'] });
style.color; // 3, the palette's yellow
style.paddingLeft; // 1
```

`applyProps(result, props, parent?)` is what an element's own props do to what the sheets
resolved to, without matching a selector again: props override the sheet for each property, so
writing one cannot change what any other element matches. It is the fast path under a prop
write, and it does not modify the `CascadeResult` it is given, so one kept result answers for any number
of writes.

#### Restyling a tree: `Restyler`

`new Restyler(cascade, { incremental })` holds each element's resolved style and works out what
a change implies. `update(root)` settles everything marked since the last call, in one walk in
document order, and says what it found:

```js
import { Cascade, parseStylesheet, Restyler } from '@ttylabs/sigil/style';

// anything with a type will do; an element tree satisfies this
const root = { type: 'box', classes: [], children: [] };
const item = { type: 'text', classes: [], parent: root };
root.children.push(item);

const restyler = new Restyler(new Cascade([parseStylesheet('text.on { color: green }')]));

restyler.update(root); // the first call resolves everything
restyler.styleOf(item).color; // -1: the terminal's own, nothing matched yet

item.classes = ['on'];
restyler.touchClasses(item);
const next = restyler.update(root);
restyler.styleOf(item).color; // 2: green
next.paint.has(item); // true: its cells may differ
next.layout.size; // 0: no box moved
next.restyled; // 1: how many were resolved again
```

An `Update` is `layout` and `paint`, each a set of elements; `restyled`, a count; and `settled`,
every element whose `styleOf()` or `levelOf()` may now answer differently, which is wider than
`paint`, since an element can re-resolve to an equal style at a different colour depth.
Which of those a change is, is decided by comparing the properties two styles disagree about by
value, since two resolutions of `width: 4` are two equal objects.
`Dirty` names the three kinds of work, `style`, `layout` and `paint`, each implying the ones
after it: a change to a style can move a box, and a moved box changes what is on screen.

By default an update walks every element, so one that was added and never reported is still
resolved the first time -- which is what a caller that appends to the tree and updates again
relies on. A change to an element that has already been resolved is seen only when it is
reported with one of the calls below. Pass `incremental: true` and promise to report **every**
change, and an update visits only what the reports lead to:

| Call                      | When                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `touchProps(node)`        | A prop was written. Skips the cascade: no selector can match differently               |
| `touchClasses(node)`      | A class or an id changed. Restyles the subtree, and the siblings if a sheet reads them |
| `touchState(node, state)` | A state changed. Reaches as far as a selector reading that state does, and no further  |
| `touchChildren(parent)`   | A child was added or removed or moved. Its siblings' `:nth-child()` may have changed   |
| `touchSheets()`           | The stylesheets changed. Everything is stale                                           |
| `touchMedia()`            | What a media query is asked changed, as a resize does. Everything is stale             |
| `forget(node)`            | An element left the tree. Drops what the restyler kept for it and its descendants      |

`forget()` is not optional in a long-running program: the restyler keys what it keeps by element,
so a panel that is shown and hidden is a leak without it. `StyleTarget` is what `update()`
reads, a `StyleNode` that also carries `props`. The renderer is the one caller that can make the
promise, since it drains the tree's marks before every update.

#### The error a stylesheet throws

A value, a property or a stylesheet that cannot be read throws a **`StyleError`**, and an app
that takes a stylesheet from somewhere else catches it:

```js
import { parseStylesheet, StyleError } from '@ttylabs/sigil/style';

try {
  parseStylesheet(source);
} catch (error) {
  if (!(error instanceof StyleError)) throw error;
  console.error(error.sentence); // Invalid stylesheet (line 1): Invalid colour "nonsense"
}
```

`error.message` starts with a code in square brackets and ends with a link to
[docs/errors.md](docs/errors.md), where `SIGIL_STYLE_VALUE`, `SIGIL_STYLE_UNKNOWN_PROPERTY`,
`SIGIL_STYLESHEET_SYNTAX` and `SIGIL_SELECTOR_SYNTAX` say what each means and how to fix it.
`error.sentence` is what it said without either, which is what to print where the code and the
link are noise. The code is on the error as `error.code` at run time, and the class does not
declare it: read it as `(error as { code?: string }).code`. A stylesheet that says which line
a fault was on builds a new error around the value parser's, with the same code and a sentence
that holds the line. A `StyleError` you throw yourself has no code, and its `sentence` is its
message. It is a developer's error rather than a user's: nothing a person running the program
types reaches one, so it is not a `CLIError` and `main()` treats it as a crash.

#### Colour depth

A declared colour degrades to what the terminal can show, and the renderer does it: truecolour goes
to the xterm cube and grey ramp at level 2, to the nearest of the sixteen in Oklab at level 1, and to
no colour at level 0. A colour _declared_ as one of the sixteen passes through at levels 1 and 2,
since it is the user's theme's to decide. Nothing but the colours changes: a meaning carried by
colour alone is lost at level 0, which is a reason to write `error` beside a red.

`quantizeColor(color, level)` is that ladder worked out each time and remembered nowhere, for colours
you computed: a picture is a few thousand colours nobody declared, and a memo of them would never be
let go. `colorRgb(color)` is the channels a colour stands for, whichever kind it is, and
`paletteRgb(index)` is the channels of a palette index: the cube and the grey ramp are fixed by the
xterm spec, and the basic sixteen are read off the xterm defaults, which a user's theme may not
match. A transition between two colours mixes 24-bit ones in Oklab and snaps at the midpoint for
anything with no channels of its own (a palette colour is whatever the theme says, and the
terminal's default has no RGB at all).

#### Light and dark, motion, and quiet

Three questions a stylesheet's `@media` asks, each answered from the most specific source that
has an answer. The two about light and dark are exported so that a program that is not a sigil
renderer, or a tool that describes what one would do, reads the same answers; motion is
`SIGIL_REDUCED_MOTION`, under [Nothing moves where there is nothing to move on](#nothing-moves-where-there-is-nothing-to-move-on),
and quiet is `setQuiet()` and `resolveOutput()`, under [`--quiet`](#--quiet-nothing-is-drawn-at-all).

| Call                         | What it answers                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `forcedScheme(env)`          | `light` or `dark` from `SIGIL_COLOR_SCHEME`, the one answer nothing overrules; `undefined` for anything else |
| `schemeFromTerminalEnv(env)` | The scheme `COLORFGBG` implies, which is a hint: often stale, and wrong under tmux                           |
| `schemeFromEnv(env)`         | Both in that order: what `SIGIL_COLOR_SCHEME` said, else what `COLORFGBG` implies, else `undefined`          |

All three take the environment to read, which is `process.env` by default, so a test never reads the
machine's.

#### The utility sheet

`utilitySheet()` is the utility classes (`p-2`, `flex-col`, and the rest), parsed once, and
`UTILITY_CSS` is the source it parses. Opt in by putting it in the sheets: `render(App, { sheets: [utilitySheet()] })`.
It is ordinary CSS in the `utilities` layer, which is the last of the three, so a `p-2` beats an app's own
`.panel { padding: 4 }` without a contest over specificity. It is not on by default because
it is hundreds of rules most apps will never name, and a call to `utilitySheet()` in your own
source is what lets `sigil build` keep only the rules your source could name.

#### The types

**The property values.** `Style` is the resolved style: one field for every property. Each keyword property has a type of its own, and a field that holds
a number or a `Length` has none beyond those.

| Type                 | Property             | Values                                                                                          |
| -------------------- | -------------------- | ----------------------------------------------------------------------------------------------- |
| `Display`            | `display`            | `'flex'`, `'none'`                                                                              |
| `FlexDirection`      | `flexDirection`      | `'row'`, `'row-reverse'`, `'column'`, `'column-reverse'`                                        |
| `FlexWrap`           | `flexWrap`           | `'nowrap'`, `'wrap'`, `'wrap-reverse'`                                                          |
| `JustifyContent`     | `justifyContent`     | `'flex-start'`, `'flex-end'`, `'center'`, `'space-between'`, `'space-around'`, `'space-evenly'` |
| `AlignItems`         | `alignItems`         | `'flex-start'`, `'flex-end'`, `'center'`, `'stretch'`                                           |
| `AlignSelf`          | `alignSelf`          | an `AlignItems` value, or `'auto'` to take the container's                                      |
| `AlignContent`       | `alignContent`       | `'flex-start'`, `'flex-end'`, `'center'`, `'stretch'`, `'space-between'`, `'space-around'`      |
| `BoxSizing`          | `boxSizing`          | `'border-box'` (the default here), `'content-box'`                                              |
| `BorderStyle`        | `borderStyle`        | `'none'`, `'single'`, `'double'`, `'round'`, `'bold'`, `'ascii'`                                |
| `Position`           | `position`           | `'static'`, `'relative'`, `'absolute'`, `'fixed'`                                               |
| `Overflow`           | `overflow`           | `'visible'`, `'hidden'`, `'scroll'`, `'auto'`                                                   |
| `Visibility`         | `visibility`         | `'visible'`, `'hidden'`                                                                         |
| `TextAlign`          | `textAlign`          | `'left'`, `'center'`, `'right'`                                                                 |
| `TextTransform`      | `textTransform`      | `'none'`, `'uppercase'`, `'lowercase'`, `'capitalize'`                                          |
| `TextOverflow`       | `textOverflow`       | `'clip'`, `'ellipsis'`, `'ellipsis-start'`, `'ellipsis-middle'`                                 |
| `WhiteSpace`         | `whiteSpace`         | `'normal'`, `'pre'`, `'nowrap'`                                                                 |
| `AnimationDirection` | `animationDirection` | `'normal'`, `'reverse'`, `'alternate'`, `'alternate-reverse'`                                   |
| `AnimationFillMode`  | `animationFillMode`  | `'none'`, `'forwards'`, `'backwards'`, `'both'`                                                 |
| `TransitionProperty` | `transitionProperty` | a list of `PropertyName`, or `'all'`                                                            |

`PropertyName` is `keyof Style`, a longhand as the interface spells it (`paddingLeft`).
`ShorthandName` is the nine shorthands -- `padding`, `margin`, `inset`, `gap`, `border`, `flex`,
`flex-flow`, `transition` and `animation` -- and `AliasName` is the three spellings that stand for a
longhand's own -- `font-style`, `font-weight` and `text-decoration`. Both are written out as
unions rather than read off their tables, so that a misspelled JSX prop is a type error.
`Interpolation` is the six ways a property moves between two values:
`'color'`, `'length'`, `'integer'`, `'number'`, `'discrete'` and `'none'`, which is not
animatable and is a different answer from `discrete`, which flips at the midpoint.

**Lengths and declarations.** `Length` is a length as the cascade holds it: `{ type: 'cells', value }`,
`{ type: 'percent', value }`, `{ type: 'auto' }` or `{ type: 'none' }`, which is what a width of `3`,
`50%`, `auto` and `none` are read as. `Declarations` is `Record<string, string>`, one property or
shorthand to its value as written, which `declare()` takes. `PropValues` is the same for props -- `Record<string, boolean | number | string | undefined>`, read
as source text, so `width={10}` and `width="10"` are one declaration -- and an `undefined` is a
prop nobody set, which is skipped.

**Easing.** `Easing` is a timing function as the stylesheet reader holds it, with
the `source` it was written as: `{ kind: 'linear' }`, `{ kind: 'cubic', points }` for the four
numbers of a `cubic-bezier()`, or `{ kind: 'steps', count, position }`, where `StepPosition` is
`'jump-start'`, `'jump-end'`, `'jump-none'` or `'jump-both'`.

**Stylesheets.** `Stylesheet` is what `parseStylesheet()` returns: its `rules`, its `keyframes`
by name, and its `origin`. `StylesheetOptions` is the second argument, `{ origin?, layer? }`.
`Origin` is `'framework'`, `'theme'` or `'app'`, in cascade order, and `Layer` is
`'base'`, `'components'` or `'utilities'`, in the same order. A `Rule` is `{ selectors,
declarations, layer, media, order }`, and each `RuleDeclaration` is one longhand with whether it
was `!important`. `Keyframes` is a named animation's `Keyframe[]`, each `{ offset, declarations }`,
in offset order.

**Media queries.** `MediaQueryList` is what a rule's `@media` is read into: the comma-separated
alternatives, any of which may hold. Each `MediaQuery` is the tests joined by `and`, all of which
must, and each `MediaCondition` is `{ feature, kind, value }` with a `keyword` where the feature
takes one. `kind` is `'boolean'` for a bare `(color-level)`, `'exact'`, `'min'` or `'max'`, and
`MediaFeature` is `'width'`, `'height'`, `'color-level'`, `'prefers-color-scheme'` or
`'prefers-reduced-motion'`. `ColorScheme` is `'light'` or `'dark'` and `ReducedMotion` is
`'no-preference'` or `'reduce'`, the two vocabularies those last two features take.

**Selectors.** `Selector` is one parsed selector of a rule: its `source`, its `specificity`, the
`steps` it is matched in, and the `key` it is filed under. A `Step` is a `Compound` -- the
`simples` that must all match one element -- and the `Combinator` that relates it to the compound
on its left: `'child'`, `'descendant'`, `'next-sibling'` or `'later-sibling'`. A `Simple` is
one of `universal`, `type`, `id`, `class`, `state`, `first-child`, `last-child`, `nth-child` and
`not`, discriminated by its `kind`, and a `state` names a `StyleState`: `checked`, `disabled`,
`focus`, `focus-within` or `hover`. `Specificity` is the triple `[ids, classes, types]` the cascade orders by.

**The cascade.** `ResolveOptions` is what `cascade.resolve()` takes after the node: the `parent`'s
resolved `Style` to inherit from, and the element's own `props`. `Matched` is a rule that matched
a node, with the `specificity` of the selector that did, its `origin` and its source `order`: what
the cascade sorts.

**Output.** `OutputLevel` is what `resolveOutput()` answers: `'live'`, `'reduce'` or `'quiet'`.

**Gradients.** `GradientOptions` is `{ level? }`, the color level to render for, and
`GradientBoxOptions` adds `border` and `padding`. `GradientBorder` is the border sets a box takes,
`'round'`, `'single'`, `'double'`, `'bold'` or `'ascii'`, and `GradientStop` is a stop: a hex or
`rgb()` string, or a color built with `rgb()`.

### `sigil/theme`

The framework's own stylesheet, and the cascade an app's built-ins are drawn with.

```js
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';
import { FRAMEWORK_CSS, frameworkSheet, themedCascade } from '@ttylabs/sigil/theme';

const mine = parseStylesheet('.sigil-spinner-frame { color: magenta }');

new Cascade([frameworkSheet(), mine]); // the built-ins' defaults, then an app's own sheet
FRAMEWORK_CSS.includes('.sigil-accent'); // true: the CSS those defaults are written in
```

`FRAMEWORK_CSS` is that sheet as text, which reads as the list of class names a theme
may restyle. It sets colors and attributes and never a layout property a component did
not ask for. `frameworkSheet()` is the same text parsed once, at origin `framework`: the
origin of a browser's user-agent sheet, below every sheet the app writes, which is why a
plain rule in an app's own sheet beats a default with no `!important`. Reach for
`frameworkSheet()` to build a `Cascade` of your own under the defaults, and for
`themedCascade({ theme })` when what you want is the defaults with a theme between them
and the app; `FRAMEWORK_CSS` is for showing or checking the defaults.

`themedCascade()` takes `StyledOptions`, which is `ThemeOptions` plus how the output is read:
`colorScheme` (`light` or `dark`, defaulting to `SIGIL_COLOR_SCHEME`, then `COLORFGBG`, then
dark), `colorLevel` (defaulting to the level of `ansi`, or of the styler passed as `ansi`) and
`reducedMotion` (defaulting to `SIGIL_REDUCED_MOTION`). `parseTheme(css)` reads a theme's source
into a `Stylesheet` at origin `theme`, which is what `theme: string` does for you.
`TOKEN_ROLE` is the `ReadonlyMap` from a syntax token name to the role it draws in, which is how
a theme colours highlighted code without the highlighter knowing a colour: a component puts
`sigil-token-<token>` on the cells and, for the tokens in the map, the role beside it, so
`keyword` is `sigil-accent`, `comment` is `sigil-muted` and `string` is `sigil-success`. Recolor the
role to move every token that wears it, or write a rule on `.sigil-token-keyword` for that token
alone.

```js
import { themedCascade, TOKEN_ROLE } from '@ttylabs/sigil/theme';

TOKEN_ROLE.get('keyword'); // 'sigil-accent'
themedCascade({ colorLevel: 1, colorScheme: 'light' }); // the defaults, resolved for a light 16-colour terminal
```

### `sigil/theme/presets`

Themes sigil ships, as the CSS an app hands to `themedCascade({ theme })`.

```js
import { themedCascade } from '@ttylabs/sigil/theme';
import { VIOLET } from '@ttylabs/sigil/theme/presets';

const cascade = themedCascade({ theme: VIOLET });
```

| Theme      | What it is                                                 |
| ---------- | ---------------------------------------------------------- |
| `MONO`     | No colour at all — the seven roles told apart by attribute |
| `VIOLET`   | Magenta where the defaults are cyan                        |
| `PHOSPHOR` | Green on black, the way a monochrome monitor did it        |
| `AMBER`    | Yellow and red, for a surface that reads warm              |
| `NEON`     | Magenta and cyan, for a build log that reads at a glance   |

Each is a value for every one of the seven roles — `.sigil-accent`,
`.sigil-muted`, `.sigil-heading`, `.sigil-success`, `.sigil-error`, `.sigil-warn`,
`.sigil-info` — which is the whole of what the role layer is for: seven
declarations restyle a surface wearing a dozen component classes.

**`.sigil-focus` is the eighth role, and no shipped theme restates it.** It is on
the part of a control that shows its focus — a collapsible's title, the active
tab of a focused row, a focused text field's caret, a button's, a checkbox's or a
switch's label, a radio set's highlighted option — and it is `inverse`, the
terminal's own two colours swapped, which is the same under any palette. A theme
or an app restyles every control's focus with one rule:

```css
.sigil-focus {
  inverse: false;
  text-decoration: underline;
}
```

A component sets it from the element's `onFocusChange`, which is called whenever
the `focus` state flips, so a control knows its own focus without being handed
the router. A move through the router is committed whole -- both ends and
`input.focus.current` -- before either handler runs, so a handler may move the
focus again with `input.focus.focus()`, to trap it or pass it on, and once the
handlers settle the last call each element gets is the state it ends in. A
`setState('focus')` from a
handler, or from anything else while the focus is moving, throws: the router is
the one writer of the focus. A handler that throws does not stop the others
being told, and the error is rethrown from the outermost focus change once they
all have been -- the handlers run in one queue per process, so a `focus()` on a
second router made from inside a handler returns before that router's handlers
run, and what they throw comes out of the outer call.

**Each colour theme carries two palettes.** The basic sixteen first, then a richer
set inside `@media (min-color-level: 2)`, written per scheme. So a 16-colour
terminal gets the user's own palette, a 256-colour one gets the shade the theme
actually wanted, and a light background gets a value picked for white — with no
`if` anywhere in your app, because the cascade already answers all three questions.

`MONO` is the one without a second palette, and that is what it is: it names no
colour at all, so there is no shade for a richer terminal to improve on. Its own
`@media (prefers-color-scheme: light)` half is about `dim` rather than about a
palette, for the reason the framework sheet's is.

That is why there is no `VIOLET_256` beside `VIOLET`. A pair of exports makes the
app choose, which means reading `ansi.level` and the scheme at startup and getting
it wrong on a terminal it did not anticipate; one theme carrying both cannot be
chosen wrongly, and the two halves are one string so it costs nothing extra to
ship.

**Import them by name.** They are separate exports of their own subpath so that a
bundler drops the ones you did not take, which is measured rather than hoped for:
an app importing `VIOLET` alone bundles `VIOLET` and shakes the rest out.
The subpath is separate from `sigil/theme` for the other half of the same reason —
`theme` is on the path of every app that draws a built-in, and these are not.

There is deliberately **no map of them**, because an enumeration references every
theme and so nothing is unreachable: with one, the same app bundled every one. An
app offering a `--theme` option writes its own map of the themes it chose to
offer, which is the honest version anyway.

**Every colour in the base half is a palette index rather than a hex value**, and
that is what makes a shipped theme safe on a background it cannot see. The tension is
arithmetic: a colour bright enough to read on black is usually too light to read
on white, and measured with WCAG contrast against both `#000` and `#fff`, every
truecolor palette anybody reaches for has entries below 3:1 on one side. An index
delegates the choice to the only actor that knows the background — the user's own
terminal theme. The richer half may name a value precisely _because_ it is written
per scheme — it knows which background it is for.

Your own theme may use truecolor freely, since it knows its audience. What it owes
in exchange is a `@media (prefers-color-scheme: light)` half, because a hex value
picked against one background is a bet on that background. `dim` is the same
question: SGR 2 blends the foreground _towards_ the background, so it is grey on
black one way and grey on white the other. `MONO` is the only theme here that uses
it, and it carries that half.

Switching at runtime **replaces** the theme sheet rather than adding another over
it, so a property the new theme does not mention is back to the framework's
default and nothing has to be restated. In `runApp()` that is `app.setTheme(AMBER)`,
and `app.setTheme(undefined)` is the framework's own colours. Anywhere else a
`Cascade` takes the same three moves — `add(sheet)`, `remove(sheet)` and
`replace(old, next)`, which puts `next` in `old`'s turn in source order — and a
renderer mounted on it restyles on its own: it subscribes with
`cascade.onChange()`, so nobody reaches into `view.restyler`. A theme is its own
origin, which is what sits it between the framework's sheet and the app's wherever
it was added; `parseTheme()` is what makes one. `demos/style/04-theme-switcher.js`
is both: a theme switcher whose whole switch is one `replace()`.

`ThemeOptions` is `{ theme?, sheets? }` from `@ttylabs/sigil/theme`: the two ways to restyle a
built-in, which the options of `themedCascade()` extend. `theme` is a `Stylesheet` or its source
text, whose rules sit at origin `theme`, over the framework's defaults and under the app's own;
`sheets` are extra ones, read at origin `app`, which beat both.

### `sigil/signals`

The reactive core, shaped like the [TC39 Signals proposal][signals] (stage 1)
rather than invented here — so `Signal.State` and `Signal.Computed` can be
swapped for the native ones when they land, and anyone who has used signals
anywhere already knows them. `effect()`, `flush()`, and the scheduler are sigil's
own: the proposal deliberately leaves scheduling out.

**Two families, and the difference is who ends them.** Inside a component, use the
ones from `sigil/renderer`; outside one, the ones from here.

| Call                                 | From                      | Lifetime                                                                                   |
| ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------ |
| `createEffect()`, `createResource()` | `@ttylabs/sigil/renderer` | Owned by the component that created it, and disposed when that component goes              |
| `effect()`, `resource()`             | `@ttylabs/sigil/signals`  | No owner: it lives until you call the disposer it returned, or a resource's dispose method |

A bare `effect()` or `resource()` called while a component body runs throws
[`SIGIL_BARE_EFFECT_IN_COMPONENT`](docs/errors.md#sigil_bare_effect_in_component),
because nothing would end it when the component goes: use `createEffect()` or
`createResource()`, which do that for you. Where one should outlive the component,
wrap it in `unowned()` and keep the disposer it returns: it is yours to call.

```js
import { Signal, effect } from '@ttylabs/sigil/signals';

const count = new Signal.State(0);
const doubled = new Signal.Computed(() => count.get() * 2);

const stop = effect(() => console.log(doubled.get())); // logs 0 now
count.set(21); // logs 42 on the next microtask
stop();
```

[signals]: https://github.com/tc39/proposal-signals

A `State` is a cell you write. A `Computed` derives from whatever it reads, and
is **lazy** — it does not run until something reads it, and a computed nobody
reads never runs however often its inputs change. Dependencies are recorded on
every run, so a branch that stops reading a signal stops depending on it.

An `effect()` runs immediately and again whenever something it read changed. It
**may write signals** — reacting to a change by setting something else is most
of what an effect is for — and a flush keeps draining until nothing is left
dirty, so an effect that another effect's write dirtied still settles in the same
pass.

It may return a cleanup, which runs before each re-run and once more on dispose:

```js
const stop = effect(() => {
  const off = terminal.onResize(redraw);
  return off;
});
```

Writes are coalesced: a burst settles into one run, on a microtask by default.
`setScheduler()` replaces that — the renderer hands it the frame loop, because a
terminal cannot absorb a repaint per microtask.

```js
import { setScheduler, flush } from '@ttylabs/sigil/signals';

const previous = setScheduler((run) => setTimeout(run, 16));
flush(); // or drive it by hand
setScheduler(previous);
```

Coalescing is about how many times an effect runs, not whether it runs: a signal
written to `1` and back to `0` before the flush re-runs its effects once, with
the value it settled on.

An effect created inside another effect's body belongs to it, and is disposed
when the parent re-runs or is disposed. That is what keeps a component from
leaking an effect per render.

An error thrown by an effect goes to `setErrorHandler()` rather than out of the
flush. Under the default scheduler a rethrow would land in a microtask nobody
catches, which kills the process with a raw stack and skips every bit of error
handling the framework has. The default handler writes the message and sets the
exit code -- or, in a built app inside `main()`, the one generic line a crash is
printed as there, with the whole error in `DEBUG=sigil:error`; the renderer
replaces it with the real one. A handler that throws is
skipped, and the default report writes both its throw and the error it was given.

`setErrorHandler()` returns the handler that was in place, so an app can wrap it, and the
default one it returns prints what the `main()` call the error came from says, whenever
it is called: from inside the wrapper, or later from a timer, a promise or an event
listener. It is the error that carries the call, so hand it on as it was given. A new
error made from it is answered for by the delivery it is handed on inside; handed on
later, it is answered for by whichever call is running then, which from a listener is none.

**Throw `Error` objects from an effect.** The call is remembered against the error object,
and a thrown string or number is not an object and has no identity to remember it by. One
handed on later is answered for by whichever call is running then, so from a listener in a
built app its whole message is printed where an `Error` would have printed the one generic
line. Handed on inside the handler call, it is still covered. This is
deliberate and the handler stays `(error: unknown) => void`: the alternative was a second
argument carrying the call, which every wrapper written as `previous(error)` would have
needed to pass on, and would have published the type of a call's setting for a hand-off
nobody should write by hand.

The first run is the one exception to that: it happens where `effect()` is called,
so a throw in it reaches the caller rather than the handler. The effect is kept —
watched, and run again when a signal it read before throwing changes — when
something else will dispose it: the effect whose body it was created in, or a
caller that took the disposer through the `adopt` option. A bare top-level
`effect()` has neither, so it is torn down and the throw is the caller's to
handle.

`effect(fn, { adopt })` calls `adopt(dispose)` with the disposer **before** the
first run, which is the only way to hold it through a first run that throws,
since a throw returns nothing. Most apps never need it: the renderer's
`createEffect()` and `onMount()` use it to hand the disposer to the component's
owner, which disposes it when the component goes. Reach for it only when you
have your own owner, and dispose what you adopt — an adopter that never does
leaks the effect.

#### `resource()`

A value that loads. `resource(key, load)` calls `load(key, signal)` whenever
`key()` changes, and reads answer the last value a load produced while the next
one runs, so a preview pane does not blank between two files:

```js
import { resource, State } from '@ttylabs/sigil/signals';
import { readFile } from 'node:fs/promises';

const path = new State('a.txt');
const text = resource(
  () => path.get(),
  (path, signal) => readFile(path, { encoding: 'utf8', signal })
);

text.get(); // undefined, then the file, then the next one when `path` changes
text.pending(); // true while a read is in flight
text.error(); // what the last load threw, without the rethrow `get()` does
text.latest(); // the last value a load produced, even while an error is held
text.dispose();
```

`signal` fires when a newer load starts or the resource is disposed, which
`fs`, `fetch` and `child_process` all take. What a superseded load answers is
dropped whether it resolved, rejected, or ignored the signal, so no counter and
no "am I still mounted" check is needed after an `await`. `get()` throws what the
last load threw, as a `Computed` does, and goes on throwing until a later load
succeeds and replaces it. `error()` is the way to read a failure without the
throw; it notifies by `Object.is`, so two failures with one primitive reason do
not notify twice. `latest()` is the matching read for the value: it never throws, so a
view can go on showing the last good answer with the error beside it, and it
tracks like `get()`. Pass `{ initial }` for something other than `undefined` before
the first answer. `pending()` turns true when the effect starts the load, which
under the renderer is the frame after the key changed; an answer for the old key
that lands before then is dropped all the same.

A key that recomputes to the same value starts nothing, and there is no
`refetch()`. To load the same thing again -- a "refresh" key, or a file that
changed on disk under the same path -- put a counter in the key and bump it:

```js
const reload = new State(0);
const text = resource(
  () => ({ path: path.get(), reload: reload.get() }),
  ({ path }, signal) => readFile(path, { encoding: 'utf8', signal })
);

reload.set(reload.get() + 1); // aborts the load in flight and reads the file again
```

Tracking is the key's: only what `key()` reads starts a load, which is why there
are two functions rather than one `async` body, where everything after the first
`await` goes untracked. Under a component use `createResource()` from
`@ttylabs/sigil/renderer`, which runs the load in the app's scope and aborts it
when the component goes.

`unowned(fn)` runs `fn` with no owner. An effect created inside a running effect's
body is normally its child and is disposed when that body runs again; one created
inside `unowned()` is not, so **what is created in there is yours to dispose** and
nothing else will do it. It is for a lifetime something else already owns, the way the
renderer's keyed list owns the rows it moved rather than rebuilt. Inside a component,
reach for `runWithOwner()` from `@ttylabs/sigil/renderer` instead: it does this and
hands the result to an owner, so the effect still dies with something.

`sinkCount(signal)` is how many nodes still hold a reference to a `State` or a
`Computed`, whether or not any of them is live. `hasSinks()` is the proposal's
question and is about liveness; this one is for a leak test, because a source holds
its sinks strongly and an edge that outlives its owner is a leak even when nothing
is listening through it. `introspectSinks()` lists the live ones.

`createEffects()` gives an independent scope — its own watcher, scheduler, queue,
and error handler — for when one global is not enough: two canvases with
different frame loops, or a test that wants isolation.

#### `Signal.subtle`

The sharp edges, under the name the proposal gives them. Reaching for one is a
signal in itself — ordinary code wants `State`, `Computed`, and `effect()`.

| Export                                  | What it is                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------- |
| `Watcher`                               | Notified that a watched signal may have changed. Never what to do about it |
| `untrack(fn)`                           | Runs `fn` without recording what it reads                                  |
| `currentComputed()`                     | The `Computed` being evaluated, if any                                     |
| `watched` / `unwatched`                 | Option keys, called when a signal becomes live and stops being             |
| `introspectSources` / `introspectSinks` | What a node reads, and what reads it                                       |
| `hasSources` / `hasSinks`               | The same questions, answered cheaply                                       |

`watched` and `unwatched` are about being **observed**, not about being read: a
signal read only by a computed that nothing watches is not live, and its
`watched` never fires. That is what makes them the right place to subscribe to
something external — a `SIGWINCH` handler, a file watcher — since the
subscription then lasts exactly as long as something is actually rendering.

A `Watcher` fires at most once until `watch()` is called again, which is what
turns a burst of writes into one notification. The holder schedules, drains with
`getPending()`, and re-arms — which is all `effect()` is.

```js
const w = new Signal.subtle.Watcher(() => queueMicrotask(run));
w.watch(someComputed);

function run() {
  for (const pending of w.getPending()) pending.get();
  w.watch(); // re-arm
}
```

#### What it refuses

A `Computed` may not write a signal, may not read itself, and a `Watcher`'s
notify callback may not touch the graph at all. Each throws rather than being
merely discouraged: all three make the result depend on evaluation order, and
laziness is exactly what makes evaluation order unpredictable.

An **effect** is exempt from the first of those. A derivation has an answer and a
write would make that answer depend on who read it first; an effect has no
answer. `untrack()` is not the escape hatch here — it hides a read, not a write.

An effect may not be `async`. Tracking stops at the first `await`, so nothing
read after it would be a dependency, and the returned promise would be stored as
the cleanup and called on the next run. It throws rather than failing a run
later.

An error thrown by a `Computed` is cached the way a value is, rethrown on every
read until something it depends on changes.

#### The types

- `SignalNamespace` is the type of `Signal`: `State`, `Computed` and `subtle`. `SignalSubtle` is the
  type of `Signal.subtle`, the table above: `Watcher`, `untrack`, `currentComputed`, `watched`,
  `unwatched`, `hasSources`, `hasSinks` and the two introspection functions.
- `SignalOptions<T>` is the second argument of `new State(value, options)` and of
  `new Computed(fn, options)`: `equals(a, b)`, which decides whether a write is a change, and the
  `watched` and `unwatched` keys, called when the signal gains its first watcher and loses its last.
- `Scheduler` is `(flush) => void`, what `setScheduler()` takes: it asks for the queued work to be
  run later, and it is called only when the queue goes from empty to not empty, so a burst of
  writes asks once. `Flush` is the `() => void` it is handed, which runs the queue. A scheduler
  may call it synchronously.
- `EffectErrorHandler` is `(error) => void`, what `setErrorHandler()` takes and returns: where an
  error an effect threw goes.
- `EffectOptions` is the second argument of `effect()`: `adopt(dispose)`, which hands the disposer to
  its caller before the first run. An effect whose first run throws is torn down, because nothing
  could dispose it; one whose caller took the disposer here stays live instead.
- `Effects` is what `createEffects()` returns, an independent scope: `effect()`, `flush()`,
  `setScheduler()` and `setErrorHandler()`, each acting on that scope's own queue.
- `Resource<V>` is what `resource()` returns: `get()`, `latest()`, `pending()`, `error()` and
  `dispose()`, every one a closure, so `res.get` can be passed on bare. `ResourceOptions<K, V>`
  is its third argument: `initial`, the value to hold before the first load settles; `equals`,
  how two keys compare; and `effect`, a `MakeEffect`, the function the loads run from. Both
  `effect()` and `createEffect()` from [`sigil/renderer`](#sigilrenderer) fit it, which is how
  `createResource()` runs a load in the app's scope.

### `sigil/paths`

XDG base directories, per-platform, with `~` expanded.

```js
import {
  baseDir,
  cache,
  configHome,
  data,
  state,
  home,
  isInside,
  tmp,
  configDirs,
  dataDirs,
  expand,
} from '@ttylabs/sigil/paths';

cache(); // '/Users/you/Library/Caches'   (darwin)
cache('mycli'); // '/Users/you/Library/Caches/mycli'
configHome(); // '/Users/you/Library/Preferences'
data(); // '/Users/you/Library/Application Support'
configDirs(); // search path, XDG_CONFIG_DIRS included
expand('~/x'); // '/Users/you/x'
```

`XDG_*_HOME` and `XDG_*_DIRS` are honored everywhere. macOS, Linux and Windows
get their own tables; other platforms follow the Linux ones. The answer for each
directory (`cache()`, `configHome()`, `data()`, `state()`, `home()`, `tmp()` and
the two search paths) is worked out on the first call and kept, so changing an
`XDG_*` variable afterwards in the same process changes nothing; `runtime()` is
read every time. `runtime()` is the
user's runtime directory, `XDG_RUNTIME_DIR`. It has no platform fallback, so it
is `undefined` where the variable is unset, and segments passed to it are joined
on when the directory is set.

`baseDir(value)` is the rule each of those applies to one variable: expand the
`~`, then require an absolute path, else nothing. The spec says a relative base
directory is to be ignored, so `XDG_CACHE_HOME=./.cache` falls back rather than
putting a cache in whatever directory you started the app from — and the
expansion comes first, or `XDG_CACHE_HOME=~/.cache` reaches `mkdir` as a
directory named `~`. It takes no platform fallback, which is the half `data()`
adds: reach for `baseDir()` when you want _this variable, read properly_, and
for `data()` when you want the data directory.

```js
baseDir(process.env.XDG_DATA_HOME) ?? expand('~/.local/share');
```

`isInside(dir, target)` is whether `target` lies strictly under `dir`, by path
arithmetic and not by looking at the disk. It is for a path that came from
somebody else's data -- an archive entry, a registry path, a cache name --
where a `..` is how a write lands outside the directory it was meant for.

```js
import { isInside } from '@ttylabs/sigil/paths';

isInside('/app', '/app/dist/a.js'); // true
isInside('/app', '/app'); // false: strictly under, never the directory itself
isInside('/app/dist', '/app/dist-old/a.js'); // false: whole segments
isInside('/app', '/app/..foo'); // true: a child called ..foo is a child
isInside('/app', '/app/../other'); // false
```

It asks `relative()` rather than comparing prefixes, so it needs no trailing
separator and compares the way `node:path` for the platform does -- `c:\app\x` is
inside `C:\App` on Windows, and a case-insensitive macOS volume is not
folded. A relative argument is resolved against the working
directory, and a path on another drive is outside. A symlink is not followed: the
guard is about what a path _says_. The third argument takes another platform's
`node:path`, which is how both are tested on one machine. What it takes of that module is
`InsideRules`: `isAbsolute`, `relative`, `resolve` and `sep`, so `path.win32` is one.

`configHome()` reads `XDG_CONFIG_HOME` and `configDirs()` reads
`XDG_CONFIG_DIRS`, so each is named for its own variable. It was called
`config()`, which collided in prose with [`sigil/config`](#sigilconfig) — two
things called the same word, one of which is a directory and the other a layered
merge.

### `sigil/config`

`createConfig()`, `createConfigSync()`, the stores and the `ConfigStore`
interface — one merged view over an ordered stack of layers. See
[Config files](#config-files) for the whole of it.

The whole surface, since an exported type is API an app can write into its own
signatures: `createConfig`, `createConfigSync`, `Config`, `isWritableStore`,
`object`, `json`, and the types `ConfigOptions`, `ConfigLayer`,
`ConfigLayerInfo`, `ConfigSchema`, `ConfigSetting`, `ConfigMerge`,
`ConfigDocument`, `ConfigStore`, `WritableConfigStore`, `WriteOptions`,
`WatchOptions`, `WatchSource`, `ConfigChange`, `ConfigChangeHandler`,
`ConfigPathHandler` and `Loss`.

Plus the **store kit** — `writeAtomic`, `writeAtomicSync`, `isMissing`,
`overlay`, `segments` and `isPlainObject` — which is what a store somebody else
wrote needs in order to be _correct_ rather than merely to compile. Each was
deliberately unpublished until something outside asked, and
[`@ttylabs/config-xml`](https://github.com/ttylabs/sigil/tree/main/packages/config-xml)
is that caller. What they share is that a sibling reimplementing one would not
merely duplicate it, it would **disagree**: `writeAtomic` is the temp-plus-rename
with the mode, the owner, the symlink chain and the five flush failures it
swallows, `isMissing` is `ENOENT` and nothing else, `overlay` is the whole of
`WriteOptions.paths`, `segments` carries the prototype-pollution guard, and
`isPlainObject` is where the boundary between structure and a leaf is. Every one
of those is a recorded review finding, and it costs 102 bytes, because `json()`
already uses four of the six and what is added is the export statements.

`renameWithRetry(from, to)` and `renameWithRetrySync(from, to)` are `rename()`
over a destination that may be briefly held: on Windows an `EPERM`, `EBUSY` or
`EACCES` — what an antivirus scanner or an indexer holding the file answers with
— is tried again after 10, 20, 40, 80, 160, 320 and 370 ms, which is a second in
all, and every other error and every other platform fails on the first refusal.
What is thrown is the last attempt's own error, code and all, and the sync one
waits by blocking. It is what `writeAtomic` renames through, and what
`sigil package` moves a verified runtime into place with. A destination that is
held for good — read-only, or an executable that is running — answers with the
same codes and costs the whole second before it fails. It was added without
being reproduced on Windows.

`writeAtomicSync(path, text, check)` and `renameWithRetrySync(from, to, check)`
take an optional `check`, called right before the file is replaced and again
before every retry. If it throws, the file is left as it was and the error is
passed on. It is for a caller that holds a lock others may take over: check that
the lock is still yours, and throw if it is not.

`physicalPath(path)` is the path the kernel would resolve `path` to -- every
symlink on the way followed, a `..` after a symlinked directory read the way
the kernel reads it rather than collapsed lexically -- for a path that need not
exist yet: the deepest ancestor that does is resolved and the rest is joined
back on. It is what `writeAtomic` asks about its own target, and what
`sigil build` asks before it empties or writes an output directory. A
resolution that fails for any reason but something not being there throws.

`realPathOf(path)` is where a write to `path` lands, with a symlink at it
followed to what it points at -- and, where the link points at nothing, **the
whole chain** of them followed to the path they end at, which is the file to
create. A relative target is read from the directory that holds the link. A
chain the file system cannot resolve, a loop or a permission failure, throws
rather than answering somewhere else. It is what `writeAtomic` asks, and what
`sigil build` asks of each file it is about to write.

And the kit's **text half**, which is those six put together the way every file
store needs them: `readText(source)` and `readTextSync(source)` are what a file
holds, or `undefined` where it is not there -- and they refuse a file that is not
UTF-8, naming it and the offset of the first bad byte, rather than reading every
such byte as U+FFFD for a write to put back; a UTF-8 byte order mark is kept as
U+FEFF, and a UTF-16 one is refused by name; `claim(theirs, value, paths,
source)` is what a write with `WriteOptions.paths` should leave in the file, and
refuses a `value` that is not a plain object, or has a `toJSON` method; and
`rewrite(source, render, value, opts)` and `rewriteSync()` read the file, hand
its text to your store's `render` -- a `RenderText` -- and write the result back
only where it changed, so a write that changes nothing fires no watcher.
`json()`, `@ttylabs/config-xml` and `@ttylabs/config-yaml` are all three written
over them, which leaves a store its parse and its render and nothing else.
`atPath(answer, where)` is how a `canRepresent()` refusal names the path it
found the trouble at, and `isArrayIndex(key)` is whether a key is one an array
writes as an element -- which `-1`, `1.5` and `4294967295` are not.

```js
import { createConfigSync, json, object } from '@ttylabs/sigil/config';
```

It imports no parser module at all, which makes it usable from an app that does
not use sigil's parser. The subpath is about 53 kB over seventeen modules — `paths`,
the type coercion, i18n, the debug logger, the environment-variable rule the
parser shares, the directory creation the update cache shares, the atomic write
the completion installer shares, the array-index rule the output formats share,
the JSONC reader a routed directory's `commands.json` shares, the timer limit
the input router shares, `errorMessage()`, `escapeControls()`, the blocking `sleepSync()` the renderer's exit path and the REPL history
lock share, `CLIError`, the check on a `choices` list and the coded error it
raises, which the parser shares, and the module itself — which is a module
rather than anything like `sigil/components`.

### `sigil/form`

A form's state, with no elements in it: the values being edited, the values last
saved, what is wrong with each, and whether the person has been told.

```js
import { createForm, touchOnLeave } from '@ttylabs/sigil/form';

const form = createForm(
  { email: '', sms: false, phone: '' },
  {
    email: (email) => (email.includes('@') ? undefined : 'Enter an email address'),
    // a check is handed every value, so it can be about another field
    phone: (phone, { sms }) => (sms && phone === '' ? 'SMS needs a phone number' : undefined),
  }
);

form.fields.sms.value.set(true); // what a checkbox writes
form.errors.get(); // ['email', 'phone'], in the order the fields were declared
form.fields.phone.error.get(); // 'SMS needs a phone number'
form.fields.phone.message.get(); // '': nothing under the field until it is touched
form.touch('phone'); // or touch() for every field, which is what a refused submit does
form.fields.phone.message.get(); // 'SMS needs a phone number'

form.dirty.get(); // true: a value differs from what was saved
form.valid.get(); // false
form.commit(); // Save: what is edited becomes what is saved, and nothing is touched
form.revert(); // Cancel: every field goes back to what was saved
```

Each field is a `State` the control is handed and writes, and a `Computed` for its
error, so a check that reads another field is re-run when that one changes.
`message` is the error once the field is touched and the empty string before, which
is what the line reserved under a field shows: an error that appears at the first
key -- "not an email address" after `a` -- is about a value nobody has finished.
`dirty`, `valid` and `errors` are `Computed`s over every field, `saved` is a
`State`, and `values()` reads the values being edited.

A check that has to ask something -- a user name that is taken -- goes in the third
argument, and is handed the value and an `AbortSignal` that fires when the value
changes again:

```js
const form = createForm(
  { user: 'ada' },
  { user: (user) => (user.trim() === '' ? 'Enter a user name' : undefined) },
  {
    asyncChecks: {
      user: async (user, signal) => {
        const res = await fetch(`/users/${user}`, { signal });
        return res.ok ? 'That name is taken' : undefined;
      },
    },
  }
);

form.fields.user.value.set('grace');
form.fields.user.pending.get(); // true until the answer lands
form.valid.get(); // false: a value nobody has checked is not a valid one
form.fields.user.error.get(); // 'That name is taken', once it says so
form.dispose(); // outside a component: stops the checks and aborts the one in flight
```

It runs only for a value that differs from what was saved and that the field's
synchronous check let through, keeps an answer for the value it was asked about
and no other, and treats a check that throws as one that failed, with its message
under the field. `commit()` does not look at `valid`, so ask it first, which is
false while a check is pending. `form.pending` says whether any field is waiting.

**The types.** `createForm<V>()` returns a `Form<V>` over an object of primitives, and
`form.fields.email` is a `Field<string>`: `value`, `error`, `message`, `changed`, `pending`
and `touched`, which are the `State`s and `Computed`s above. A synchronous check is a
`Check<V, K>`, `(value, values) => string | undefined`, for the field `K` of the values `V`,
and is handed every value. An `AsyncCheck<V, K>` is `(value, signal) => string | undefined`
or a promise of one. `FormOptions<V>` is the third argument, `{ asyncChecks }`, with an
`AsyncCheck` for each field that has one. They are what a function that builds a form's
checks away from the form takes and returns:

```ts
import { type AsyncCheck, type Check, createForm } from '@ttylabs/sigil/form';

type Values = { user: string };

const present: Check<Values, 'user'> = (user) => (user.trim() === '' ? 'Enter a name' : undefined);
const free: AsyncCheck<Values, 'user'> = async (user, signal) =>
  (await fetch(`/users/${user}`, { signal })).ok ? 'Taken' : undefined;

const form = createForm({ user: '' }, { user: present }, { asyncChecks: { user: free } });
```

`touchOnLeave(focus, form, fields)` touches a field when the focus leaves its
control. `focus` is `input.focus.current` and `fields` maps each control to the key it
edits. Call it in a component body, where the owner stops it; it returns the function that
stops it, which is what to call when there is no owner. **Every field
left is touched, however many moves land in one frame**: a fast Tab-Tab touches the
field in the middle too, because `input.focus.current` calls `onMove()` at each
move. A `focus` that is only a `get()` is read once per frame, and a field the focus
passed through between two frames is not touched. What it reads is a `FocusSource`:

```ts
import type { FocusSource } from '@ttylabs/sigil/form';

const source: FocusSource = {
  get: () => focused,
  // optional: what makes every move visible, as `input.focus.current` does
  onMove: (listener) => subscribe(listener),
};
```

The error line itself, a text
node over `field.message`, and what Enter does on a form that is not valid, are
left to the app: `examples/settings` shows both.

It is the signal graph and the owner tree and nothing else, about 13 kB over five
modules as of SIG-338, so a form that never draws one does not pay for the renderer.

### `sigil/testing`

`runCommand()`, `runOnTerminal()`, `createTestTerminal()`, `KEYS` and `Screen` —
see the **[Testing guide](docs/testing.md)**, which is where the argument for each
of them is. Listed here so that this section is the whole catalogue of subpaths
rather than most of it.

**The types**, which a helper of your own takes and returns. `runCommand()` resolves to a
`RanCommand`: `{ code, out, err, argv, error, state, result }`, what the run came to.
`runOnTerminal()` takes `TerminalRunOptions` -- `argv`, `color`, `columns`, `cwd`, `env`,
`rows`, `stdin`, `timeout`, `tty` and the `run` module or the `source` to run -- and returns a
`TerminalRun`, which is a promise of a `RanOnTerminal`, `{ code, signal, out, err }`, with
`press()`, `paste()`, `waitFor()`, `kill()`, `lines`, `output`, `screen` and `viewport` on it. `tty` takes a boolean or a list of `FakeableStream`, `'stdout' | 'stderr'`, for
the streams that should claim to be a terminal. `createTestTerminal()` takes
`TestTerminalOptions`, `{ colorLevel, columns, rows, env, inputTTY, ... }`, and returns a
`TestTerminal`: the `terminal` to hand a component, its `screen`, `lines`, `viewport` and
`output`, and `stdin`, which is a `TestInput` -- a `PassThrough` with `isTTY` and a
`setRawMode()` that records whether raw mode is on. `KEYS` is keyed by `TestKeyName`, so a
misspelled key is a type error. `screenStream(screen)` returns a `ScreenStream`, a TTY write
stream over a `Screen` with a `resize()`, and `frame()` takes a `Framed`: the `App` that
`runApp()` returns, or the `Renderer` that `render()` does.

### `sigil/reference`

```js
import { commandSurface } from '@ttylabs/sigil/reference';

const surface = await commandSurface(schema);

surface.program; // 'mycli'
surface.commands; // the root first, then depth-first in name order
surface.commands[1]; // { path: ['build'], tokens: ['build', 'b'], listed: ['build', 'b'], … }
```

Your app's whole command surface as plain data: every argv path, every token
that reaches it, and what each one accepts. `listed` is the part of `tokens`
help prints, so it leaves out a name from the `alias` property; the markdown
reference prints `listed` and the snapshot records `tokens`. It is what
[`sigil reference`](https://github.com/ttylabs/sigil/tree/main/packages/cli#the-command-reference-and-the-surface-snapshot)
prints as markdown for a reader and as a sorted JSON snapshot for a diff, and it
is a third reader of the registries beside `commandCatalog()` and the completion
spec — all three answer different questions, and `should reach every command the
completion spec reaches` is the differential that keeps them from drifting about
the one they agree on.

It **imports every command module**, because an option and an argument live only
inside the module that declares them -- except a mounted extension, which is left
out and never imported unless you pass `{ extensions: true }`. That is the same cost
generating a completion script pays, for the same reason, and it is why this is a
subpath nothing in the runtime imports: an app pays for it only by asking.

What it records is what the app declared. `help`, `completion`, `schema`,
`--help` and `--version` are `parse()`'s own additions, so a surface built from a schema does
not have them — which is what keeps an app's snapshot moving when the app moves
rather than when the framework does.

`commandSurface(schema, { gates })` says what to do with [features](#features).
`'defaults'`, the default, is the program as its features' declared defaults leave
it: a command, option or argument whose feature is off is absent and no `feature`
is named. `'all'` records every declaration with its `feature` set, which is what
the snapshot uses. `'current'` is the program as the `main()` call it runs under
resolved its features, which is what a tool server offers an agent. A command's
`readOnly`, `destructive` and `idempotent` are copied onto its `SurfaceCommand`
where they were declared as booleans.

```js
import { commandSurface, inputSchema, inputSchemas } from '@ttylabs/sigil/reference';

const surface = await commandSurface(schema);
const doc = inputSchemas(surface);

doc.commands[0];
// { path: ['build'], description: 'Build the app',
//   inputSchema: { $schema: '…/2020-12/schema', type: 'object',
//                  properties: { entry: { type: 'string' }, minify: { type: 'boolean', default: false } },
//                  required: ['entry'], additionalProperties: false } }
```

`inputSchemas(surface)` is every runnable command's input as a JSON Schema
object, which is what MCP, the Anthropic and OpenAI tool definitions and the
frameworks over them describe a tool with. `inputSchema(surface, command)` is
one command's, and `inputSchemasJson(surface)` is the document as text, with
every character `escapeControls()` would escape written as a `\u` escape so it is
safe to print. A property is named after the `argv` destination, so what a
caller sends and what `run()` reads are one vocabulary, and a command's schema
holds the options of every command above it, since those resolve too.
Each schema's `$schema` is `JSON_SCHEMA_DIALECT`, the 2020-12 dialect's URI
(`https://json-schema.org/draft/2020-12/schema`), exported so that a validator can be told
which dialect to read the document as without a second copy of the string.

It describes the **typed** form, which `checkValue()` judges: `int` is an
`integer` within the safe range, `bool` and `yesno` are `boolean`, `date` is a
string matching the parser's own pattern, `choices` is an `enum` of the values
the parser compares against, and `multiple` is an `array`. It is **sound rather
than complete** — whatever it accepts, the parser takes — and the gaps are
deliberate: a string where a type has a typed form, a `date` whose day does not
exist (`2024-02-30` has the right shape), undeclared options
(`additionalProperties` is `false`), and hidden commands and options unless
`{ hidden: true }` is passed. A command with a `default` subcommand has no entry
at all, the root among them: naming it runs the subcommand, so the entry would
describe a call that does something else. In a chain of defaults only the last
link has one. `json` takes any value but a string, because a
string sent to one is read as JSON text. The `--format` and `--json` a `format`
declaration adds are left out, since they never reach `argv`.
[`sigil reference --json-schema`](https://github.com/ttylabs/sigil/tree/main/packages/cli#the-command-reference-and-the-surface-snapshot)
prints the document.

**The types.** `commandSurface()` returns a `CommandSurface`, `{ program, commands }`, and each
of `commands` is a `SurfaceCommand`: `path`, `tokens` and `listed`, `args` and `options` -- a
`SurfaceArgument` and a `SurfaceOption` each, with `name`, `dest`, `type`, `required`,
`multiple`, `env`, `choices` and `choiceValues`, and for an option its `short` and `long`
spellings, `negate`, `takesValue` and `group` -- and `examples`, a list of `SurfaceExample`,
`{ label?, text }`, besides `default`, `hidden`, `runnable`, `passthrough` and the hints a
command declared. `inputSchemas()` returns an `InputSchemaDocument`, `{ program, commands }`,
of `CommandInputSchema`: `{ path, description?, annotations?, inputSchema }`, where
`annotations` is MCP's `ToolAnnotations`, `{ destructiveHint?, idempotentHint?, readOnlyHint? }`,
and `inputSchema` is a `JsonSchema`, the subset of JSON Schema that is written. What
`inputSchema()` and `inputSchemas()` may be told is `InputSchemaOptions`: `{ hidden?, under? }`.

`byCodeUnit(a, b)` is the order the surface is written in: two strings compared
by UTF-16 code unit, so `B` comes before `a` and the result is the same on every
machine. Sort anything you print beside the surface with it, rather than with
`localeCompare`, which reads the process locale. A component copied by
`sigil add` imports it, so it stays.

`escapeRegExp(text)` is a string as a pattern that matches exactly it: every
character the pattern grammar reads as syntax gets a backslash, so
`new RegExp(escapeRegExp('a.b'))` matches `a.b` and not `axb`. It is the stand-in
for `RegExp.escape()`, which the Node floor this package supports does not have,
and it is what `sigil build` and the pager's literal search both escape with. The
result is pattern source for `new RegExp()`, so a `/` is left alone -- it only
delimits the literal syntax. It is safe only outside a character class:
``new RegExp(`[${escapeRegExp('a-z')}]`)`` is still a range, and under the `v`
flag a `--` or `&&` inside a class is an operator. A component copied by `sigil add` imports it, so it stays
even once `RegExp.escape()` reaches the Node floor.

### `sigil/output`

Writing to standard output without being killed by the reader leaving, and
knowing that all of it landed. `main()` does both for you; this is for a program
that writes to `process.stdout` without it.

```js
import { guardOutput, isStreamGone, writeOut, writeTo } from '@ttylabs/sigil/output';

guardOutput(); // `mycli list | head -1` is a command that finished, not a stack trace

writeOut(JSON.stringify(data)); // throws if a file took only part of it
writeTo(process.stderr, 'a diagnostic\n'); // the same, for the process's own stderr
```

**`guardOutput()`** puts one listener on `process.stdout` and on `process.stderr`,
once, however many times it is called, however many copies of the runtime call it
and however many `main()`s nest. The listener returns when `isStreamGone()` says
the reader went away -- `EPIPE`, `EOF`, which is what Windows calls it, and `EIO` on a
terminal that hung up (on a file it is the disk failing, and is thrown) -- and
**throws everything else**, so a full disk (`ENOSPC`) is still a failure. After the
reader leaves, later writes land nowhere and the exit code is whatever the
command's own result was; it is not `141`, and it is not a stack trace. Pass
streams to guard others. It is never taken off, because the `EPIPE` for the last
write arrives after the program has finished. A stream to guard is a `GuardableStream`,
which is only what a guard asks of one -- `isTTY`, `listeners('error')` and
`on('error', listener)` -- so a test can hand it a fake.

**`isStreamGone()`** is the question `guardOutput()` and the terminal's own listener
both ask, and is what to ask in a listener of your own.

```js
import { isStreamGone } from '@ttylabs/sigil/output';

isStreamGone(err); // `EPIPE`, `EOF`, `ERR_STREAM_DESTROYED` or `ERR_STREAM_WRITE_AFTER_END`
isStreamGone(err, process.stdout); // ...and `EIO`, when the stream is a TTY that hung up
```

A program with output that must not be cut short silently rethrows what
`isStreamGone()` does not call the reader leaving, which is what `guardOutput()` does.

**`writeOut()`** and **`writeTo()`** are for output somebody will read as data.
When the stream is the process's own `process.stdout` or `process.stderr` and is
a regular file -- `mycli --json > out.json` -- Node writes it
with one `fs.writeSync()` and throws the byte count away, so a kernel that takes
only part of it (a full disk, or `ulimit -f`) raises no error and the program
exits 0 over a cut-off file. These loop on the count instead, and what is left
fails with `The output was cut off: 1024 of 2276 bytes were written (EFBIG).` Every
other stream is written through `stream.write()` as before: a pipe, a terminal,
a stream with no file descriptor, a stream whose `write` was replaced (which is a
capture, and is left to the capture) and **a stream you opened yourself**. An
`fs.WriteStream` has a queue and a position of its own, and writing to its
descriptor would put the text ahead of what it still holds and, for one opened
with `start`, at the wrong offset -- so a short write there is the stream's to
report, as its `error` event. `writeFully(text, write)` is the loop on its own,
over any sink that says how many bytes it took, which is a `WriteBytes`:
`(bytes, offset) => number`, the shape of `fs.writeSync()`.

`main()` writes `--help`, `--version` and a command's serialized output through
`writeOut()`; a command that prints its own document is the one to change.

`observeProgress(observer)` hears every progress report in the process until the
function it returns is called. A progress bar reports `{ progress, total,
message }` on every change, and a spinner `{ progress, message }` with a count of
its updates as the progress. A report is not output, so a quiet run still makes
one, and an observer that throws is skipped without failing the work. It is what
[`@ttylabs/mcp`](https://github.com/ttylabs/sigil/tree/main/packages/mcp) forwards to a client as MCP progress; `reportProgress()`
is the other half, for work of your own. A report is a `ProgressUpdate`,
`{ progress, total?, message? }`, and what hears one is a `ProgressObserver`,
`(update) => void`.

### `sigil/extensions`

Mounts another program as a command: a sigil app in this process, a Node script
or an executable as a child that owns the terminal. [Mounting another program as
a command](#mounting-another-program-as-a-command) has the rules; this is the
API an app or a tool reaches for.

```js
import {
  extensionPackageName,
  inspectExtension,
  installedExtensions,
  programKind,
  skippedExtensions,
} from '@ttylabs/sigil/extensions';

installedExtensions('/path/to/installed'); // { greeter: { path, desc? }, ... }, for `extensions`
skippedExtensions(state); // what a command left out, and why
inspectExtension('./tools/greeter'); // { kind: 'sigil', module, shared?, peer?, name, desc, path }
extensionPackageName('@acme/cli-auth'); // '@acme/cli-auth'; undefined for a path, a URL, `name@1.2.3`...
programKind('./scripts/lint.mjs'); // 'node'; 'executable', or undefined for a .cmd or .bat
```

`inspectExtension()` and `programKind()` are the rule that decides a kind, for an
installer that records one; the `ExtensionRecord` type is the record it writes.
`extensionPackageName()` says whether a declared value is a package name by the rule a mount
reads it with, which is how `sigil build` knows to look one up.
`inspectExtension()` throws an `ExtensionError`, a `CLIError` with the `code`
`extension-unusable`, when nothing at the path can be mounted; it is the error a
run fails with when argv names a broken extension.

**The types.** A value of `Schema.extensions` is an `ExtensionDeclaration`: a string -- a path
or a package name -- or `{ path, alias?, desc?, hidden? }`, and the key it is declared under
is what names the mount. `ExtensionKind` is `'sigil' | 'node' | 'executable'`, the `kind` of an
`ExtensionProgram` and of an `ExtensionRecord`; `programKind()` answers the two a file alone can be. `inspectExtension()` answers with
an `ExtensionProgram`, `{ kind, name, path, desc?, module?, program?, shared?, peer? }`: what a path is,
read off disk and never imported. `skippedExtensions()` lists `SkippedExtension`, `{ name,
path, alias?, reason }`, one for each extension a command declared and the tree did not get.
`ExtensionSource` is where an installed extension came from, as its record keeps it -- a
`type` of `'link'`, `'file'`, `'npm'`, `'url'` or `'git'` and what that type needs to fetch
it again.

```ts
import type { ExtensionDeclaration } from '@ttylabs/sigil/extensions';

const extensions: Record<string, ExtensionDeclaration> = {
  deploy: '@acme/deploy',
  lint: { path: './tools/lint.mjs', desc: 'Lint the project', alias: ['check'] },
};
```

### `sigil/which`

Resolves an executable name against `PATH`, the way the `which` command does.

```js
import { which, whichAll, whichAllSync, whichSync } from '@ttylabs/sigil/which';

await which('pnpm'); // '/opt/homebrew/bin/pnpm', or undefined
whichSync('pnpm'); // the same, without the await
await whichAll('node'); // every match, in PATH order
await which('./build.sh'); // a path resolves directly rather than searching
```

`undefined` rather than a throw, because the ordinary use is "is this
installed". On Windows the name is tried against each `PATHEXT` extension in
order, a name that already carries one is tried as-is first, and the working
directory is searched ahead of `PATH`. On POSIX a match has to be a file the
process may actually execute, so a directory of the right name is not one.

Pass `path`, `pathExt` or `cwd` to ask about somewhere other than the
environment.

`candidates(name, opts)` is the list both walks try, as a generator that never
touches the file system: every path that could be the answer, in the order to try
them, with `PATHEXT` and the quoted and relative `PATH` entries already applied. It
takes the same options and is what to read for the order itself -- a test can assert
on it with no file on disk -- or to run the first candidate that passes a test of
your own.

```js
import { candidates } from '@ttylabs/sigil/which';

[...candidates('pnpm', { path: '/a:/b' })]; // ['/a/pnpm', '/b/pnpm']
```

`processIsGone(pid)` asks the other question about a program, whether one that
was started has ended:

```js
import { processIsGone } from '@ttylabs/sigil/which';

processIsGone(child.pid); // true once there is no such process
```

It sends nothing: `process.kill(pid, 0)` answering `ESRCH` is `true`, and any
other answer, `EPERM` for somebody else's process included, is `false`. A
number the system has given out again reads as a process still running.

`which()`, `whichSync()`, `whichAll()` and `whichAllSync()` each take `WhichOptions`:
`{ cwd?, excludeCwd?, path?, pathExt? }`.

Pass `excludeCwd: true` when you are going to **run** what is found. Without it
the answer is what `cmd.exe` would run, and on Windows that looks in the working
directory first, so a `git.exe` in a repository the user cloned would be chosen.
It also skips every empty or relative `PATH` entry, on every platform. A name
that is a path, such as `./build`, still resolves against `cwd`.

`system32('tar.exe')` is where a program that ships with Windows is, for running
one without a lookup, and `comspec()` is `cmd.exe`'s path.

### `sigil/trash`

Moves a file or a directory to the trash, where the user can take it back.

```js
import { trash } from '@ttylabs/sigil/trash';

await trash('build/old.log'); // '/Users/me/.Trash/old.log': where it is now
await trash('notes'); // a directory goes whole; a link goes as a link
await trash('nope'); // throws: Could not move /…/nope to the trash: ENOENT: …
```

It never deletes. The item goes to the trash or stays where it was and the
promise rejects with a message that says why, which is the point of it: a delete
the user can undo is no use if it sometimes is not one. The message names the
whole path; its `cause` is the reason alone, for a screen that already shows the
name.

Each platform is reached with what it already has, so this adds no dependency.
On macOS it is `NSFileManager`, through `osascript`, so the item goes to the
trash of the volume it is on and a second `a.txt` is named the way Finder names
it. On Windows it is the Recycle Bin, through the shell's `IFileOperation` from
PowerShell, and an item the bin would not keep -- too large for it, or on a
network drive -- is refused, where Windows itself would delete it without
asking. The few lines of C# that reach the shell are compiled on the first call
and kept in the cache directory, sealed for the current user, so that a file another
user puts there is rebuilt rather than run. (A process running as you can still
seal one; that is not something a cache file can guard against.) Where security software refuses to load that compiled helper, it is compiled into a file and loaded from there on every call instead, which costs a second PowerShell start but still moves the item. Everywhere else it is the freedesktop.org trash, which
file managers on Linux read: `$XDG_DATA_HOME/Trash` for anything on the same
device as your home, and the trash at the top of the item's own mount for
anything on another, since a trash on another device would mean a copy. Where
that mount has no trash you may use, it throws.

The promise settles with the path the item has in the trash -- or with `''` on
Windows, in the rare case the shell recycles an item without handing back where
it went, so check before using it as a path.

That path and the one you handed over are what it takes to put the item back,
which is how an app offers an undo:

```js
import { listTrash, restoreFromTrash, trash } from '@ttylabs/sigil/trash';

const path = await trash('notes.txt');
await restoreFromTrash({ original: 'notes.txt', path }); // '/…/notes.txt': back where it was

await listTrash();
// [{ deleted: Date, original: '/home/me/old.log', path: '/home/me/.local/share/Trash/files/old.log' }, …]
```

`restoreFromTrash()` refuses while anything has the original path -- it never
writes over what is there now -- and the item stays in the trash; the error's
`cause` has the `code` `EEXIST`. The directory it goes back into is made if it
has gone. It takes the trash's own record of the item with it, and a path that
is not in a trash, beside such a record where the platform keeps one, is refused.

`listTrash()` is everything in the trash, newest first, as `TrashItem`s -- `{ original, path,
deleted? }`, where each item came from, where it is now and when, if the record says -- whichever
program put it there. `restoreFromTrash()` takes the `original` and `path` of one. On Linux it reads the
`.trashinfo` files of the home trash and of the trash at the top of each mount;
on Windows the `$I` records of each drive's Recycle Bin. On macOS it throws, and
says why: a program can read the Trash only with Full Disk Access, and even then
Finder keeps where each item came from in records of its own that are not read
here -- so restoring on macOS is an undo of what `trash()` just moved, which
needs neither.

### `sigil/extensions/install`

Installs an extension -- another CLI an app mounts as one of its own commands --
and gives the app the commands to let its users do it.

```js
import { installedExtensions } from '@ttylabs/sigil/extensions';
import {
  extensionsCommand,
  installExtension,
  linkExtension,
  uninstallExtension,
  upgradeExtension,
} from '@ttylabs/sigil/extensions/install';
import { data } from '@ttylabs/sigil/paths';

const dir = data('mycli', 'extensions');

await installExtension('@acme/deploy', { dir }); // from npm, always verified
await installExtension('@acme/deploy@^1', { dir }); // a version, a tag or a range
await installExtension('./deploy-1.4.0.tgz', { dir }); // a file, as a path or a file: URL
await installExtension('https://example.com/deploy.tgz', { dir, integrity: 'sha512-…' });
await installExtension('github:acme/deploy#v1.4.0', { dir }); // a git repository: GitHub's tarball, no git needed
await installExtension('git+ssh://git@git.example.com/acme/deploy.git', { dir }); // fetched with git
await linkExtension('./my-extension', { dir }); // a directory, used where it is
await upgradeExtension('deploy', { dir }); // { status: 'upgraded' | 'current' | 'skipped', ... }
await upgradeExtension('deploy', { dir, dryRun: true }); // 'would-upgrade' where it would be 'upgraded'
await uninstallExtension('deploy', { dir });

// `mycli extensions install | uninstall | list | link | upgrade`, mounted explicitly, and
// what is installed mounted beside them
await main({
  schema: {
    commands: { extensions: extensionsCommand({ dir }) },
    extensions: installedExtensions(dir),
  },
});
```

`installExtension(source, { dir, name?, integrity?, force?, registry? })` resolves to
`{ mount, record, dir }`: what it is mounted as, what was written, and where the
package is. A source is tried in this order: a drive letter or UNC path, then a
path starting `.`, `/` or `\`, or `~`, `~/` or `~\` (not `~user`, which is refused; `npm:~user --name word` installs a package of that name), a `file:` URL, or a name ending in
`.tgz` (a **directory** is linked in place and a **file** is extracted); an
`https://` URL, downloaded and extracted, redirects followed; a git repository
(`github:owner/repo`, a bare `owner/repo`, `git+https://`, `git+ssh://`,
`git@host:owner/repo.git`, each with an optional `#ref`; `git://` and `git+http://`
are refused, since nothing authenticates what they send); and anything else
is an npm package name with an optional `@version`, tag or range, which may
begin `npm:`. A bare `foo` is an npm name and never a relative directory --
`./foo` is how one is named, and a bare `owner/repo` is GitHub, so a
directory of that shape is written `./owner/repo`. Plain `http://` and an alias
(`name@npm:other`) are refused. An npm name is looked up in `registry` when
given, else `npm_config_@scope:registry`, else `@scope:registry` in a `.npmrc`, else
`npm_config_registry`, else `registry` in a `.npmrc`, else `https://registry.npmjs.org`. The project's, the user's and (when `NPM_CONFIG_GLOBALCONFIG` names one) the global `.npmrc` are the files read, for those two settings and `//host/path/:_authToken`; a token is sent as a bearer header to the address its key covers and never recorded, printed or forwarded across a redirect. The registry an npm package was resolved from is on its record as `source.registry`, and `list` shows it when it is not npm's. See [installing extensions](./docs/installing-extensions.md#private-registries).
`isRange(range)` and `satisfies(version, range)` are the semver subset a spec is read
with, exported for asking a version against a range.

**The flags.** `extensions install <source>` takes `--force`, `--integrity <sri>` and `--name <name>`, which are those options, and `--registry <url>`, which is `registry`: an https URL with no credentials or query, and it outranks `npm_config_registry` and a scope's `npm_config_@scope:registry`. It is also what the package manager is told to install the extension's **dependencies** from -- as `npm_config_registry` and `pnpm_config_registry` in its environment, whatever the source of the package, when it has dependencies to install -- and only when one was given: without it the manager reads its own configuration, which is how a registry from `npm_config_registry` or a `.npmrc` reaches it. A scope's own registry setting still decides that scope's dependencies where the manager reads one (npm does, from the environment).

**From git.** `github:` is GitHub's tarball and needs no `git`; every other address is fetched with `git`, never allowed to ask a question. The record's `version` is the full commit. A repository is installed **as committed** (nothing is built or run; its `dependencies` are installed as for any package), credentials in an address and `integrity` are refused, and a private repository is read with `GITHUB_TOKEN` (or `GH_TOKEN`) for `github:`, sent to `api.github.com` only and never recorded or shown, or goes over `git+https://` or `git+ssh://`. See [installing extensions](./docs/installing-extensions.md).

**Upgrading.** `upgradeExtension(mount, { dir })` -- `mycli extensions upgrade [names...]`, every installed extension when none is named -- installs the newest version the record's source has, in the same mount. An npm record resolves its spec again (`foo@^1` stays in 1.x), and a file, a URL and a git repository are fetched again, a branch or tag moving to the commit it names now. A record cannot be fetched again where it did not keep the address: a URL or git address whose query was redacted, a URL or file installed with an `integrity`, and a linked directory come back as `{ status: 'skipped', reason }`, and the command prints the reason. An npm record does not say which registry it came from, so an upgrade asks the registry the environment names now. An upgrade that fails leaves the installed version in place. `--dry-run` (`dryRun: true`) compares the version each source names now with the installed one and changes nothing -- nothing is installed, no lock is taken and no record is written. A registry and GitHub are not asked for the package; a git address is fetched into a scratch directory that is removed, a URL's archive is downloaded into memory and a file is read, because neither names its version unread, and each is then checked as the real upgrade checks it, so a package that has renamed itself or no longer mounts is `failed` and not `current`; a store that cannot be written to is a `failed` that names the directory -- and `--json` prints one array of `{ name, from, to, status, reason? }`, `status` being `upgraded` (`would-upgrade` under `--dry-run`), `current`, `skipped` or `failed`.

**Verified.** An npm install is checked against the registry's `dist.integrity`
every time. An https URL is checked when `integrity` is given, and otherwise is
installed with nothing verified -- the `extensions install` command warns on
stderr, and the record has no `source.integrity`. The digest is checked before
the archive is read.

**The archive.** It is read by a tar reader of the package's own, which refuses a
symbolic link, a hard link, a device, an absolute path, a `..`, a backslash, a
`:` in a name and a name Windows will not write, **before** anything is written
to disk. Install scripts are never run unless `allowScripts` is set.

**Dependencies.** A package whose `dependencies` are not already inside it has
them installed by a package manager found on `PATH` -- npm, then pnpm, bun,
Yarn 1 (Yarn 2 and later is refused) -- run in the extension's own directory, for production dependencies only
and with install scripts off, so each extension keeps a `node_modules` of its
own. None on `PATH` is an error that names npm. Your `.npmrc` and registry
settings are the manager's to read, except a `--registry` you gave. A dependency it installed that declares an install script
or a `binding.gyp` is named in `warnings` on what `installExtension()` returns,
because it was not built and the extension may not load. `allowScripts: true` (the
command's `--allow-scripts`) runs them: the package manager is run twice, the first
time with scripts off, then `onScripts(packages)` is told which packages declare one --
that is where the line naming them is written -- and then it installs again with scripts
on, over an `ignore-scripts` of the user's own for npm, pnpm, bun and
Yarn 1, and for npm over its own install-script policy (`allow-scripts`,
`strict-allow-scripts`) as well: every dependency's script runs. `onScripts`'s second argument says,
when the scan of the installed packages was cut short, what it did not read. A package
whose tree holds a git or URL dependency is refused `allowScripts`: its `prepare` runs
and cannot be named first. `progress: true` draws a spinner on stderr while it installs, when stderr is a
terminal, and nothing otherwise. A built extension
(`sigil build`) has no dependencies and runs nothing.

**On disk**, under `dir`: `<mount>/extension.json` is the record and
`<mount>/<version>/` is one complete install. There is no shared index, so two
installs never write one file. An upgrade extracts beside the old version,
rewrites the record atomically, then deletes the old version; one that cannot be
deleted -- Windows, an executable still running -- is swept by the next install of
that name. The mount name is the package's name with its scope removed, unless
`name` gives one; a name held by a **different** package is refused unless
`force` is set, and the same package is an upgrade. A package from npm has to call itself
by the name it was asked for in its `package.json`, or it is refused. A URL, a git repository,
a file and a link have no second name to compare, so what one replaced is reported instead:
`replaced` on the result, the record that was there, which the commands print.

**The types.** `installExtension()` takes `InstallOptions`, the
`{ dir, name?, integrity?, force?, registry?, allowScripts?, onScripts?, progress?, cwd? }` above,
and resolves, as `linkExtension()` does, to an `InstalledExtension`, `{ mount, record, dir, replaced?, warnings? }`.
`upgradeExtension()` takes `UpgradeOptions`, `{ dir, dryRun? }`, and resolves to an
`UpgradedExtension`, which is told apart by its `status`: `'current'`, `'skipped'`,
`'would-upgrade'` or `'upgraded'`, each with the `mount` and the fields that status has -- `version` for
`'current'`, a `reason` for a skip, `from` and `to` for `'would-upgrade'`, and `from` and the
`installed` extension for `'upgraded'`. The download helpers have theirs. A `RedirectPolicy`
is `'error'`, `'follow'` or `'manual'`, and `timedFetch(url, options)` takes
`TimedFetchOptions`, `{ redirect, timeout, headers?, bearer? }`. An `Integrity` is the
`{ algorithm, hex }` that `parseIntegrity()` reads out of an SRI string and `matchesIntegrity()`
checks bytes against, where the `IntegrityAlgorithm` is `'sha512'`, `'sha384'` or `'sha256'`.

The path that **mounts** what this writes -- `@ttylabs/sigil/extensions` -- never
imports this one, so an app that only mounts loads no fetch, no tar reader and no
zlib. The functions load the installer when they are first called.

The download helpers the installer and `sigil package` share are exported with it:
`timedFetch()` (https only, with a deadline and a redirect policy),
`parseIntegrity()`, `digestOf()`, `matchesIntegrity()`, `formatIntegrity()`,
`readBody()` and `redactUrl()`, which takes the userinfo, query and fragment out of
an address so that it can be printed. `INTEGRITY_ALGORITHMS` is the hash functions a
subresource-integrity string may name, `sha512`, `sha384` and `sha256`, strongest first:
`parseIntegrity()` reads the strongest one a string carries, and takes a narrower list as
its second argument for a caller that accepts fewer. `removeScratch()` is exported for the same reason: it
removes a directory a tool made for itself, retries what a busy file system refuses, and never
throws, so a `finally` that calls it cannot replace the error it is unwinding. It returns whether
that removal threw, so a caller can tell a refusal from a directory that is there again because
something else put it back. `{ retry: false }` tries the removal once, for a directory the caller
has just been refused and has reason to think is still held: on Windows a refusal that is retried
costs about two seconds on node 24 and later, and up to six on node 22 for a file in use. Use it only where something else reclaims what it could not remove.

### `sigil/coerce`

Turns a string into a value of a declared data type, the way the parser does.

```js
import {
  choiceToken,
  daysInMonth,
  envValue,
  sameValue,
  transformValue,
} from '@ttylabs/sigil/coerce';

transformValue('8080', 'int'); // 8080
transformValue('yes', 'bool'); // true
transformValue('2024-06-15', 'date'); // a Date
transformValue('eight', 'int'); // throws: Invalid integer: eight
daysInMonth(2024, 2); // 29
envValue({ PORT: '', APP_PORT: '80' }, ['PORT', 'APP_PORT']); // '80': the first set and not empty
sameValue(new Date(0), new Date(0)); // true: what `choices` is compared with
choiceToken({ a: 1 }, 'json'); // '{"a":1}': what a choice is typed as
```

`sameValue()` is how the parser compares a value with `choices`: a `Date` by its
time, a plain object or an array by what is in it, anything else by identity (with
`NaN` equal to itself and `0` to `-0`). `choiceToken(choice, type)` is how a
declared choice is spelled on a command line: a `Date` as its ISO string and a
`json` choice as JSON.

`transformValue()` is the function behind `--port 8080`, so whatever it accepts is what the
command line accepts, and the sentence it throws is the parser's. That is what
`number()`, `date()` and the command palette rely on, and why `sigil add` can
copy them into an app: an ejected prompt asks the same function the parser does,
rather than carrying a second opinion of what a date is. It is a subpath and not
a name on the root so that a command which only answers `--version` never loads it.

Its second argument is an `OptionDataType`, which `@ttylabs/sigil` exports, so a
check of your own can take any type an option declares:

```ts
import type { OptionDataType } from '@ttylabs/sigil';
import { transformValue } from '@ttylabs/sigil/coerce';

/** Why an answer would be refused, or nothing when the parser takes it. */
function refusal(value: string, type: OptionDataType): string | undefined {
  try {
    transformValue(value, type);
  } catch (error) {
    return (error as Error).message;
  }
}

refusal('8080', 'int'); // undefined
refusal('eight', 'int'); // 'Invalid integer: eight'
```

`daysInMonth(year, month)` is how many days a month has -- the last day of it, for
a `month` of 1 to 12 and the full four-digit `year`. It is the Gregorian rule
written out, proleptic, and it is **not** read off a `Date`: `Date.UTC` maps a
year of 0 to 99 onto 1900 to 1999, which counted February of year 0, a leap year,
with 1900's 28 days. It is what the parser checks a `date` against (`2024-02-30`
is refused rather than read as March 1st), and it is exported so that a `date`
prompt of your own, which steps a day against the month it is in, agrees with the
parser about how long that month is.

### `sigil/suggest`

The parser's "did you mean" rule: the nearest candidate to what was typed, or
nothing.

```js
import { distance, nearMiss } from '@ttylabs/sigil/suggest';

const asTyped = (s) => s;

nearMiss('buidl', ['build', 'check', 'new'], asTyped); // 'build'
nearMiss('chek', ['check', 'cheek'], asTyped); // undefined: a tie is no answer
nearMiss('xyz', ['build', 'check', 'new'], asTyped); // undefined: nothing is close
distance('build', 'buidl'); // 1, since a swap of two neighbours is one slip
```

It is what `Unknown command "buidl"` uses to suggest `build`. This subpath is the
edit-distance half of the parser's rule: the parser also suggests a command the
typed text abbreviates (`bld` for `build`), which is not here. A candidate counts
as near if it is at most one slip per three characters of the shorter string
away, measured by Damerau-Levenshtein distance, and shares at least something
with what was typed. When two candidates are equally near there is no
suggestion, because a wrong suggestion sends the reader somewhere. The third
argument is a `SuggestKey`, `(candidate) => string`, and says what each side is compared as;
the parser strips an option's leading dashes with it. Case is folded on both sides.

It imports nothing from Node, so it also runs in a browser: the sigil website
suggests the nearest page on its 404 with it.

### `sigil/png`

Reads and writes PNG files, with nothing beyond `node:zlib`.

```js
import { decodePng, encodePng } from '@ttylabs/sigil/png';
import { readFileSync, writeFileSync } from 'node:fs';

const image = decodePng(readFileSync('logo.png'));
image.width; // 32
image.height; // 32
image.data; // Uint8Array of width * height * 4: R, G, B, A for each pixel, row by row

writeFileSync('copy.png', encodePng(image));
```

Both directions use one shape, `{ width, height, data }`, which is the `RgbaImage` type, where
`data` is 8-bit RGBA with straight alpha. `decodePng()` takes the file's bytes and `encodePng()`
returns a `Uint8Array`; both are synchronous. Pixel `(x, y)` starts at byte `(y * width + x) * 4`.
Raw RGBA is also how any other format gets in: if you have a JPEG, decode it
with something else and pass the pixels to `encodePng()`.

`assertRgbaImage(image, { name, min })` is the check both use on that shape, and
throws a `TypeError` that says what is wrong: a width or height that is not a
whole number from `min` (0 unless given) to 2^31-1, `data` that is not a
`Uint8Array` or a `Uint8ClampedArray`, or `data` that is not exactly
`width * height * 4` bytes. Its second argument is `AssertRgbaImageOptions`, `{ name?, min? }`,
and `name` opens the message, so a function taking
pixels can check them in its own words:

```js
import { assertRgbaImage } from '@ttylabs/sigil/png';

assertRgbaImage(pixels, { name: 'drawLogo()' });
// TypeError: drawLogo() expects 64 bytes of data for 4x4 RGBA, got 60
```

`decodePng()` reads every colour type at every bit depth (1, 2, 4, 8 and 16),
palettes and `tRNS` transparency, all five scanline filters, and Adam7
interlacing. The output is always 8-bit RGBA. A 16-bit sample is rounded to the
nearest 8-bit value, a low-depth greyscale sample is scaled up to the full
range, and alpha is 255 wherever the file has none. Gamma, colour profiles and
text are ancillary chunks, so they are skipped: the samples come back as
stored.

A file it cannot read in full throws an `Error` that says why, such as
`Corrupt PNG: the CRC of the IDAT chunk does not match its data`, and you never
get part of an image. The size in IHDR caps how much the image data may
inflate to, so a small file cannot claim an image that fills the machine's
memory. An image larger than `maxPixels` is refused before any work is done.
The default is `MAX_PIXELS`, 2^26 pixels, an 8192 by 8192 image. That takes a
4K or 8K screenshot and a 48-megapixel photo, and refuses a 100-megapixel one.
Decoding holds about 8 bytes a pixel, and 12 for a 16-bit RGBA file, so an image
at the default holds about 512 MiB, or 768 MiB. Pass a lower limit for a
file you did not write:

```js
decodePng(bytes, { maxPixels: 4096 * 4096 });
```

That object is `DecodePngOptions`, and `maxPixels` is the one option it has.
`image()` and `imageView()` take it too.

`encodePng()` writes a palette when the image has 256 colours or fewer, using
the smallest bit depth that fits, with a `tRNS` chunk when any of those colours
has alpha. Otherwise it writes RGB, or RGBA when any pixel has alpha below 255.
A terminal screenshot drawn without anti-aliasing nearly always fits a palette,
and the file comes out much smaller. A truecolour row gets whichever filter
gives the smallest sum of absolute values. A palette image is compressed both
filtered and unfiltered, and the smaller result is kept. The encoder writes no
timestamp and no ancillary chunks, so the same pixels always give the same
bytes. That means a screenshot can be committed and diffed.

### `sigil/vt`

A terminal emulator, with nothing but Node's own modules: the bytes a program
wrote go in, a grid of cells comes out. It is what `TerminalView` draws.

```js
import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';

const vt = createEmulator({ cols: 80, rows: 24, scrollback: 1000 });
const child = spawnInEmulator(vt, 'ls', ['--color=always']);
await child.exited;
vt.text(); // ['bin  lib  src', '', ...]: one string per row, trailing blanks cut
vt.line(0).fg; // each cell's colour, with `bg`, `attrs`, `link` and `chars` beside it
vt.cursor; // { x, y, visible, shape, blink }
```

`createEmulator(options)` returns an `Emulator`, and `new Emulator(options)` is the same
call. The class is exported so that a function can name what it takes -- `@ttylabs/pty`'s
`spawnInEmulator()` is handed one -- and so that a check can ask `instanceof Emulator`.
`vt.line(y)` is one row of the grid, with a `chars`, `fg`, `bg`, `attrs` and `link` entry
for each column; its type is exported as `Line` so a function can take one, but the class is
the emulator's own and is not, since writing to a row from outside is `write()`'s job.

**What it understands.** VT100's cursor movement, erases, scroll regions, tab
stops, insert and delete, and the DEC line-drawing set; xterm's colours -- the
sixteen, the 256-colour cube and 24-bit, in the semicolon and the colon form --
with bold, dim, italic, underline, inverse, hidden, strikethrough and overline;
the alternate screen; the cursor and the keypad modes; bracketed paste; focus
and mouse reporting; alternate scroll (mode 1007, on until the program turns it off, as
`vt.modes.alternateScroll`); synchronized output (mode 2026, as `vt.modes.syncOutput`, with
`vt.syncFrames` counting the frames begun); the Kitty keyboard protocol's query, push, pop
and set (as `vt.modes.keyboard`); the cursor's shape; `OSC 0` and `OSC 2` titles and `OSC 8`
hyperlinks. Anything else is dropped, as a terminal drops what it does not know:
it is never printed. `OSC 52`, which would let a program write your clipboard, is
among what is dropped.

**It answers what a program asks it**, which an editor does before it draws: a
cursor position report, the device attributes, the text area size and whether a mode
is set (DECRQM) come back on the `reply` event, and `spawnInEmulator()` writes them to the child.

```js
vt.on('reply', (data) => child.write(data));
vt.on('title', (title) => setTitle(title)); // control and format characters are gone
vt.on('bell', ringBell);
vt.on('change', repaint); // once per write, however much it changed
```

A listener that throws does not leave the emulator half way through anything: the
other listeners are called, the rest of the chunk is applied, and then `write()` (or
`reset()`, `resize()` or `clearScrollback()`) throws what the first one threw. Anything
thrown after it in the same call is dropped. Under `spawnInEmulator()` the caller of
`write()` is the spawn, so the error goes to its `onError` option:

```js
const child = spawnInEmulator(vt, 'npm', ['test'], {
  onError: (error) => log(error),
});
```

Without `onError` it is an uncaught exception. Either way the child's output goes on being
read and shown, and `exited` still resolves. An `onError` that throws is written to stderr,
with what it was given, and sets the exit code. Code that feeds an emulator from a source of
its own gets the same from `writeFromChild(vt, data, onError)`, and a function other than an
emulator's `write()` from `deliverFromChild(receive, data, onError, 'Error in my source')`.

**Bytes or text.** `write()` takes either. Bytes are decoded as UTF-8 with a
decoder that keeps a character split across two reads, which is the way a pipe
delivers one; a string is taken as it is. Wide characters take two columns, and a
combining mark, a variation selector, an emoji joined with U+200D and a flag are
one cell. Nothing reflows when the screen is resized: a line is cut or padded,
rows a shrink pushes off the top go to the history, and a grow takes them back.

**The history** is rows scrolled off the top of the main screen, a bounded
`scrollback` of them (1000 by default, `0` for none). `vt.line(-1)` is the one
that left most recently and `vt.scrollbackLength` how many there are, and `vt.scrolled` how many rows have ever
moved into it, which keeps counting once it is full. The
alternate screen has none, and lines a program deletes from the middle of the
screen are not history.

**What to write to the program** is the other half: `encodeKey(key, vt.modes)`,
`encodePaste(text, vt.modes)`, `encodeMouse(report, vt.modes)` and
`encodeFocus(focused)` return the bytes a terminal would send, for the cursor,
keypad, bracketed-paste and mouse modes the program has switched on. A program that pushed
Kitty keyboard flags is sent Shift-Enter, Escape and Ctrl or Alt over a character as
`CSI code ; modifiers u`; one that did not is sent the legacy bytes, and a key in a protocol
it never asked for -- Super-A, a key release, the keypad's Insert -- is sent nothing.
The extra mouse buttons, `extra1` to `extra4`, are sent only where the report can hold them:
in the SGR or UTF-8 form, and not under X10 tracking.

**`spawnInEmulator()` runs the program over pipes**, because Node has no
pseudo-terminal. A bare name is looked up on the child's `PATH` and never in its
working directory, which Windows would otherwise look in first; a name that is a path, such as
`./build`, is run as it is, and with `shell: true` the shell does the looking. The child sees `isTTY` as false, so a shell, an editor or `top`
will usually refuse to draw; it suits programs that draw anyway, which is most
build and test tools given `FORCE_COLOR`, and the environment it sets asks for
that (`TERM`, `COLORTERM`, `FORCE_COLOR`, `COLUMNS`, `LINES`). `kill()` sends
`SIGHUP` to the child's whole process group on a POSIX platform (on Windows it ends the child alone), `exited` resolves once its pipes have
been quiet for a moment after it exits even if a grandchild still holds them, `shell: true`
runs a command line through the platform's shell (which is what `npm` needs on Windows),
and `resize()` can only send `SIGWINCH`: there is no terminal to tell
the size to. [`@ttylabs/pty`](https://github.com/ttylabs/sigil/tree/main/packages/pty) gives a child a real one, and its own
`spawnInEmulator()` matches the same four methods. On a POSIX platform the child leads a process group and a session of its own, so it's
not sent the host's Ctrl-C or a hung-up terminal by the kernel and has no controlling terminal;
instead the host hangs up every child it still holds when it exits or is sent `SIGINT`,
`SIGTERM` or `SIGHUP`. A host killed with `SIGKILL` leaves them running.

#### The types

- `EmulatorOptions` is what `createEmulator()` takes: `cols`, `rows`, and how much `scrollback` to
  keep.
- `EmulatorCursor` is `vt.cursor`, `{ x, y, visible, shape, blink }`, and `CursorShape` is the
  `'block'`, `'underline'` or `'bar'` a program asked for.
- `EmulatorModes` is `vt.modes`, what the program has switched on, which is what decides how keys
  and the mouse are sent: `appCursor`, `appKeypad`, `bracketedPaste`, `focusEvents`,
  `alternateScroll`, `lineFeedNewLine`, `reverseVideo`, `syncOutput`, `keyboard` (the Kitty
  keyboard protocol's flags in effect), `mouse` and `mouseEncoding`. `MouseTracking` is which
  events the program asked to be told about -- `'none'`, `'x10'`, `'normal'`, `'button'` or
  `'any'` -- and `MouseEncoding` is how a report is written: `'x10'`, `'utf8'` or `'sgr'`.
- `EmulatorEvents` is what `vt.on()` listens for, with what each is called: `bell`, `change`,
  `reply(data)` and `title(title)`. `title` is also sent with `''` when a full reset clears a title.
- `KeyModes` is the part of the modes `encodeKey()` reads, `appCursor` and an optional `keyboard`:
  `vt.modes` fits it, and so does a literal. `MouseReport` is what `encodeMouse()` takes, a pointer
  event for the child in the terminal's own cells: `kind` (`'press'`, `'release'`, `'move'` or
  `'wheel'`), `x` and `y`, and the optional `button`, `wheel` direction and `ctrl`, `meta` and
  `shift` modifiers.
- `SpawnInEmulatorOptions` is the fourth argument of `spawnInEmulator()`: `cwd`, `env`,
  `shell`, whether the command is a line for the platform's shell, and `onError`, what to call
  with what an emulator listener threw. It returns an `EmulatorChild`,
  `{ process, exited, kill(), resize(cols, rows), write(data) }`: the `kill()`, `resize()`,
  `write()` and `exited` that a pty gives too, plus the `process` itself. `exited` resolves with a `ChildExit`, `{ code, signal }`, one of which is `null`.

### `sigil/updates`

Checks for a newer version in a spawned worker, so the check never blocks the
CLI.

```js
import { check } from '@ttylabs/sigil/updates';

const { current, latest } = await check({
  packageName: 'mycli',
  packageVersion: '1.2.3',
  cacheDir: cache('mycli'),
  // wait: true,          // await the worker instead of firing and forgetting
  // checkInterval: 864e5,
  // distTag: 'latest',
});
```

By default it returns immediately with whatever the cache already had and lets
the worker refresh it for next time. `checkInterval` is one day (in milliseconds) and
`timeout` is 5000 ms unless you say otherwise, `force: true` asks again whatever the cache
holds, and with no `cacheDir` nothing is kept between runs. `latest` is `undefined` when
nothing is known yet: the first run, or a check that failed.

**The types.** `check()` takes `CheckOptions`, among them `packageName`, `packageVersion`, `cacheDir`,
`checkInterval`, `distTag`, `checker`, `force`, `linger`, `wait`, `timeout` and `registryURL`. A
checker is an `UpdateChecker`, `{ type, url, path, headers?, prefix? }`: where to look and how to read
the answer out of it, as plain data, because the worker is handed it through its environment.
The three builders each take their own options -- `NpmCheckerOptions`
(`{ packageName, distTag?, registryURL? }`), `GithubCheckerOptions` (`{ repo, prefix?, apiURL? }`) and
`CustomCheckerOptions` (`{ url, path, headers?, prefix? }`) -- and each returns an `UpdateChecker`.
`Schema.updateCheck` takes `true`, a checker, or `UpdateCheckOptions`: the `cacheDir`, `checkInterval`,
`checker`, `distTag`, `linger`, `packageName`, `registryURL` and `timeout` of `CheckOptions`, all
optional, and a `message`.

#### Turning it on for the whole app

Calling `check()` yourself is the mechanism. Most apps want the policy, and it
is one line on the schema:

```js
export default {
  name: 'mycli',
  version: '1.2.3',
  updateCheck: true,
  commands: './commands',
};
```

`main()` starts the check when a command begins and, once the command has
succeeded, prints one line to stderr if the last look found something newer:

```
A new version of mycli is available: 1.2.3 → 1.3.0
```

The first run says nothing, because nothing is cached yet; the next one does.
It is quiet in every case where there is nobody to tell, and **nothing is
fetched** in those cases either: stderr is not a terminal, `--quiet` or a
`--format` was asked for, `CI` is set, or `NO_UPDATE_NOTIFIER` is. It also says
nothing after `--help`, `--version`, a parse error, or a command that failed or
set a failing exit code.

Pass an object when `true` is not enough. It takes everything `check()` does,
less the version, which the schema supplies, plus `message`:

```js
updateCheck: {
  packageName: '@acme/mycli',   // when the npm package is not named for the program
  message: ({ name, current, latest }) => `${name} ${latest} is out: brew upgrade ${name}`,
},
```

When where to look is the only thing to say, give the checker on its own. This
is `{ checker }` written shorter, and it is the usual shape for a binary:

```js
import { githubChecker } from '@ttylabs/sigil/updates';

export default {
  name: 'mycli',
  version: '1.2.3',
  updateCheck: githubChecker({ repo: 'acme/mycli' }),
  commands: './commands',
};
```

The default text says a newer version exists and not how to get it, because
sigil cannot know: an npm package, a downloaded binary and a Homebrew formula
are each updated differently. `message` is how an app that knows says so; return
an empty string to print nothing. "Newer" is semver order, so a build ahead of
the published one — a release candidate, a checkout of `main` — is never told it
is out of date. A version that is not semver is never called newer; write a
`message` for those.

#### What it checks

An app that is installed — from npm, run by a runtime you have — asks npm
about `packageName`, which needs no configuration. A **single-file executable**
built by `sigil package` has no default: npm is the right answer for something
somebody installed and a guess for a binary somebody downloaded, which may well
not be published anywhere. So a binary checks nothing until you say what to
check, and `sigil package` refuses to build one that imports this module and
has not.

Say it in the schema, where it sits beside the `updateCheck` that switches the
check on -- `updateCheck: githubChecker({ repo: 'acme/mycli' })` -- and
`sigil package` needs nothing more, because the app has said where to look.

Or say it in `sigil.json`, where the build bakes it into what it emits and your
`check()` call stays the same:

```jsonc
{
  "updateCheck": { "type": "github", "repo": "acme/mycli" },
}
```

| `type`     | what it asks                  | fields                           |
| ---------- | ----------------------------- | -------------------------------- |
| `"npm"`    | a registry's dist-tags        | `package`, `distTag`, `registry` |
| `"github"` | a repository's latest release | `repo`, `prefix`                 |
| `"custom"` | any URL returning JSON        | `url`, `path`                    |
| `"none"`   | nothing                       | —                                |

`prefix` defaults to `v` and is stripped off the release tag, because `v1.2.3`
against an app version of `1.2.3` would report an update forever. `path` is the
sequence of keys the version sits under in the response, as a list rather than
a dotted string so a key may contain a dot. A `repo` is `owner/name` and each
half has to be a name GitHub allows -- letters, digits and `-` and `_` in the
owner, and those plus `.` in the name, never `.` or `..` alone -- so a repo with
a space or a newline in it is refused rather than asked about.

`registry`, and `apiURL` on `githubChecker()` -- the root of a GitHub Enterprise
host, which `sigil.json` cannot set -- are each an absolute `https://` URL, with a
path if the host has one (`https://github.example.com/api/v3`) and no
credentials, query or fragment. Anything else, `http://` included, is refused
when the checker is built: the worker only fetches over `https`, so a root it
could not use would be a check that fails where nothing reports it.

A `custom` check's `url` is held to the same rule where it is built, with one
difference: it is the request itself rather than a root something is joined to,
so it **may carry a query** -- `https://h/api/latest?channel=stable` -- and it
is used as the parser wrote it -- a host is lower-cased and a dot segment
resolved -- with its trailing slash kept. It is still an absolute `https://`
URL with a host, with no whitespace or control character, no credentials and no
fragment (which no request carries), and `path` is a non-empty list of non-empty
strings. A declaration that breaks any of that fails `sigil check`, `sigil build`
and `sigil package` naming `updateCheck.url`, instead of producing an app whose
check fails in the background where nothing reports it. `customChecker()` is the
same builder for code:

```js
import { check, customChecker } from '@ttylabs/sigil/updates';

await check({
  packageName: 'mycli',
  packageVersion: VERSION,
  checker: customChecker({
    url: 'https://downloads.acme.example/mycli/latest.json?channel=stable',
    path: ['stable', 'version'],
  }),
});
```

It throws a `TypeError` for a `url` or a `path` that is not what that says. A
plain `{ type: 'custom', url, path }` object is still a checker, and `check()`
refuses it where it is handed over for what could never have worked: a `url`
that is not an `https://` URL with a host, a header name or value that
`https.get()` would refuse to send, a `path` with nothing in it -- and a `url`
with credentials in it, which would work and is refused anyway, since a token
belongs in a header. The message never quotes a header value or the credentials.
`customChecker()` is stricter and is how to have the rest refused too: a
fragment, whitespace in the `url`, an empty key in `path`, a `prefix` of `''` or
one starting with whitespace, and a control character in a header value. For a
schema's `updateCheck` the refusal is logged and not shown when the app runs,
since an update check never fails the command; `sigil check`, `sigil build` and
`sigil package` ask the same question of a checker the schema writes out as an
object literal and fail with the same message, and `DEBUG=sigil:updates` shows
one they cannot read, such as a checker held in a variable or a schema defined outside the entry module. `checkedChecker()`
is exported for a tool that wants to ask it itself.

A redirect is not followed. A check whose URL answers with one has failed, so
point the checker at the address that answers: a `custom` URL that redirects, as
a GitHub release asset's does, is not one that works. `check()` with
`wait: true` rejects, naming the status. The automatic check shows no error and,
as for any other failure, goes on reporting what the last successful check
found, if anything.

An endpoint that wants a header, or answers `v1.2.3` where the app's version is
`1.2.3`, says so with `headers` and `prefix`:

```js
customChecker({
  url: 'https://downloads.acme.example/mycli/latest.json',
  path: ['stable', 'version'],
  headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  prefix: 'v',
});
```

`headers` is a plain object of header names to string values. A name has to be
an HTTP token and a value may hold a tab, printable ASCII and Latin-1 letters
and nothing else -- no control character, so no carriage return or line feed to
forge a header, and nothing past U+00FF, which Node refuses to send -- so either
throws a `TypeError` when the checker is built, instead of failing in
the background where nothing reports it. The message names the header and
**never quotes its value**, since a value is often a credential. `prefix` is a
non-empty string, stripped off the version when the answer starts with it; leave
it out to strip nothing. `sigil.json`'s `custom` check takes `prefix` but not
`headers`: that file is committed, so a header belongs in code, passed as
`checker`. The headers reach the background worker through its environment,
so they are visible to anything that can read that process's environment, as
the rest of what a check is told is.

A refusal of an endpoint's `url` shows its query by parameter **name**, with the
value hidden -- `https://h/latest json?channel=***&token=***` -- so you can see
which query you wrote and nothing a token could be in. A parameter with no `=`,
or a name that is not a short plain identifier, is shown as `***`. The root URLs of
`npmChecker()` and `githubChecker()` may not carry a query, and a refusal of one
hides everything from the `?`.

Or pass one in code, which beats whatever is baked in:

```js
import { check, githubChecker } from '@ttylabs/sigil/updates';

await check({
  packageName: 'mycli',
  packageVersion: VERSION,
  checker: githubChecker({ repo: 'acme/mycli' }),
});
```

`npmChecker()` is the same shape for a registry. It is what an installed app
uses when nothing is said, so you reach for it to change something about that
default — follow a prerelease tag, or ask a private registry — or to give a
binary an npm answer on purpose:

```js
import { check, npmChecker } from '@ttylabs/sigil/updates';

await check({
  packageName: '@acme/mycli',
  packageVersion: VERSION,
  checker: npmChecker({
    packageName: '@acme/mycli',
    distTag: 'next', // defaults to `latest`
    registryURL: 'https://npm.acme.example', // defaults to npm's
  }),
});
```

To word the notice yourself, put the checker in the options object beside
`message`. A checker given on its own has nowhere to carry one:

```js
import { npmChecker } from '@ttylabs/sigil/updates';

export default {
  name: 'mycli',
  version: '1.2.3',
  updateCheck: {
    checker: npmChecker({ packageName: '@acme/mycli', distTag: 'next' }),
    message: ({ name, current, latest }) =>
      `${name} ${latest} is out (you have ${current}). Run: npm i -g @acme/mycli@next`,
  },
  commands: './commands',
};
```

A schema written as a bare `export default { ... }` has no type for `message`'s
parameter to come from, so under `strict` it is an implicit `any` and `tsc`
(and so `sigil build`) refuses it. End the literal with `satisfies Schema`
(`import type { Schema } from '@ttylabs/sigil'`), or annotate the parameter with
`UpdateNotice` from `@ttylabs/sigil/updates`.

`message` is the same whichever checker is behind it. It is given the program's
`name` and the `current` and `latest` versions, and what it returns is written to
stderr after a blank line. An empty string or `undefined` prints nothing, which is
also how to skip the notice for a version you do not want to announce. It is only
for the automatic check; with `check()` you get `latest` back and word it
yourself.

The checker alone can also live in `sigil.json`, where the build bakes it in (a
`message` is a function, so it stays in the schema):

```jsonc
{
  "updateCheck": {
    "type": "npm",
    "package": "@acme/mycli",
    "distTag": "next",
    "registry": "https://npm.acme.example",
  },
}
```

`npmChecker()`, `githubChecker()`, `customChecker()` and a plain `{ type, url, path, headers,
prefix }` object are all a checker is — data, not a function, because the
ordinary path hands it to another process.

#### When a cache is fresh

The cache is answered from for `checkInterval` after it was written, and a cache
whose stamp is more than a minute **ahead** of the clock is stale too: one
written while the clock was wrong would otherwise go unchecked until real time
caught up with it. A stamp that is not a finite number is stale as well.

`isFreshStamp(ts, maxAge, now?)` is that rule, exported for an app that keeps a
stamped cache of its own. `sigil package` uses it for its runtime listings.

```js
import { isFreshStamp } from '@ttylabs/sigil/updates';

const held = JSON.parse(readFileSync(file, 'utf-8'));
if (!isFreshStamp(held.ts, 86_400_000)) {
  // refetch
}
```

#### In a compiled binary

There is no runtime to spawn, so the check runs in the app's own process and
cannot outlive it. By default its socket is unreffed, so it costs the run
nothing and finishes only if the app does not exit first — which a fast CLI
will not. Two options say that is not good enough:

- `linger: true` keeps the process alive until the check settles, after the
  CLI's own work is done.
- `wait: true` awaits it at the call, so `latest` is fresh on the run that
  fetched.

Both cost up to `timeout` on the one run per `checkInterval` where the check
actually fires, and neither does anything outside a binary — a spawned worker
already outlives the CLI.

`compiledHost()` is how the check knows, exported for an app that starts a
process of its own. Inside a binary `process.execPath` is the app itself, so
spawning it runs the CLI again rather than a runtime:

```js
import { compiledHost } from '@ttylabs/sigil/updates';
import { spawn } from 'node:child_process';

if (await compiledHost()) {
  // no runtime to start: do the work in this process
} else {
  const child = spawn(process.execPath, ['-e', script], { detached: true, stdio: 'ignore' });
  // a runtime that will not start is an `error` event, and an unhandled one
  // crashes the app after its command has already succeeded
  child.on('error', () => {});
  child.unref();
}
```

It asks the build first, which bakes the answer into what `sigil package`
produces, and then probes the runtime for a binary something else compiled:
`node:sea`'s `isSea()` on Node and `Bun.main` on Bun. It never throws. The
[telemetry guide](docs/telemetry.md#in-a-single-binary) uses it to decide how
to send.

This matters for `updateCheck: true`: **a binary whose commands finish in
milliseconds needs `linger: true`**, or the fetch never completes and no notice
ever appears. Measured on a packaged Bun binary, the default left the cache
empty after every run; `linger: true` cost about 0.4 s on the one run that
looked and nothing on the rest.

---

## License

MIT
