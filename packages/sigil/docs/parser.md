# Parser

The parser is a multi-pass, hierarchical argument parser. It resolves commands,
subcommands, options, flags, and positional arguments from a declarative schema.

```js
import { main } from '@ttylabs/sigil';

await main({
  argv: process.argv.slice(2),
  schema: {
    options: {
      '-v, --verbose': 'Print more output',
      '--no-color': 'Disable colored output',
    },
    commands: {
      build: {
        options: { '--target <name>': { choices: ['esm', 'cjs'] } },
        args: ['<entry>', '[rest...]'],
        run({ argv }) {
          // argv.target, argv.entry, argv.rest, argv.verbose, argv.color
        },
      },
    },
  },
});
```

`main()` is the one entry point: it parses argv against the schema, runs the command
that matched and resolves with a `RunResult`: `{ ok: true, value }` with the command's
own return value (`undefined` when it returned nothing, or when no command ran, as for
`--help` and `--version`), or `{ ok: false, error }` after it handled an error. The
[parse state](#parse-state) is not part of it. `parse()`, named throughout this page, is the phase of `main()`
that does the parsing; it is not exported, so everything below is written against
`main()`.

## How resolution works

Two rules govern lookup, and they are deliberately different from each other:

- **Commands resolve against the innermost context only.** Once `build` is
  matched, a later `build` token is looked up in `build`'s own subcommands, not
  the root's. A token that repeats a command name becomes a positional
  argument.
- **Options resolve across the whole context chain.** A subcommand can use any
  option its parents declare, so `build --verbose` works when `--verbose` is
  declared at the root.

The parser makes repeated passes, one per discovered context, because an option
may appear before the command that declares it. `--target esm build` resolves:
the first pass finds `build`, the second pass resolves `--target` against it.

## Commands

Commands are declared as an object keyed by name, or as a path to a file,
directory tree, or npm package that exports one (see
[Lazy loading](#lazy-loading)).

The name string carries more than a name:

| Syntax      | Meaning                                       |
| ----------- | --------------------------------------------- |
| `build`     | Command named `build`                         |
| `@b`        | Alias — resolves to the command, not its name |
| `!internal` | Hidden alias; also hides the command itself   |
| `<arg>`     | Inline required argument                      |
| `[arg]`     | Inline optional argument                      |

Labels are separated by commas or spaces, so `'build, @b <entry>'` declares a
command named `build`, aliased `b`, taking one required argument.

The first bare label names the command and every bare label after it becomes an
alias, so `'build, b'`, `'build b'`, and `'build, @b'` all declare a command
named `build` answering to `b`. A `@` or `!` prefixed label is always an alias;
it names the command only when the string has no bare label at all, which is
what makes `'@b'` and `'!internal'` on their own work, and why `'@ls, list'` is
named `list`. Empty labels — a leading, trailing, or doubled separator — are
ignored, and a name string with no label at all throws.

Aliases can also be given as a property. A property alias answers to argv like
any other but is never printed in help — not on the command's row and not in
its `Alias:` block — so it is the spelling for a name that should work without
being advertised, such as an old name kept for compatibility. The other
listings follow help: shell completion does not offer it, though a typed one
still completes the command's options, and the `sigil reference` markdown does
not list it. The surface snapshot does record it, because it is still something
argv accepts:

```js
const schema = {
  commands: {
    // help lists `remove`; `rm` and `delete` still run it
    remove: { alias: ['rm', 'delete'] },
  },
};
```

The property takes plain names, not name-string labels, and an alias is held to
every rule a route's name is: one that is empty, holds whitespace or a `,` or a
`/`, starts with `<`, `[`, `!` or `@`, or holds a control or format character
throws while the schema is built, with what to do instead -- and so does an alias spelled `index`, the name of a directory's own command, which is refused as a directory or a package called it is. `@` would say "alias"
of something that already is one, and `!` hides the whole command in a name
string, so it is not quietly stripped — hide the command with `hidden: true` or a
`!` in its name, and list each spelling as an entry of its own rather than
writing two in one string. The same rule holds an alias in a `commands.json`, in
a placeholder, and in a module a placeholder loads -- though a module's own
`alias` is only read once the module is imported, so that one throws when the
command is matched, and `sigil build` and `sigil check` read the placeholder's
literal list and not a module's, a spread or a computed one. An alias written in
a command's name string (`'build, b'`) is not the property and is not held to it.

An alias that is a sibling's **name** throws while the schema is built, because
it would leave that sibling with no spelling at all — `mycli ship` would run the
other command, while help went on listing `ship`:

```js
const schema = {
  commands: {
    ship: {},
    other: { alias: 'ship' },
  },
};
// The "other" command's alias "ship" is the name of a sibling command: "ship"
// would run "other" and nothing could reach the "ship" command, so remove the
// alias or rename one of the two
```

That holds whichever of the two is declared first, for a name-string alias
(`'other, ship'`, `'@ship'`) as well as the property, and wherever the siblings
come from: a `commands` object or array, the commands a directory's `index`
module declares beside the routes the walk found, and a `subcommandLoaded`
replacement. An alias a lazily loaded module declares — a `path`, a `load`, or
a route found in a directory — is only known once that module loads, so that is
when it throws. A command whose alias is its own name is not refused;
it is the same spelling twice.

Two siblings sharing an **alias** are not refused: the one declared **later**
owns it, and both are still reached by their names. Siblings are registered in
the order they were declared — a `commands` object's key order (JavaScript's,
so an integer-like key such as `'2'` comes first), an array's element order, a
directory's sorted routes — whatever order they finish initializing in, so
adding an option to one of them never moves a spelling to the other:

```js
const schema = {
  commands: {
    ship: { alias: 'go', options: { '--force': {} } },
    // declared after `ship`, so `mycli go` runs this; `ship` is still `ship`
    other: { alias: 'go' },
  },
};
```

Help only lists a name beside a command that name runs, so the command that
lost a shared alias stops listing it — in the `Commands:` list, in its own
`Alias:` block, in the completion menu and in the markdown reference alike:

```js
const schema = {
  commands: {
    'build, go': {},
    'ship, go': {},
  },
};
// Commands:
//   build
//   ship, go
```

Which command owns a spelling is read when the listing is drawn. A lazily
loaded module's own name string is not published, because it routes nothing (see
[A module's own name does not route](#a-modules-own-name-does-not-route)): a
module that brings `'ship, go'` takes `go` from an earlier `build` in the process
that loaded it, and from then on `build` is listed without it, but `ship` does
not list it either. Until it loads, `go` still runs `build`, and help says so.

Inline arguments cannot be combined with an `args` array on the same command;
declaring both throws.

### Command properties

| Property      | Type                                   | Notes                                                                                        |
| ------------- | -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `alias`       | `string \| string[]`                   | Additional names, left out of help                                                           |
| `args`        | `(string \| Argument)[]`               | Positional arguments                                                                         |
| `commands`    | `object \| array \| string`            | Subcommands: a map, a list, or a path to load them from                                      |
| `default`     | `boolean`                              | Runs when argv named no command — see below                                                  |
| `desc`        | `string \| (() => string)`             | Description for help; a function for a translated one                                        |
| `destructive` | `boolean`                              | It may delete or overwrite something — see below                                             |
| `examples`    | `{ label, text } \| { label, text }[]` | Usage examples, printed in an `Examples:` block of its help                                  |
| `extensions`  | `Record<string, string \| object>`     | Programs to mount, keyed by name — see below                                                 |
| `feature`     | `string`                               | A feature the schema declares; off, the command does not exist                               |
| `format`      | `boolean \| string[]`                  | Output formats this command presents — see below                                             |
| `help`        | `string \| function`                   | Replaces the generated help screen — see below                                               |
| `hidden`      | `boolean`                              | Omit from help; a `!` name prefix sets it too                                                |
| `hooks`       | `object`                               | `init`, `parse`, `help`, `afterRun`, `beforeError`, `subcommandLoaded` — see [Hooks](#hooks) |
| `idempotent`  | `boolean`                              | Running it again changes nothing more — see below                                            |
| `load`        | `() => Promise<unknown>`               | The module as a function, for a bundled app                                                  |
| `name`        | `string`                               | The name string; in a `commands` array it names the command, in a map it overrides the key   |
| `options`     | `object`                               | Options scoped to this command and its children                                              |
| `passthrough` | `boolean`                              | Claims every token after its name — see below                                                |
| `path`        | `string`                               | A module to load the command from, or a directory, read as a key's string value is           |
| `readOnly`    | `boolean`                              | It changes nothing — see below                                                               |
| `run`         | `(state) => unknown`                   | Handler invoked by `main()` when this command wins                                           |

`readOnly`, `destructive` and `idempotent` are annotations: what running the
command does, as its author says, for an agent or a person deciding whether to
run it. Nothing enforces them. A value that is not a boolean throws where the
schema is built, as a non-boolean `hidden` does, and so does a command that is
both `readOnly` and `destructive` -- including when a placeholder says one and
the module it loads says the other. Undeclared is not `false`: the command
surface keeps the difference, and the `schema` command writes only what was
declared, as MCP's `readOnlyHint`, `destructiveHint` and `idempotentHint`.

A command is hidden if its name carries a `!` prefix **or** it declares
`hidden: true`. The two are additive: either one alone is enough, and an
explicit `hidden: false` does **not** un-hide a `!` prefixed name — marking a
name internal is the more deliberate act, and staying hidden is the safer
outcome. The same holds for a lazily loaded command: a `!` on the placeholder
wins over a `hidden: false` in the module, which never saw the prefix. Drop the
`!` to make the command visible. A command that declares neither always reads
back `hidden: false`, never `undefined`. A non-boolean `hidden` throws.

Note that a `!` prefixed label is still registered as an alias — it is only
left out of the help label and the `Alias:` block — and it hides the whole command, not just that one
alias, so `'build, !internal'` hides `build` too. `!` marks the command, not
the label it happens to sit on: making it positional would mean `'!build, b'`
silently published a visible command. An alias that should stay out of help
without hiding the command goes in the `alias` property, which never reaches
the label or the `Alias:` block.

The label lists the bare and `@` labels in the order the name string wrote
them, so `'@ls, list'` is listed as `ls, list` although the command is named
`list`.

### Schema properties

The schema is the root command, so it takes the command properties above that mean
something on a root -- `desc`, `args`, `options`, `commands`, `run`, `hooks`,
`extensions` and the `readOnly`, `destructive` and `idempotent` annotations -- and
these of its own:

| Property         | Type                                  | Notes                                                                                        |
| ---------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- |
| `name`           | `string`                              | The program's name, as usage lines and the `<NAME>_FEATURES` variable spell it               |
| `version`        | `string \| () => string`              | Adds `-v, --version`; a function is called only when `--version` is used                     |
| `settings`       | `Settings`                            | See [Settings](#settings)                                                                    |
| `features`       | `Record<string, { desc?, default? }>` | The features a command, option or argument can be gated by; see [Feature flags](features.md) |
| `baseDir`        | `string`                              | What the schema's relative `commands` and `extensions` paths resolve against                 |
| `formats`        | `Record<string, (value) => string>`   | Serializers by the name `--format` takes; `json` is built in                                 |
| `topicSeparator` | `' ' \| ':'`                          | See [Topic separator](#topic-separator)                                                      |
| `help`           | `boolean`                             | `false` adds neither `--help` nor the `help` command                                         |
| `completion`     | `boolean`                             | `false` adds no `completion` command                                                         |
| `schema`         | `boolean`                             | `false` adds no `schema` command                                                             |
| `quiet`          | `boolean`                             | `false` adds no `-q, --quiet`                                                                |
| `updateCheck`    | `boolean \| checker \| object`        | Say so when a newer version exists; see [the update check](update-check.md)                  |
| `locales`        | `Record<string, () => Promise<…>>`    | A catalog loader per locale; see [Translating](../README.md#translating)                     |
| `defaultLocale`  | `string`                              | The locale used when nothing else names one                                                  |

The schema's `hooks` take two more than a command's, `beforeParse` and `afterParse`; see
[Hooks](#hooks). A `run` on the schema is what the app does when argv named no
command, and it is how a single-command app is written: the schema's own `args` and
`options` are that command's. It does so whether or not the schema also declares
`commands`, and a `default` command, `--help` and `--version` outrank it. A schema
that declares `commands` and no `run` prints the help screen when argv names none.

### Topic separator

A command path is spelled with spaces — `mycli db migrate up` — and
`schema.topicSeparator: ':'` adds oclif's spelling of the same path beside it:

```js
const schema = {
  topicSeparator: ':',
  commands: {
    db: { commands: { migrate: { commands: { up: { run: () => {} } } } } },
  },
};
```

```
mycli db:migrate:up      # the colon form
mycli db migrate up      # still works
mycli db:migrate up      # and so does a mixed one
```

It **adds** rather than choosing, where oclif's `topicSeparator` picks one of
the two. That is not generosity: a coloned token is split only when every
segment resolves as a command, and the space form goes through the ordinary
resolution loop — so refusing it would be code added to take something away.

Only `' '` and `':'` are accepted; anything else throws while the schema is
read, on every run rather than on the first run that types one.

Nothing else moves. Routes are untouched: `db/migrate/up.ts` produces the same
tree either way, and this is a spelling over that tree rather than a second
one.

#### A value that holds a colon is never split

A positional value holds a colon all the time — a URL, `host:port`, `node:22`,
a time, a drive-relative Windows path — so the split is governed by one rule:

1. The token is tried **whole** first, because a command may legitimately be
   named with a colon in it.
2. It is then split, and the split is used only if **every** segment resolves
   as a command against successively inner contexts.
3. Otherwise the token is left exactly as it was found.

Step 1 is what decides the precedence question: a command **literally named**
`db:migrate:up` wins over a `db` → `migrate` → `up` path spelled the same way,
at any depth, because the registry is asked for the whole token first. That has
to be the way round it is — a literally named command is the one spelling that
also works with the separator off, so it cannot be the loser.

There is nothing in between whole and segments. A literal `db:migrate` is never
read as the _first segment_ of `db:migrate:up`: the whole token is tried, misses,
and splits on every separator, so `db`, `migrate` and `up` are what resolve.
A longest-prefix walk is the plausible alternative and is refused, since it
would cost a lookup per prefix on every coloned token to disambiguate a schema
that declared one path two ways. Each token still has exactly one answer —
`db:migrate` reaches the literal and `db:migrate:up` reaches the path — and the
path is reachable in the space form either way.

So `mycli fetch http://example.com` is never touched, because `http` is not a
command. Neither is `mycli db:bogus`, even though `db` is one: a path that
resolves half way is not a path, and taking `db` would leave `bogus` to land on
whatever argument `db` declares — a value eaten by a command nobody named.
`db:bogus` reports `Unexpected argument "db:bogus"`, which is what the token
was.

The same rule reads a path given to the `help` command, so `mycli help
db:migrate` answers what `mycli db:migrate --help` would.

#### What it does not reach

A command contributed by an **ancestor's `parse` hook** is reachable by `mycli
db migrate` and not by `mycli db:migrate`. That is the atomic rule rather than
an oversight: a `parse` hook fires when a command is committed, and no hook on
the path may fire until the whole path has resolved — so the hook that would
add `migrate` has not run when `migrate` is looked for. Options are unaffected,
since every hook on the path fires before the rest of argv is read.

A generated **completion script** offers the space form only. Both forms work,
so what it offers is typeable; the colon form is a missing completion rather
than a wrong one, and the reason it is missing is that a coloned path is one
shell word with `:` inside `COMP_WORDBREAKS`.

### Output formats

`format` is how a command opts into `--format` and the `--json` sugar, which is
the one option the parser adds **per command** rather than to the root: a
full-screen dashboard has no data to serialize, so an option there would be one
that parses and does nothing. `true` is every format `schema.formats` provides, a
list is those names, and absent is no option of its own.

Because it is an option, it resolves across the context chain like any other, and
the **nearest** declaration governs — so a subcommand inherits its ancestor's
and `format: false` is how one declines that inheritance. A format asked for on a
command that presents none is refused by the parse, before the command runs,
rather than selected and then complained about. The value never reaches `argv`;
what a command reads is `state.format`, and only to decide whether to draw its
own human form, never which format to produce.

See the Output formats section of the package README for the serializer side.

### A command that claims the rest of argv

A command that declares `passthrough: true` is handed every token after its
name, exactly as typed, as `state.passthrough`, and the walk stops there:

```js
const schema = {
  options: { '--quiet': 'Say less' },
  commands: { tool: { passthrough: true, run: ({ passthrough }) => passthrough } },
};
```

`mycli --quiet tool --help -x` is `--quiet` for the app and
`['--help', '-x']` for `tool`. It is the one thing a command that is a
separate program needs, and it is not an implicit `--`:

- the tokens are read before anything has looked at them, so `--help`,
  `--version` and `--quiet` after the name do nothing on the app, a declared
  option of the app's is not read, and an undeclared one is not an
  `Unknown option` even under `allowUnknownOptions: false`;
- each token is whole -- `--foo=bar` is one entry -- and a `--` right after the
  name is just another token;
- nothing goes to `state._`, and `allowExtraArguments` is not consulted, so the
  defaults do not throw `Extra arguments are not allowed`;
- it applies wherever the name is typed: an ordinary match, an alias, the last
  segment of a `:` topic path, and a command whose lazily loaded module is the
  one that declares it;
- tokens **before** the name are still the app's, and the app's own required
  options are still validated. A bare positional before the name is an
  unexpected argument, since the command declares no arguments;
- its help lists none of the app's options: there is no `Global options:` block
  and no `[options]` on the usage line for them, and the generated reference
  pages say the same -- an option of the app's cannot be given after the command
  name, where the name was typed with its parents (see below). It
  can still be set before the name, through the environment, through a
  `default`, or through the `input` of an MCP call, so `inputSchemas()` still
  lists it. Where the command is a `default` one, which is dispatched without
  being named, help and the page add one sentence saying the app's options still
  apply when it runs that way.

The name has to be typed with its parents: a passthrough command under a
`default` command that argv reached without naming it (`mycli tool` for
`mycli d tool`) is matched on a later pass, after the tokens were already read
as the app's, and gets what that left. `state.passthrough` is set only when such
a command was reached. A passthrough
command that is the `default` of its parent was never named, so nothing follows
its name: it is `[]`, and everything argv holds is read by the app as usual.

It contradicts `args`, `options`, `commands` and `format` -- there is nothing
left of the app's to declare them for -- so declaring one beside it throws
`SIGIL_CONTRADICTORY_DECLARATION` where the schema is built, and for a lazily
loaded command, when the module loads. Completion stops at the name too.

### Mounting another program

`extensions` on the schema or on a command is an object, keyed by the name each
program is mounted under, that mounts programs as subcommands: a directory whose `package.json` says `"sigil": { "extension": "./x.js" }` runs
in this process, a script runs as `node <file>`, anything else runs as itself,
and the last two are `passthrough` commands that own the terminal and whose exit
is the app's. The kind is read from disk and nothing is imported to decide it.
The [Extensions guide](extensions.md) has the whole of it, and the README has the
reference under
[Mounting another program as a command](../README.md#mounting-another-program-as-a-command).
The key is always the name, where a key over a package in `commands` registers
the package's own; a list is refused. What an installer wrote is spread in:
`extensions: { ...installedExtensions(dir), greeter: './greeter' }`. A name the
app already has is skipped, never overwritten, and a broken extension fails
only the run that names it.

### The default command

A command marked `default` runs when argv never named one:

```js
const schema = {
  commands: {
    build: { default: true, args: ['<entry>'], run() {} },
    test: {},
  },
};
```

`mycli` runs `build`, and `mycli out.js` runs `build out.js`. The default
stands in for the name that was never typed, so it joins the context chain
exactly as a typed name would: it becomes `state.cmd`, its options resolve, its
arguments take the positional values, and a token after it resolves against
_its_ subcommands — `mycli all` reaches `build`'s `all` subcommand. The one
difference is that `state.$` has no `Command` entry for it, because no token in
argv named it.

An explicit command name always wins. The default is only consulted once every
context argv named has been resolved, and only on the innermost one, so
`mycli test` runs `test` and nothing dispatches a default afterwards.

> [!IMPORTANT]
> The default runs even when it declares required arguments that were not
> supplied, so `mycli` with a default `build <entry>` fails with
> `Missing required arguments: <entry>`. `default` means the name is implied,
> not that the command steps aside when its arguments are missing — and the
> alternative, applying it only when there are no positional values at all,
> would make `mycli out.js` an `Unexpected argument`, which is the case a
> default command exists for. Give the argument a `default` if an unqualified
> invocation should work.

Every level gets its own default. A subcommand marked `default` runs when its
parent was named and nothing after it was, and a default whose own subcommands
declare one cascades:

| Schema                                 | `mycli`     | `mycli build` |
| -------------------------------------- | ----------- | ------------- |
| `build` default                        | `build`     | `build`       |
| `build > all` default                  | —           | `build all`   |
| `build` default, `build > all` default | `build all` | `build all`   |

Only the innermost command's arguments and the chain's options are checked, the
same as for a chain that was typed out — `mycli build all` never checks
`build`'s arguments either — so a default that cascades into a default of its
own does not enforce its parent's.

Two sibling commands both marked `default` throw while the schema is built —
`Only one default command is allowed: "build" and "test" are both default` —
rather than one of them quietly winning, since which one won would come down to
registration order. Routes discovered in a directory are registered in sorted
order so that at least does not come down to whatever the file system returned
first.

> [!NOTE]
> `--help` short-circuits before the required-argument check, so `mycli --help`
> under a default command with required arguments prints help rather than
> reporting the missing argument. See
> [Help wins over what is missing](#help-wins-over-what-is-missing).

`default` has to be visible where the command is registered. A command that is
only a path is not loaded to find out whether its module claims to be the
default; declare it on the entry instead, which a lazily loaded command can do
alongside its `path`. A command **package** is the exception: its entry module
is read while the schema is built either way, so a `default` it exports is
honored.

> [!WARNING]
> A default command's options are declared only once it joins the chain, which
> is after argv has been walked, so nothing protects them from being taken as
> an earlier option's value: given `--verbose` on the default `build` and
> `--name [v]` at the root, `mycli --name --verbose` reads as
> `name: '--verbose'`. This is the same known bug as a subcommand's option used
> before its subcommand — see the warning under
> [How an option gets its value](#how-an-option-gets-its-value) — and naming
> the command works around it here too.

### Lazy loading

`commands` may be a path instead of an object. What a path means depends on
whether the declaration named it — the key it was written under:

```js
commands: './commands'; // a directory *of* commands: siblings
commands: {
  db: './db';
} // one command called `db`
```

A path nobody named resolves, in order:

1. A **package** — a directory with a `package.json`, loaded via its `exports`
   or `main`, falling back to `index.js` / `index.mjs` / `index.cjs`. The
   package's `name` (without its scope) and `description` fill in the command's
   `name` and `desc`, and its module is read straight away, since nothing else
   can say what it is called.
2. A **directory** — every route inside becomes a sibling command.
3. A **file** — one command, named after the file.

A path the declaration named is the same list minus the second entry: a
directory is one command rather than a list of them, and its own routes become
that command's subcommands.

The module must default-export a command object. Loading is deferred until the
command is actually matched, so a large CLI only pays for the branch it takes.

#### Routes

Inside a directory, a **route** is either a module file — `.js`, `.mjs`, `.cjs`,
`.ts`, `.mts`, or `.cts` — named after the file, or a subdirectory, named after
the directory. Anything else is skipped, as is any entry whose name starts with
a `.` or a `_`, and as is a declaration file: `deploy.d.ts` describes
`deploy.ts` rather than being a command called `deploy.d`.

A `_` prefix is how something that would otherwise be a perfectly good route is
kept out of the tree — a helper module, a shared component, a `__tests__`
directory:

```
commands/
  _helpers.js         →  nothing; a module the commands beside it import
  _shared/            →  nothing; not walked at all
  deploy.js           →  mycli deploy
```

It is the prefix and only the prefix, so `commands/my_command.js` is
`mycli my_command`. It takes an index module too: a `_index.js` is a helper
that happens to be called index, not the directory's own command, so a
directory holding nothing else is a namespace with nothing to run.

The prefix is a rule about the _walk_. A path a declaration names is an
explicit statement and gets the command it asked for, so
`commands: { helpers: './_helpers.js' }` is `mycli helpers` — the same
asymmetry as a path nobody named being a directory _of_ commands while a named
one is _one_ command.

TypeScript needs no compile step. Every runtime this supports strips types on
its own — the package requires node >=22.19.0, where stripping is on by
default — so a `commands/deploy.ts` is imported as it sits. What is stripped is
only what is erasable, which is Node's rule rather than this one: a command
module using `enum` or a namespace with a runtime body needs compiling like any
other file would.

A `.cts` is CommonJS and a `.mts` is an ES module, exactly as their JavaScript
spellings are, because stripping types does not rewrite module syntax — so a
`.cts` command exports with `module.exports`.

A subdirectory is a command whose subcommands are the routes inside it, as deep
as the tree goes. An `index` module beside them is that command itself — its
`desc`, its `options`, its `run` — and is never a command called `index`. A
directory called `index` is refused, since the name is already taken by the
directory itself and anything inside it would be unreachable, and so is a
package whose `package.json` name is `index` or `@scope/index`, and an
alias spelled `index`. An
`index` module may declare `commands` of its own, as an object, a list or a
path, and they are added to the ones in the directory. One it declares by name,
under a key or inline in a list, replaces the directory's command of that name
unless its own feature is off, and a path to another file for that name is
refused. A path it declares is relative to the module's file, which a built app
does not have, so `sigil build` and `sigil check` refuse a relative one; in an
app you build, declare the command with a `load`, or move its module into the
directory. An `index` module may declare `passthrough` only where the directory
holds no command beside it. A directory with no `index` is a namespace: it
matches, it lists what is under it, and it has no `run`. A subdirectory holding
a `package.json` is a package: its
`exports` says which module is the command, its manifest names and describes it,
and it is not walked for routes of its own. The name in the manifest wins over
the directory, so a `commands/pkg/` calling itself `routes-pkg` is
`mycli routes-pkg` and not `mycli pkg`. A scoped name is the part after the
scope: `@acme/deploy` is `mycli deploy`, whether the walk found the package or a
declaration pointed at it.

A route's name is taken exactly as the file system or the manifest spells it,
and none of a name string's syntax applies to it. So a name that is empty, that has
whitespace, a `,`, a `/` or a control or format character in it, or that starts with `<`, `[`, `!` or `@`, is
refused with an error that names the file, directory or package — `my cmd.js` would otherwise be
`my` with an alias of `cmd`, and `!secret.js` a hidden `secret`. Rename it, and
use a `commands.json` beside it to alias or hide a route — an app that hid
`!x.js` by its file name renames it `x.js` and adds `{ "x": { "hidden": true } }`. Two routes that end up
with one name, a `deploy.js` beside a package that calls itself `@acme/deploy`,
are refused too. A module's own `name` is a declaration, and is still read as a
name string.

```
commands/
  build.js            →  mycli build
  config/
    index.js          →  mycli config            (desc, options, run)
    set.js            →  mycli config set
  db/
    migrate/
      up.js           →  mycli db migrate up     (db and migrate are namespaces)
```

Two routes claiming one name — a `config.js` beside a `config/` — throw while
that level is read, rather than one of them quietly winning by whatever order
the file system returned.

#### One level at a time

A directory is read when its command is matched or when help describes it, and
not before. `mycli db migrate up` reads `commands/`, then `commands/db/`, then
`commands/db/migrate/`, and nothing else — plus the `package.json` of any
subdirectory that has one, which is what lets a package keep its own name
without being imported, and the level's own `commands.json` if it has one — so a
tree of sixty commands costs one `readdir` per level argv actually names, and one
`import`. A subdirectory lists by name alone in its parent's help until it has
been read, which is the rule a lazily loaded module already follows, unless the
parent's `commands.json` describes it.

#### A `commands.json`

A routed directory may hold a `commands.json`, which describes and aliases the
commands in it **without loading any module**:

```json
{
  "list": { "desc": "List the things", "alias": ["ls"] },
  "db": { "desc": "Database commands" },
  "debug": { "hidden": true },
  "open": { "default": true }
}
```

A key is a route's name: a file name without its extension, a subdirectory's
name, or the name a package's `package.json` gives it. An entry takes `desc`,
`hidden`, `alias` (a string or a list of strings), `default` and `feature`, and they mean
what they mean on a placeholder declared by hand:

- `desc` is what help shows until the module loads, and the module's own `desc`
  wins once it has. A package's `package.json` description beats it.
- `hidden` hides the command; the module cannot un-hide it.
- `alias` routes — `mycli ls` runs `list` from source and after `sigil build` —
  and stays out of help, as the `alias` property does. An alias is a name typed on
  the command line, so it is held to everything a route's name is: one that is
  empty, holds whitespace, a `,` or a `/`, starts with `<`, `[`, `!` or `@`, or
  holds a control or format character (U+200C and U+200D excepted) throws naming
  the alias, the route and the file, and refuses the whole file.
- `default: true` runs the command when argv names none of its siblings, and it
  still routes and lists under its own name. Two entries both `default` throw.
- `feature` gates the command by a feature the schema declares, before its module
  loads, so it is absent until the feature is on; see [Feature flags](features.md#a-routed-command).

A directory command is described in its parent's `commands.json`, under its own
name, and what is inside it in its own. Each level's file is read when that level
is walked, and costs one file read.

The walk still decides what exists. A route with no entry is a command listed by
name alone, and an entry naming no route is ignored — as is a property that is
none of the five — so `sigil check` and `sigil build` warn about both. The file
may be called `commands.jsonc` instead, and either name is read as JSONC; a
directory holding both throws. So does a file that does not parse, a property
of the wrong type or an alias a route's name could not be, naming the file, from source and from `sigil build` alike.
Neither name is a route, since `.json` is not a route extension.

`routeInfo` on the schema was the older way to describe a walked tree, and it has
been removed: a leftover one is ignored. A `commands.json` says what it said and
can also say `alias` and `default`.

A path is relative to the file that declared it, the same as an `import` in
that file: a command module exporting `commands: { all: './all.js' }` is
answered by the `all.js` sitting next to it, whatever directory the app was run
from. The schema the app hands `main()` is the exception, because there is no
file to be relative to — a path there resolves from the working directory, so
pass an absolute one, built from `import.meta.url`.

A built app has no file for a command module either, so `sigil build` and
`sigil check` refuse a relative path in one's `commands`. In an app you build,
declare the command with a `load` that imports its module, or make the command a
directory, with that module as its `index`, so that its subcommands are walked.
A path the module computes cannot be read, so it is a warning.

Only the placeholder sees the name string, so the aliases and help label parsed
from it are carried onto the loaded command, and they are the only ones help
publishes: see below. An `alias` the module declares is merged in, but it cannot
resolve the command. One that is a sibling's name
throws when the module loads, with the error a placeholder declaring it would
have raised while the schema was built. Otherwise, once the module has loaded,
the command takes the placeholder's place among its siblings: the same position,
every spelling the placeholder answered to, and an alias the module adds is
settled by declaration order like any other, so a sibling declared later keeps
a spelling it shares.

#### A module's own name does not route

A module is loaded only after argv has matched the name its **route** is known
by: the file or directory name of a walked route, the key of a `commands` entry,
or the `name` and `alias` of the placeholder that points at it. So a `name`
string, an `alias` or `default: true` written _inside_ the module comes too late
to route anything. `commands/list.ts` saying

```js
export default { name: 'list, ls', run() {} };
```

answers to `list` and to nothing else: `mycli ls` is `Unexpected argument "ls"`,
in a directory walk, behind a `path`, behind a `load` and in a directory's
`index` module alike, from source and after `sigil build`. A module's `default`
never decides which command is the default -- the command was already matched by
name by the time the module loads -- so `default: true` there does nothing either. The exception is a
**package** a key's value is the path of (`foo: './pkg'`, and not `foo: { path: './pkg' }`): it is imported when the schema is
built and names itself, so from source its own `name` and `alias` do route.

Help only publishes what routes, so the `Alias:` block, the `Commands:` list,
the completion menu and the markdown reference leave out a spelling that exists
only inside a module. Two things still print a name that does not route, and
neither is changed here: a `subcommandLoaded` hook's replacement brings its own
label, because it is the parent's code and not a module, and a module that
renames the command (`name: 'show'` under the key `list`) lists the placeholder's
spellings but its usage line still names `show`.

`sigil check` and `sigil build` warn about a name, an alias or a `default: true`
a module declares that its route does not already say, naming the file. They
read the modules of a directory walk and the ones a schema points at by `path`
or `load`; they do not read a package a walk finds, or the routes under a
directory a schema points at by key. Declare the spelling where the route is
declared. For a walked route that is the directory's
[`commands.json`](#a-commandsjson), and the warning names the entry:

```json
{ "list": { "alias": ["ls"] }, "open": { "default": true } }
```

An alias there routes and stays out of help. For a spelling help shows too, or a
command a schema points at, it is the schema key:

```js
const schema = {
  commands: {
    // `ls` runs `list`, and help shows both
    'list, ls': './commands/list.ts',
    // `default: true` belongs here too
    open: { default: true, path: './commands/open.ts' },
  },
};
```

#### A module as a function

`path` is a file to read, and a bundled app has no file to read: its command
modules are chunks a bundler named, reached by a dynamic `import()` the bundler
rewrote. `load` is the same statement said as a function instead:

```js
commands: {
  build: { desc: 'Build the app', load: () => import('./commands/build.js') };
}
```

`sigil build` emits one of those per command where the source tree had a
directory to walk, so the deferral above survives bundling rather than being
flattened into the entry chunk. A literal specifier inside a dynamic import is
the one thing a bundler can see, follow and split on, which is why it is a
function rather than a registry or a manifest.

Otherwise it is `path` exactly. The module it resolves to **is** the command, its
default export is merged over whatever the declaration left `undefined`, and it
is not called until the command is matched or help describes it. Whatever it
resolves with is read for a `default` the way an imported module is, so a loader
handing back the command object itself works too. It gets no base directory,
because there is no file for a path to be relative to — a path the module
declares resolves from the working directory, which is the answer a schema
written inline already gets.

A load that throws leaves the command unloaded, so the next time it is matched
the loader is called again rather than the placeholder quietly standing in for
it.

#### `path`, `load`, and `run` are one choice

They are three answers to "what is this command", and declaring two of them
throws while the schema is built:

```js
{ path: './build.js', run() {} }                 // throws
{ load: () => import('./build.js'), run() {} }   // throws
{ path: './build.js', load: () => import('./build.js') }  // throws
```

The module named by `path` or `load` _is_ the command, so an inline `run` beside
one is a handler that runs on exactly the modules that happen not to declare
one — and a module that cannot be read is a hard error however good the inline
handler was. A `path` and a `load` together would fetch the module twice by two
mechanisms and merge whichever won. There is no right one to pick between them,
and picking silently is what would make it a trapdoor, so it is refused where it
is written.

None of the three is a hook: a command without one has no implementation, while
a command with no hooks works fine. `AGENTS.md` has the whole of that
distinction, and why there is no hook around the load itself.

## Arguments

Positional arguments are declared as strings or objects:

| Syntax     | Required | Multiple |
| ---------- | -------- | -------- |
| `foo`      | no       | no       |
| `<foo>`    | yes      | no       |
| `[foo]`    | no       | no       |
| `foo...`   | no       | yes      |
| `<foo...>` | yes      | yes      |
| `[foo...]` | no       | yes      |
| `[foo]...` | no       | yes      |

A variadic argument collects every remaining positional value into an array,
so only the last argument may be variadic. An argument declared after one
could never be given a value, and the schema is rejected when it is
initialized:

```
Only the last argument can be variadic: <files...> is followed by [extra] in
the "build" command
```

That holds however the arguments are declared — inline in the command name
(`'build <files...> [extra]'`), in an `args` array, or by a lazily loaded
command module, which is checked when the module loads.

An optional argument that precedes a required one is promoted to required,
since there is no way to skip it.

A required argument that was given no value — and that no `env` or `default`
filled — is reported by name: `Missing required arguments: <entry>`. Only the
empty ones are named, so a slot a `default` filled is left out of the message
even when a later one is missing.

### Argument properties

| Property    | Type                     | Notes                                                            |
| ----------- | ------------------------ | ---------------------------------------------------------------- |
| `choices`   | `unknown[]`              | Allowed values, of the `type`; a `Date` or `json` by value       |
| `complete`  | `function`               | Suggests values; never validates                                 |
| `default`   | `unknown`                | Used when the argument is absent                                 |
| `desc`      | `string \| () => string` | Description for help                                             |
| `env`       | `string \| string[]`     | Environment fallback; first defined wins                         |
| `feature`   | `string`                 | A feature the schema declares; off, the argument is not declared |
| `multiple`  | `boolean`                | Collect into an array                                            |
| `name`      | `string`                 | Required                                                         |
| `required`  | `boolean`                |                                                                  |
| `transform` | `(value, state) => any`  | Runs before coercion, on the raw input, from argv or `input`     |
| `type`      | `DataType`               | Defaults to `string`                                             |

## Options

Options are declared as an object whose **key is a format string**. The value
may be `null`, a description string, or an object of properties.

```js
const schema = {
  options: {
    '-v, --verbose': null, // flag
    '-o, --output <dir>': 'Where to write', // takes a value
    '--cache [dir]': {}, // optional value
    '--no-color': null, // negated flag
    '--tag <name>': { multiple: true }, // repeatable
  },
};
```

The format string is split on commas, spaces, pipes, and equals signs. Each
part is interpreted by shape:

| Part     | Meaning                                        |
| -------- | ---------------------------------------------- |
| `--name` | Long name; the first one becomes the base name |
| `-n`     | Short name                                     |
| `<hint>` | Takes a value, and the **option is required**  |
| `[hint]` | Takes a value                                  |

An option with no hint is a **flag**, or a counter with `type: 'count'`. The format
is the only place an option says it takes a value, so `choices`, `hint` and
`complete` on an option whose format has no `<value>` or `[value]` are refused
when the schema is built: `'--mode': { choices: ['a', 'b'] }` throws, and
`'--mode [m]': { choices: ['a', 'b'] }` is the option it looked like. Commander
and yargs let a `choices` list make a flag valued; this does not, because nothing
then has to read the declaration to know what the option is -- the types included.
A hint ending in `...` is rejected — only a positional argument can be variadic. See
[Repeatable options](#repeatable-options).

> [!IMPORTANT]
> `<hint>` marks the _option_ as required, not just its value. This diverges
> from Commander and yargs, where `<>` means the value is mandatory when the
> option appears and the option's own requiredness is separate. Use `[hint]`
> for an optional option that takes a value. This is intentional and tested —
> see `test/parser/options.test.ts`.

The destination key on `state.argv` is the base name in camelCase, so
`--dry-run` becomes `argv.dryRun`.

### How an option gets its value

An option that takes a value looks in three places, in order:

1. An attached value — `--name=chris` or `--name"chris"`.
2. The next token, if it is allowed to be a value.
3. Nothing at all.

Step 2 is the interesting one:

> [!IMPORTANT]
> An option consumes the next token **unless that token resolves to an option
> that something in the context chain declared.** So `--name --verbose` leaves
> `--verbose` alone, while `--name --undeclared` takes `--undeclared` as the
> value.

This diverges from Commander, which reports `option argument missing` for any
value starting with a dash. Values legitimately start with a dash — `--num -15`,
`--filter -test` — and refusing all of them makes those spellings unreachable.
What a schema does know for certain is its own options, so those, and only
those, are protected. `--name=--verbose` forces the issue either way.

Protected tokens are declared long and short options anywhere in the context
chain, a short group that resolves against it (`-ab` where both are declared),
and the `--` terminator. A **command** name is not protected: when `--name
build` is read, `build` has not been matched yet, so `--name` takes it. Use an
attached value if that matters.

> [!WARNING]
> Protection only covers options that are already known when the token is read.
> A subcommand's option used _before_ its subcommand is not yet declared, so an
> earlier option takes it: given `--target` on `build`, `--name --target x
> build` reads as `name: '--target'` and leaves `x` stranded. Putting the
> subcommand first works. This falls out of the multi-pass design — options are
> bound as they are read, which is also what lets `--name build` treat a
> command name as a plain value.

An option that reaches step 3 **throws**, required or not:

```
Missing value for option --name
```

`<>` and `[]` say whether the _option_ has to appear — `[value]` is an optional
option that **takes a value** — and neither says the value may be left out.

| Input                 | `--name <v>` (required) | `--name [v]` (optional) |
| --------------------- | ----------------------- | ----------------------- |
| `--name chris`        | `'chris'`               | `'chris'`               |
| `--name=chris`        | `'chris'`               | `'chris'`               |
| `--name`              | throws                  | throws                  |
| `--name=`             | `''`                    | `''`                    |
| `--name --declared`   | throws                  | throws                  |
| `--name --undeclared` | `'--undeclared'`        | `'--undeclared'`        |

`--name=` is different from `--name`: it **gave** a value, an empty one. Whether
that is allowed is the data type's question, and an empty value is a value only
where the type has one — `string` does, `bool` and `count` read it as off, and
every other type rejects it the way `date` and `json` always did. So `--port=`
on an `int` option throws `Invalid integer`, and `--name=` on a `<value>` string
option is `''`: requiredness is about the option appearing, not about what it
was given.

> [!NOTE]
> An empty **environment** variable is read as unset. `PORT=` in a shell or a
> `.env` file almost always means "not configured", so it falls through to
> `default` rather than failing the parse on a value most types reject.
> `--port=` remains the deliberate way to say empty, and is not second-guessed.

An attached value is taken exactly as it was typed. Only the name is trimmed,
so `--sep=` followed by a space is the one-space value `' '` and not `''` —
the same value `--sep ' '` gives, which is the point: the two spellings of one
thing must not disagree about whitespace the caller meant.

### Repeatable options

An option takes **one** value per use. `multiple` makes it repeatable, and each
use appends to an array:

```js
await main({
  argv: ['--tag', 'a', '--tag', 'b'],
  schema: {
    options: { '--tag <t>': { multiple: true } },
    run({ argv }) {
      // argv is { tag: ['a', 'b'] }
    },
  },
});
```

An option never consumes consecutive values, so `--tag a b` is `tag: ['a']`
with `b` left as a positional — which is an `Unexpected argument "b"` error
unless an argument is declared to take it. Consuming consecutive values is what a variadic
**argument** is for:

```js
await main({
  argv: ['a', 'b', 'c'],
  schema: {
    args: ['<files...>'],
    run({ argv }) {
      // argv is { files: ['a', 'b', 'c'] }
    },
  },
});
```

This divides the job cleanly: repetition is unambiguous, while a greedy option
competes with the positional arguments for every token after it — which is why
Commander needs `--` and yargs needs `greedy-arrays=false` to get back out. It
is also the same rule as [how an option gets its value](#how-an-option-gets-its-value):
one token, then stop.

Because of that, a `...` hint on an option is a promise the parser will not
keep, so it is refused at schema-build time rather than accepted as decoration:

```js
await main({ schema: { options: { '--tag <tags...>': { multiple: true } } } });
```

```
TypeError: [SIGIL_CONTRADICTORY_DECLARATION] Option "tag" hint cannot be variadic; use `multiple: true` to collect repeated uses into an array
See node_modules/@ttylabs/sigil/docs/errors.md#sigil_contradictory_declaration
```

An invalid declaration is a crash rather than a report, so `main()` prints it to
stderr, with a stack from source after those two lines, and exits 1.

An environment fallback or a scalar `default` on a `multiple` option is wrapped
in an array, so the value's shape does not depend on where it came from. How many
values arrived is decided before coercion: a string is one value even when it
parses to an array, so `ITEMS='[1,2]'` on a `json` option is `[[1, 2]]`, the same
as `--items '[1,2]'`. An array `default` is the list itself and is used as it is.

A counter is refused the same way, from the other direction: `type: 'count'`
already collects repeated uses — into a number rather than an array — so
`multiple` asks for nothing it does not do, and asking anyway used to produce a
value whose shape depended on argv:

```js
await main({ schema: { options: { '-v': { type: 'count', multiple: true } } } });
```

```
TypeError: [SIGIL_CONTRADICTORY_DECLARATION] Option "v" cannot be a counter and collect; `type: 'count'` already counts repeated uses
See node_modules/@ttylabs/sigil/docs/errors.md#sigil_contradictory_declaration
```

### Undeclared options

An option-like token that nothing declared still produces a value, so a CLI can
pass options through without declaring them. Set
`settings.allowUnknownOptions` to `false` to throw `Unknown option "--foo"`
instead.

| Input         | Result                   |
| ------------- | ------------------------ |
| `--foo`       | `foo: true`              |
| `--foo=bar`   | `foo: 'bar'`             |
| `--foo bar`   | `foo: 'bar'`             |
| `--foo --bar` | `foo: true`, `bar: true` |
| `-x 1`        | `x: 1`                   |

They are resolved only after every command has been matched, so nothing is
called undeclared until every context that could have declared it is known.
They then differ from declared options in three ways, all of them because
nothing said what they are:

- They take the next token only when it is **not** option-like, since nothing
  declared that they take a value at all. A declared option is the mirror
  image: it is known to want a value, so it takes whatever follows.
- Values are coerced with `auto`, since there is no declared type to coerce to.
  `--age 20` is the number `20`, not `'20'`.
- `no-` is not read as negation. `--no-color` is `noColor: true`, not
  `color: false`.
- They never write a destination something active describes. An undeclared
  spelling can land on a declared destination — `--verbose` where `-v` is declared
  as `{ name: 'verbose' }`, or `--logLevel` where `--log-level` is declared — and
  writing it would replace a value the schema described, with its type, `choices`,
  `multiple`, and `transform` all skipped. The declared value stands and the
  undeclared one is dropped from `argv`; what was typed is still on `state.$`.
  Active means every option in the context chain, since that is where options
  resolve from, and the arguments of the command being run: an ancestor's
  arguments are not read once a subcommand is dispatched, so they own nothing and
  `mycli build --mode x` writes `mode` even where the root declares `[mode]`. What
  owns a destination is asked at the moment of the write, so an option a hook or a
  `transform` added mid-parse counts.

Only the `--long-name` and `-x` forms are recognized. An unresolved short group
such as `-abc` stays a positional value. Repeating an undeclared option
overwrites the previous value; it does not collect into an array. Undeclared
options are not pushed onto `state._`.

### Negation

A name beginning with `no-` becomes a negated flag. Both spellings are
registered, and the one actually typed decides the value:

| Input              | Result  |
| ------------------ | ------- |
| _(absent)_         | `true`  |
| `--color`          | `true`  |
| `--no-color`       | `false` |
| `--color=false`    | `false` |
| `--no-color=false` | `true`  |

Every other name a negated flag answers to turns the destination off, the same
as `--no-color` does. Given `-C, --no-color`, `-C` is `color: false`. Only the
positive spelling the flag registers for itself — `--color` — turns it on.

An environment variable declared on a negated flag is read through the negation
too, because it is spelled the way the flag is. Given
`'--no-color': { env: 'NO_COLOR' }`, the variable is inverted the way a value
given to `--no-color=` is:

| Environment  | Result         |
| ------------ | -------------- |
| _(unset)_    | `color: true`  |
| `NO_COLOR=`  | `color: true`  |
| `NO_COLOR=1` | `color: false` |
| `NO_COLOR=0` | `color: true`  |

The variable inverts exactly when argv would invert the same value given through
the option's first long spelling, or its short spelling when it has no long
one. So it takes a flag, and a flag whose first long spelling is the negated
one. A declaration listing both a positive and a negated long spelling is
decided by whichever long spelling comes first, so `'--no-color, --color'`
inverts and `'--color, --no-color'` does not. `'--color': { negate: true }`
registers only `--color`, which turns it on, so its variable reads literally,
and an option that takes a value is never inverted whatever `negate` and `type`
say, because argv reads `--color=1` on it literally too. `negate: false` is not
a negation either, so `NO_COLOR=1` on that flag is `noColor: true`.

The inversion is all the variable shares with argv. `transform` still runs on
argv and `input` values only, never on a fallback, so a `transform` on the flag
can make `--no-color=1` and `NO_COLOR=1` disagree. An empty variable is unset,
as it is everywhere, and a value `bool` rejects still throws. Only the variable
is inverted: a `default` declared on the flag is already a value for `color` —
which is why the implied one is `true` — and is written as it stands. A counter
given a value is set to it, from the environment as from argv, so a negated
`count` reads its variable literally.

#### Declaring both a value and its negation

A valued option and a negated flag of the same name may be declared together.
They are two options sharing one destination: the valued one sets it and the
flag turns it off. Declaration order does not matter.

```js
{
  options: {
    '--cheese <type>': 'cheese flavour',
    '--no-cheese': 'hold the cheese'
  }
}
```

| Input            | Result                           |
| ---------------- | -------------------------------- |
| `--cheese gouda` | `cheese: 'gouda'`                |
| `--no-cheese`    | `cheese: false`                  |
| `--cheese`       | throws, `<type>` demands a value |

The valued option owns the destination's default, so the `true` a lone
negated flag would imply is dropped: the pair above starts out undefined, and
`--cheese [type]` with a `default` of `'mozzarella'` starts out
`'mozzarella'`. A `default` declared on the flag itself is still honored when
the valued twin declares none. Precedence over the shared destination is the
usual one: argv, then an environment variable declared on either twin — the
valued twin's are read first — then a default. A variable on the flag is read
through the negation, so `NO_CHEESE=1` is `cheese: false` and `NO_CHEESE=0` is
`cheese: true`, the same as `--no-cheese=0`.

Because `<type>` makes the option required, anything that fills the shared
destination satisfies it — `--cheese <value>`, `--no-cheese`, or a `default`
or environment variable declared on either twin.

`choices` belong to whichever of the two wrote the value. They constrain the
values the valued option takes, not the `false` its twin means, so `--no-cheese`
is always allowed — including after a value has already been given:
`--cheese brie --no-cheese` is `cheese: false`, because the flag wrote last. A
`false` the valued option produced itself is still checked, whether it came from
its own `default` or from `--cheese false`.

The same rule holds wherever two declarations share a destination — an option and
a positional argument of the same name — and it is why a value is validated once,
by its writer, rather than once per declaration that can reach it.

A value with no writer is the exception, and it is validated by every declaration
that can reach the destination. That covers a value a hook put on `state.argv`
itself, and one whose writer a hook has since replaced: without it, writing or
replacing from a hook would be a way around `choices`.

Declaring `negate: false` on the flag opts out of all of this: the `no-` is
then part of the name, so it keeps its own `noCheese` destination and reads as
present rather than inverted.

### Short option groups

Groups are expanded against the schema, not by shape, because whether a
character is a flag or the start of a value depends on how it was declared:

| Input       | Given                        | Result           |
| ----------- | ---------------------------- | ---------------- |
| `-abc`      | all flags                    | `-a -b -c`       |
| `-n5`       | `-n` takes a value           | `-n 5`           |
| `-abcvalue` | `-a`, `-b` flags, `-c` value | `-a -b -c value` |
| `-ab val`   | `-a` flag, `-b` value        | `-a -b val`      |
| `-Dfoo=bar` | `-D` takes a value           | `-D foo=bar`     |

Everything after the letter that takes a value is that value, exactly as typed,
`=` included. Quotes are the one exception, and only when they come straight
after the option's name: `-D"foo"` and `--name"val"` lose them, while
`-Dfoo"bar"` is `foo"bar"`. A group that cannot be resolved in the current
context is left alone and retried once more contexts are known. Whatever part of
it never resolves reaches a positional argument exactly as typed: with only `-v`
declared, `-vXY=z` sets `-v` and leaves the positional `-XY=z`.

### Option properties

| Property    | Type                     | Notes                                                                                          |
| ----------- | ------------------------ | ---------------------------------------------------------------------------------------------- |
| `alias`     | `string \| string[]`     | Extra short or long names                                                                      |
| `choices`   | `unknown[]`              | Allowed values, of the `type`; a `Date` or `json` one by value; the format needs a hint        |
| `complete`  | `function`               | Suggests values; the format needs a hint                                                       |
| `default`   | `unknown`                | Used when absent                                                                               |
| `desc`      | `string \| () => string` | Description for help                                                                           |
| `env`       | `string \| string[]`     | Environment fallback; first defined wins                                                       |
| `feature`   | `string`                 | A feature the schema declares; off, the option is refused                                      |
| `format`    | `string`                 | The format string, for a declaration that is not under it as a key (`options.add({ format })`) |
| `group`     | `string`                 | Lists it under its own heading; see [Option groups](#option-groups)                            |
| `hidden`    | `boolean`                | Omit from help                                                                                 |
| `hint`      | `string`                 | Renames the format's own hint                                                                  |
| `multiple`  | `boolean`                | Repeatable; collects into an array                                                             |
| `name`      | `string`                 | The destination's base name, in place of the format's first long name                          |
| `negate`    | `boolean`                | Force or suppress negation                                                                     |
| `required`  | `boolean`                | Option must be present                                                                         |
| `transform` | `(value, state) => any`  | Runs before coercion, on the raw input, from argv or `input`                                   |
| `type`      | `OptionDataType`         | Defaults to `bool` for flags, else `string`                                                    |

## Data types

| Type     | Accepts                                         | Produces  |
| -------- | ----------------------------------------------- | --------- |
| `string` | anything                                        | `string`  |
| `bool`   | `true`/`t`/`yes`/`y`/`on`/`1` and negations     | `boolean` |
| `yesno`  | `y`, `yes`, `n`, `no` (case-insensitive)        | `boolean` |
| `int`    | `-?\d+` or `0x…`, within the safe range         | `number`  |
| `number` | anything `Number()` accepts but blank           | `number`  |
| `date`   | `YYYY-MM-DD`, a date-time, or 13-digit epoch ms | `Date`    |
| `json`   | valid JSON                                      | `unknown` |
| `count`  | flags only; counts occurrences                  | `number`  |
| `auto`   | guesses bool, then date, then number, JSON      | varies    |

The parser's coercion is published as `@ttylabs/sigil/coerce` (`transformValue()`,
`envValue()`, `daysInMonth()`, `sameValue()`, `choiceToken()`), for code that has to agree with it; see
[`sigil/coerce`](../README.md#sigilcoerce).

`string` is the default. `auto` is opt-in because its guesses are lossy —
it turns `007` into `7` — and because it makes static types unusable.

Flags accept only `bool`, `count`, `yesno`, and `auto`; the last two are
normalized to `bool`. `count` is rejected on non-flags, and with `multiple`. A
string value that reaches a counter — from the environment, or from a string
`default` — is coerced like an `int`, and an empty one is `0`, the same way `bool`
reads an empty value as false. `int` rejects an empty value, and so does
`number`: `Number('')` and `Number(' ')` are both `0`, and neither is a number
somebody wrote. Only `string` and the two flag types have a reading of empty. A counter reached with an explicit value — `-v=3` — is **set** to it
rather than incremented, the way an explicit `--flag=false` beats the name a
bool flag was reached by, so `-v -v=5 -v` is `6`. A counter is never wrapped in
an array. What a counter does not escape is what no type escapes: a non-string
`default` passes through untouched, and a negated twin sharing the destination
writes `false`. Normalizing `yesno` to `bool` loses nothing, since `bool`
accepts `yes` and `no` too.

An `int` outside the safe integer range throws rather than returning a value
that is not the one written: `Number('9007199254740993')` is `...992`, and an
id that comes back as a different id is the one failure a caller cannot see.
Space around a real number is still that number, since `Number()` trims — only
a value with nothing else in it is empty.

A `date` has its calendar checked before the `Date` is built, because `Date`
overflows rather than refusing: `2024-02-30` used to come back as March 1st. A
day that does not exist now throws `Invalid date`, the same as `9999-99-99`
always did. The check is arithmetic, so it does not depend on the time zone the
process is running in.

The clock is checked the same way and for the same reason. Hour `24` is the one
`Date` takes outright — `2024-01-01T24:00:00` is a perfectly valid `Date` for
the next midnight — so a value naming one day used to come back as the day
after it. Minute and second `60` are refused with it, which means a leap second
is not a value this type will hand you.

The spelling accepted is `YYYY-MM-DD`, optionally followed by `THH:MM:SS`,
optional fractional seconds, and an optional `Z` or `±HH:MM` offset — the
date-time format ECMAScript specifies, and the one `Date` is specified to
parse. Offsets are taken because a date-time without one is read in the local
zone, and `2024-06-15T12:00:00+00:00`, which is what `date -Is` prints, is the
same instant as the `Z` form that was always accepted; taking one spelling and
refusing the other was arbitrary. The wider ISO 8601 spellings are deliberately
not accepted: the basic form `20240615`, week and ordinal dates, `±HHMM`, and a
space in place of the `T` all fall outside that format, where what an engine
does is its own business rather than something this reference could promise. A
date given with no time at all is local midnight.

`auto` reads a date through every one of those checks, and answers differently:
a date-shaped string that is not a date is simply not its date guess, so it
falls through to the string it was handed. `auto` never throws — it guesses and
gives up — and it is what undeclared options are coerced with, where nobody
asked for a date at all.

The number guess is held to the bound `int` is held to. Outside the safe range a
double cannot say which integer was written — 2^53 is also what 2^53+1 rounds
to — so an integer guess there is not the number guess, and `auto` leaves the
value the string it was given where `int` throws. It is the value that counts and
not the spelling: `12345678901234567890`, `9007199254740993.0`, `1e21`, a long
`0x…` and `9007199254740992` itself are all strings. `007` is still `7`, and a
non-integral value, such as `1.5` or a small decimal with more digits than a
double holds, is still the double `Number()` reads.

`bool` accepts `true`, `t`, `yes`, `y`, `on`, and `1` as true, and `false`,
`f`, `no`, `n`, `off`, `0`, and the empty string as false. Case is ignored.
Anything else throws `Invalid boolean: "…"` rather than guessing — `0` and
`no` are far more likely to mean false than to be a value someone wants
coerced to true, and a typo such as `--flag=ture` should not silently read
as true.

## Value precedence

For each option and argument, the first defined source wins:

1. A value from `main({ input })`, when one was passed
2. A value parsed from `argv`
3. `env`
4. `default`

An empty list from `input` is not a value where any declaration of that
destination is required, since argv could not have written one. The next source
in the list fills it, and with none the parse reports it missing. Where nothing
requires the destination, the empty list is kept.

String values from `argv`, `env`, and string `default`s are all coerced to the
declared type. Non-string defaults are passed through untouched, so
`default: 8080` stays a number regardless of `type`. A `multiple` option whose
value comes from a default or the environment is wrapped in an array.

A user `transform` runs before type coercion, on values parsed from `argv` and
on values from `main({ input })` — not on defaults or environment fallbacks. What it
is handed is the value as argv wrote it, so an `int` option's transform receives the string `'8080'`:

| Declaration                                    | The `value` a `transform` is handed                                 |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| an option that takes a value                   | a string, once per use -- `multiple` runs it again, not on an array |
| a flag, or its negated twin                    | a boolean                                                           |
| a counter                                      | `true` for a bare use, a number for `-v=3`                          |
| an argument                                    | a string                                                            |
| a variadic argument (`<files...>`, `multiple`) | the array of strings, once                                          |

`type` and `choices` apply afterward, so neither changes it.

A value from `input` reaches a transform in the same form, so a check written
there holds for a tool call too. A string is handed over as it is. Any other
value is first judged against the declared type and then handed over as the text
argv would have held: `8080` as `'8080'`, a `yesno`'s boolean as `'yes'` or
`'no'`, a `Date` as its ISO text, and a `json` value as its JSON text. A flag
is handed its boolean and a counter its number, never `true` for a bare use. A
`multiple` option runs it once per member, and a variadic argument once over the
whole list, and not at all over an empty one. `false` for a destination a valued
option shares with a negated flag is the flag's, as `--no-x` is. The transform
runs after argv has been read, so `state.argv` already holds what argv and
earlier keys of `input` wrote.

A caller that passes `input` passes what argv would have held, not what a
transform would have returned: an already transformed value is transformed again.

The types say so:

- a `transform` on an option whose format carries a hint (`'--port <n>'`, `'--name [n]'`) takes
  a `string`, in `command()`, in `options()` and in a plain schema. A parameter annotated as
  something else, such as `(v: number)` on `'--port <n>'`, is an error;
- a `transform` on an option whose format has none takes a `boolean`, which is a flag. A
  counter's takes `true | number` and is annotated, `(v: true | number) => ...`, because the
  literal `type: 'count'` is all that tells it from a flag and TypeScript cannot give one
  and not the other a type;
- a `transform` on an argument takes a `string` or a `string[]` by its name and `multiple`
  in a `command()` call, and `string | string[]` where nothing can read them: an argument in
  a plain schema, and a `command<...>()` with explicit type arguments.

## Terminator and leftovers

`--` ends parsing. Everything after it is collected verbatim as _extra_
arguments and requires `settings.allowExtraArguments`, or parsing throws.
Verbatim means each token whole: `-- --foo=bar` is the one extra argument
`--foo=bar`, never the two the parser would have split it into.

Positional values with no matching argument definition throw unless
`settings.allowUnexpectedArguments` is set. All positional values, matched or
not, are also pushed onto `state._`. Option-like tokens are never positional
values — see [Undeclared options](#undeclared-options).

## Settings

Settings are declared on the schema, as `settings`, or passed to `main()`.
Both together are merged per key and the call wins; a key the call
leaves out, or sets to `undefined`, is the schema's. Neither object is modified, and
`state.settings` is a new object holding the result. Only the keys in the table below
land on it, and each is read once, when the settings are merged, so a getter runs
eagerly.

A built app only has the schema's: `sigil build` generates the executable and calls
`main({ schema })` itself, so settings passed in the app's own `main()` call do not
reach it. Declare them on the schema.

```js
export default {
  name: 'mycli',
  settings: { allowUnknownOptions: false },
  commands: './commands',
};
```

| Setting                    | Default           | Effect                                                                     |
| -------------------------- | ----------------- | -------------------------------------------------------------------------- |
| `allowExtraArguments`      | `false`           | Permit arguments after `--`                                                |
| `allowUnexpectedArguments` | `false`           | Permit undeclared positional arguments                                     |
| `allowUnknownOptions`      | `true`            | Collect undeclared options instead of throwing                             |
| `assertCwd`                | `true`            | Fail early if the working directory is gone                                |
| `crashes`                  | —                 | What a crash prints: `'stack'`, or one generic `'message'`                 |
| `errorHandler`             | —                 | `false` to rethrow, or a function to render errors yourself                |
| `featuresEnv`              | `<NAME>_FEATURES` | The environment variable holding the feature list, or `false` to read none |
| `helpExitCode`             | `0`               | Exit code `main()` sets after printing help                                |
| `suggestions`              | `true`            | Offer the nearest command or option a typo missed                          |

### The rest of what `main()` takes

Beside `schema` and `settings`, `main()` takes these, all optional:

| Option                     | Effect                                                                                                                       |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `argv`                     | The tokens to parse; defaults to `process.argv.slice(2)`                                                                     |
| `input`                    | Values for the command's options and arguments as data, keyed by destination; see below                                      |
| `importModule`             | Imports each module the app declared, in place of `import()`; for a test whose runner compiles what node cannot              |
| `stdout`, `stderr`         | Where this call writes help, `--version`, a formatted result and a rendered error, in place of the process's                 |
| `locale`                   | The locale to render the framework's own messages in, outranking every environment variable                                  |
| `config`, `decideFeatures` | Where a feature reads `features.<name>` from, and a function that decides features in code; see [Feature flags](features.md) |

`input` is for a caller that holds a tool call's arguments as JSON, such as an MCP
server, and would otherwise turn them back into argv, which cannot say a positional
that starts with a dash. Each value is judged as a typed one is -- its `transform`
runs as for argv (see [Value precedence](#value-precedence)), then the declared
type, `choices` and the required checks -- and a key nothing declares is
an `unknown-option` usage error. It outranks argv, the environment and a `default`
for its destination. The [README](../README.md#mainopts) has the rest.

## Sharing options between commands

Options resolve across the whole context chain, so a child command already sees
everything its parents declared — nothing has to say so, and nothing has to be
copied. A `--verbose` on the schema is the `--verbose` every subcommand reaches.

`options()` hoists a set of options out into a value, for the cases where the same
set belongs in more than one place:

```js
import { main, options } from '@ttylabs/sigil';

const global = options({
  '-v, --verbose': 'Say more',
  '--port [n]': { type: 'int', default: 8080 },
});

await main({
  schema: {
    options: global,
    commands: {
      build: {
        options: { '-w, --watch': 'Rebuild on change' },
        run({ argv }) {
          // argv.watch, and argv.verbose and argv.port from the schema above
        },
      },
    },
  },
});
```

`options()` hands back exactly what it was given. It exists for one type-level
reason: a `const` type parameter keeps `type: 'int'` from widening to `string`,
which is what makes `--port` a number rather than a string wherever the group ends
up.

### Typed argv

`command()` derives what `run()` sees from what the command declared:

```js
import { main, command, options } from '@ttylabs/sigil';

const global = options({ '-v, --verbose': 'Say more' });

await main({
  schema: {
    options: global,
    commands: {
      build: command({
        args: ['<entry>', '[extras]...'],
        options: {
          '--target [name]': { choices: ['node', 'browser'] },
          '--port [n]': { type: 'int', default: 8080 },
          '--tag [t]': { multiple: true },
          '--no-color': 'Turn color off',
        },
        run({ argv }) {
          argv.entry; // string
          argv.extras; // string[] | undefined
          argv.target; // 'node' | 'browser' | undefined
          argv.port; // number
          argv.tag; // string[] | undefined
          argv.color; // boolean
          argv.verbose; // unknown -- declared by the schema, not by `build`
        },
      }),
    },
  },
});
```

Everything the format string and the declaration say is read: the destination
after camelCase, a negated flag sharing its twin's key, `choices` as a literal
union, the data type, `multiple` as an array, and whether the key can be absent at
all. A flag is always there, and so is an option with a default or one whose
`<value>` made it required — the same rules the parser follows, because the types
are those rules written a second time.

`command()` hands back exactly what it was given, like `options()`.

### The types stop at the command that declared them

Resolution walks the chain; inference cannot. A command is typed at its own
`command()` call, and nothing at that call knows where in the tree the command will
be mounted — so what a command declares is typed, and every other key in `argv` is
`unknown`:

```js
build: command({
  options: { '-w, --watch': 'Rebuild on change' },
  run({ argv }) {
    argv.watch; // boolean
    argv.verbose; // unknown -- the schema declares it, not this command
  },
});
```

`unknown` rather than an error, because the value is genuinely there: a key this
command did not declare is one a command above it may well have. It is also not an
index signature over the declared keys — those keep their types — so the narrow
half stays narrow.

A command that wants the shared options typed declares them, by spreading the group
into its own:

```js
options: { ...global, '-w, --watch': 'Rebuild on change' }
```

which makes `argv.verbose` a `boolean`. The cost is that the command now owns a
declaration of its own: it shadows the one above it, and help lists it among the
command's options rather than under `Global options`.

### Why it is a call

A nested object literal is checked against the declared type of the property it
sits on, and checking does not re-infer that type's parameters. Only a generic
_call_ infers. So a command written as a bare literal inside `commands` keeps the
`argv` it always had — `Record<string, unknown>`, readable with no guard — and one
written through `command()` gets the narrow one.

Wrapping is optional and per command. A command with no `run`, or one whose `argv`
nobody reads, can stay a plain object.

### What inference cannot see

A command loaded lazily from a directory or a package is not known until runtime,
so it is invisible to inference by construction. An inline schema gets full
types; a lazily loaded command gets the base type. That is a property of where the
command lives rather than something to work around.

## Help

A schema gets `--help` and a `help` command for free. Both go on the root
context, because options resolve across the whole context chain: one `--help`
there answers everywhere, and `mycli build --help` describes `build` rather than
the program.

```js
await main({
  schema: {
    name: 'mycli',
    commands: {
      build: { args: ['<entry>'], desc: 'Compile the project', run: build },
    },
  },
});
```

```
$ mycli build --help
Usage: mycli build [options] <entry>

Compile the project

Arguments:
  <entry>

Global options:
  -h, --help   Show help for a command
  -q, --quiet  Suppress progress, not results
```

`help [command...]` answers the same question from the other direction, and takes
a path: `mycli help build targets` describes `targets` with the chain above it
intact, so the options it inherits are the ones that actually reach it. A name it
cannot find throws `Unknown command "…"`.

### What gets added, and what does not

Nothing is added over the top of a declaration.

| The app declares | What it gets                                             |
| ---------------- | -------------------------------------------------------- |
| nothing          | `-h, --help` and a `help` command                        |
| `-h` for its own | `--help` with no short form; the app keeps `-h`          |
| `--help`         | neither the flag nor the short-circuit — the app owns it |
| a `help` command | no `help` command from here; the app's runs              |
| `help: false`    | nothing at all                                           |

`--quiet` follows the same rule, and is off with `quiet: false`. `-v, --version` is added only
when the schema declares a `version`, and is answered before anything runs.

An app that declares `--help` itself is responsible for what `--help` does, which
is the only reading of a declaration that means anything. Its value reaches
`argv` like any other option's.

The added flag's value does not. A flag always has a value, so an added `--help`
would put `help: false` on the parsed values of every app that never asked for
it; the parser reads the flag off `state.$` instead.

### The completion command

A schema also gets a `completion` command. Given `bash` or `zsh` it prints a shell
completion script; run bare on a terminal it asks which shell and installs one. The same
rules apply: an app that declares its own
`completion` keeps it, and `completion: false` adds nothing.

```
$ mycli completion bash > ~/.mycli-completion.bash
```

Nothing is detected for it, unlike `--help` and `--version`: it is an ordinary
command with an ordinary `run`, so the parse dispatches it the way it dispatches
any other. A flag is not a command, which is why those two need detecting and
this does not.

The script is printed from this schema — the tree, every option's spellings, and
the `choices` a value is checked against — so there is nothing to declare to get
it. See the [README](../README.md#shell-completion) for what it offers and what
it deliberately does not.

### The schema command

A schema also gets a `schema` command, which prints each runnable command's input
as JSON Schema for an agent or a tool definition to read. The same rules apply
again: an app that declares its own `schema` keeps it, and `schema: false` adds
nothing.

```
$ mycli schema
$ mycli schema db migrate
```

It is an ordinary command, like `completion`, and like `completion` it answers on
an app with a required global option, because the document is printed out of the
schema rather than out of argv. A command it is given is resolved the way
`help <command>` resolves one, so a mistyped one is the same `unknown-command`
usage error with the same suggestion. See the
[README](../README.md#describing-the-app-to-an-agent) for the shape it prints.

## A typed line, split like a shell would

`splitWords()`, `wordAt()` and `quoteWord()` turn a line somebody typed into the
argv a shell would have built, and a value back into text that splits to it. They
exist for a prompt that runs commands through the parser, and they are on the root
entry. The [README](../README.md#splitting-a-typed-line) shows how they are used;
this is the grammar.

| Where          | What is read                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| outside quotes | space, tab, newline and carriage return end a word (`sh` does not end one at a carriage return; a pasted CRLF line should not carry one); `\` makes the next character part of it, whatever it is; `\` before a newline says nothing |
| `'...'`        | everything is literal, including `\`, up to the next `'`                                                                                                                                                                             |
| `"..."`        | everything is literal except `\"`, `\\`, `\$` and ``\` `` which lose the backslash, and `\` before a newline, which says nothing; a backslash before anything else stays                                                             |
| `$'...'`       | `\a \b \e \E \f \n \r \t \v \\ \' \" \?`, `\xNN` and `\NNN` as a byte, `\uNNNN` and `\UNNNNNNNN` as a code point; a run of bytes is read as UTF-8; an escape not listed, such as `\cX`, stays as typed                               |

Adjacent parts make one word, so `a"b c"'d'` is `ab cd`, and `''` is a word whose
value is the empty string. A quote that is not closed leaves the line **open**:
the last word holds what was typed of it, and `splitWords()` says which quote it
was.

**Nothing is expanded.** `$HOME`, `${x}`, `~`, `*`, `?`, `[a-z]`, `$(date)`, a
backtick substitution and `!!` are all ordinary characters of a word, and so are
`#`, `|`, `;`, `&`, `<` and `>`, which are not comments or operators here. The
prompt is not a shell, and expanding any of them would make a line mean one
thing there and another in a terminal. It follows that `quoteWord()` quotes a
word holding any of them -- and one starting with `=`, which zsh expands -- so
what it inserts means the same in a shell.
`$'...'` is read because `quoteWord()` writes it, and it is a form of quoting
that bash, zsh, ksh and POSIX.1-2024 all share rather than an expansion. `$"..."`
is not read as bash's translated string: it is a `$` and a double-quoted part.

The grammar is the same on every platform, Windows included. `cmd.exe` and
PowerShell quote differently, and the prompt is the app's own rather than the
platform's shell.

Positions are indices into the string, as `slice()` reads them, so a character
outside the Basic Multilingual Plane is two. A caller that moves a cursor by
grapheme converts at its own edge.

## Help wins over what is missing

`parse()` decides whether help was asked for after walking argv and before
validating anything, so:

```
$ mycli build --help
```

prints `build`'s help rather than `Missing required arguments: <entry>`. Asking
what a command needs and being told that you did not provide it is not an answer.

`--version` answers the same way, and `mycli deploy --version` prints the version
where `deploy` takes a required argument. That covers a missing required option
and a missing required argument, and nothing else. A value that will not coerce still throws, because it failed while
argv was being read — before there was a question to answer.

`--help` with no command named describes the program even when a default command
would have run. The default is in the context chain without argv having named it,
and answering with its screen would hide every other command there is.

### Reading the request yourself

Parsing sets `state.help` and runs no command; it never writes anything. `main()`
is what answers: it prints the screen `resolveHelp(state)` builds and resolves with
`{ ok: true, value: undefined }`, which is what a command that returned nothing resolves
with too. A caller that needs to know argv asked for help reads `state.help` in
an `afterParse` hook, which fires for every parse that produced a state. Keep the
app's own hooks and call its `afterParse` from yours, because `hooks` replaces the
whole object:

```js
let helped = false;

await main({
  argv,
  schema: {
    ...schema,
    hooks: {
      ...schema.hooks,
      async afterParse(state) {
        helped = state.help !== undefined;
        await schema.hooks?.afterParse?.(state);
      },
    },
  },
});

if (helped) {
  // the help screen is printed and no command ran
}
```

`state.help` is set only when argv asked for help: `--help`, `-h` or the `help`
command. The screen `main()` prints when an app that declares commands is given none,
or names a namespace with nothing after it, is decided after the parse, so
`state.help` is unset there and `helped` stays `false`. That run resolves
`{ ok: true, value: undefined }` like any other that returned nothing.

`main()` also sets `process.exitCode` from
`settings.helpExitCode` — `0` unless the app says otherwise, since being asked
what a command does and answering is not a failure. A value that is not an exit
code is ignored rather than assigned, because assigning it would turn printing
help into a crash.

### Option groups

An option declaring a `group` is listed under a heading of its own. The group is a
noun and help appends the word, so it reads as an options list like every other
section:

```js
options: {
  '--verbose': 'Say more',
  '--sdk [version]': { desc: 'Which SDK to build with', group: 'Advanced' },
  '--trace': { desc: 'Dump the resolution tree', group: 'Advanced' },
}
```

```
Options:
  --verbose         Say more

Advanced options:
  --sdk [version]   Which SDK to build with
  --trace           Dump the resolution tree
```

Groups appear in the order they are first seen, which is the order the schema
declared them in. A group whose every option is `hidden` is not a heading with
nothing under it.

### Contributing help sections

Some options are not the command's to own. A `build` command with per-platform
options has to describe all of them, while only the platform that was named
should actually parse — putting every platform's options in the registry would
make `--ios-version` accepted for an Android build.

A `help` hook contributes titled sections for exactly that. It is handed the
command, its registries, and the parse state, and adds sections that are _shown
and not parsed_:

```js
const platforms = {
  android: {
    title: 'Android',
    args: [{ name: '[avd]', desc: 'The AVD to launch' }],
    options: { '--device-id [id]': 'Which device or emulator' },
  },
  ios: {
    title: 'iOS',
    options: { '--pp-uuid [uuid]': 'The provisioning profile' },
  },
};

export default {
  name: 'build',
  desc: 'Builds a project',
  options: {
    '-p, --platform [name]': { choices: Object.keys(platforms), desc: 'The target' },
  },
  hooks: {
    // what help describes: every platform, or only the one that was named
    help: async ({ sections, state }) => {
      for (const [name, conf] of Object.entries(platforms)) {
        if (!state.argv.platform || state.argv.platform === name) {
          await sections.add(conf);
        }
      }
    },
    // what actually parses: the platform that was named, and nothing else
    parse: async ({ options }) => {
      const conf = platforms[/* the platform */];
      for (const [format, opt] of Object.entries(conf?.options ?? {})) {
        await options.add(typeof opt === 'string' ? { desc: opt, format } : { ...opt, format });
      }
    },
  },
};
```

```
$ ti build --help
Usage: ti build [options]

Builds a project

Options:
  -p, --platform [name]  The target (choices: android, ios)

Android arguments:
  [avd]                  The AVD to launch

Android options:
  --device-id [id]       Which device or emulator

iOS options:
  --pp-uuid [uuid]       The provisioning profile

Global options:
  -h, --help             Show help for a command
```

`sections.add({ title, args, options })` reads its declarations exactly the way
`Command.options` and `Command.args` are read — a string is the description,
`null` is a format and nothing else — and runs them through the same
initialization, so a contributed option is described exactly as a declared one:
spellings shortest first, hints, defaults, choices, `hidden`, and a negated flag
sharing its pair's row.

Handing the hook the state is the point of it being a function rather than a list
on the declaration. `ti build --help` and `ti build --platform ios --help` can
describe different things, and which is a decision for the command.

A title used twice is one section rather than two headings saying the same thing,
so two platforms that share one add to it. `Global` is not available as a title or
a group, because help writes `Global options` itself.

Sections are listed after the command's own options and groups, and before what
it inherited, in the order they were added. Only the command being described is
asked: an ancestor's sections would appear under a command that has nothing to do
with them. A contributed option shadows nothing, because nothing resolves to it.

`resolveHelp()` is what fires the hooks — `renderHelp()` is synchronous and takes
built sections as an option, so a caller doing its own rendering supplies its own
or none.

### Writing your own help for one command

`Command.help` replaces the generated screen. A string is printed as it is:

```js
{ name: 'notes', help: 'Read the manual: https://example.com/docs' }
```

A function is handed the generated screen, the command, and the state, so one
that only wants to add something does not have to rebuild the rest:

```js
{
  name: 'build',
  help: ({ generated }) => `${generated}\n\nSee the docs for the full list.`,
}
```

It may be async. Returning anything but a string leaves the generated screen
alone, which is how a function that only wants to look declines to replace it.

## Errors

`parse()` throws. `main()` catches — from the working directory check, from
`parse()`, and from the matched command's `run()`, synchronously or as a
rejected promise — and hands the thrown value to `errorHandler()`, the single
place an error becomes output:

```
$ mycli build
Error: Missing required options: --target
$ echo $?
2
```

The message and nothing else. A `CLIError`'s message is written for the person
running the CLI, so a stack trace would only bury it. The whole error is logged
through the debug logger, so `DEBUG=sigil:error` brings the stack back when you
want it. What is neither a `CLIError` nor a Node system error (`ENOENT`, `EACCES`: an `Error`
with a string `code` and a string `syscall`, printed as its message with the path
escaped) is a crash, and is printed by how the app runs ([below](#a-crash)).

`errorHandler()` sets `process.exitCode` rather than calling `process.exit()`,
so buffered stdout still flushes. The code is `1`, unless the thrown value
carries an `exitCode` that is an integer from 0 to 255 — an explicit `0`
included. A
`UsageError` carries an `exitCode` of `2`, which is why the run above exits
with it, and a plain `CLIError` carries `1`.
Anything that is not an `Error` renders too: a thrown string, an object with a
`message`, even `null`.

After an error is handled, `main()` resolves with `{ ok: false, error }`. It does not
reject: its caller is a bin script, and an unhandled rejection printing a
stack is exactly what the handler exists to avoid. `error` is the one that was
rendered -- after the `beforeError` hooks -- so a host reads whether the run failed
off the result, where `process.exitCode` is one value every concurrent call shares.

### Usage errors

Three kinds of thing go wrong, and they are not the same to the person reading
the terminal, to a script, or to a hook. **The user ran the program wrongly**:
a flag nothing declares, a missing argument, a value that is not a number.
**The program refuses, on purpose**: no terminal to draw on, a config file it
cannot read, a deploy key that has expired. Or **the program is broken**: a
`TypeError` out of `run()`, an invalid schema, a command module that will not
load.

The first two are `CLIError`s, and the error handler asks one question of what it
was handed: is it a `CLIError`? `CLIError` is the base class every deliberate
report extends, and `UsageError` is its subclass for the first kind. Both are
exported from `@ttylabs/sigil`, so a
caller can branch with `instanceof`; the third is whatever was thrown. A Node system
error that escapes a `run()` (an `Error` with a string `code` and a string
`syscall`) is the one thing that is not a `CLIError` and is still reported.

```js
import { CLIError, UsageError } from '@ttylabs/sigil';

hooks: {
  beforeError(err) {
    if (err instanceof UsageError && err.code === 'missing-option') {
      // the user left something out: not worth paging anybody
    } else if (!(err instanceof CLIError)) {
      // a crash: this one is worth paging somebody for
    }
  },
},
```

A `UsageError` exits with **2** — the code bash builtins, `getopt` and Python's
`argparse` use for "you ran me wrong" — a plain `CLIError` exits with **1**, and
a crash exits with **1** too. A `CLIError` is printed as its message with no
stack. An app subclasses `CLIError` for its own deliberate failures:

```js
import { CLIError } from '@ttylabs/sigil';

class NoSuchProject extends CLIError {
  constructor(name) {
    super(`No project called "${name}"`, { code: 'no-such-project', exitCode: 4 });
  }
}
```

`code` is optional and open-ended on a `CLIError`: a string of the subclass's own
choosing, not translated, which is present in the serialized error. It is a closed
union on `UsageError` (`UsageErrorCode`), where it is always set. `exitCode`
defaults to `1` and is an ordinary property.

The framework's own refusals are `CLIError`s: `runApp()` run without a terminal, a
prompt asked where there is nobody to answer or interrupted with Ctrl-C
(`PromptError`), the output being cut off (`The output was cut off`), a missing
working directory, a config file that cannot be read or does not parse or holds
a value its setting rejects (including the XML and YAML stores), and everything
`sigil build`, `sigil new`, `sigil add`, `sigil package` and `sigil reference` say
about what they could not do. What is **not** is an invalid declaration -- the
`TypeError` for a schema with an option nothing can type, a command module that
will not load -- which is a mistake in the program found when the schema is built,
and is a crash.

#### A crash

Anything that is not a `CLIError` or a Node system error. A system error that escapes
a `run()` -- `readFile()` on a path the user typed -- is what the file system refused,
and is printed as `Error: ENOENT: no such file or directory, open 'x.json'`, with no
stack, from source and built, and exits 1; its `code` is in the serialized form. The
path is the one Node put in the message, so the example is the POSIX form: on Windows
Node quotes the absolute path, `open 'C:\work\x.json'`, and that is what is printed. An
error with a `code` and no `syscall`, or one that wraps a system error as its
`cause`, is still a crash. From source it prints the real error, with its
real name and a styled stack: the first line in bold red, the frames inside
`node:` and `node_modules` dimmed, and a `cause` beneath a `Caused by:` heading.
Built, it prints one generic line, with no name, message or stack, and says how
to see the rest:

```
$ mycli deploy
Error: Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.
```

`settings.crashes` is `'stack'` or `'message'` and chooses between the two. Unset,
an app prints the stack, and `sigil build` bakes `'message'` into the executable
it generates, so nothing has to be set for the two to differ. `"crashes"` in
`sigil.json` changes what is baked, and a `crashes` on the schema's `settings`
wins over both. An app that bundles an entry of its own is not generated for,
so it says `settings: { crashes: 'message' }` itself. Any other value is a
`TypeError`.

A `--format json` crash is the same thing as data: built, the message is the
generic sentence and there is no `name`; from source, it is the real message and
name, never the stack.

The check is the brand a `CLIError` carries, not `instanceof`: two copies of
`@ttylabs/sigil` in one app have two classes, and an error from one must not be
printed as a crash by the other.

`err.code` says which kind of usage error it is. It is not translated, so unlike
the message it is safe to branch on:

| `code`                | What the user did                                                                    |
| --------------------- | ------------------------------------------------------------------------------------ |
| `unknown-option`      | Typed an option nothing declares, with `allowUnknownOptions: false`                  |
| `unknown-command`     | Asked `help` about a command that does not exist                                     |
| `unexpected-argument` | Gave a positional argument with nothing to take it                                   |
| `extra-arguments`     | Put something after `--` where `allowExtraArguments` is off                          |
| `missing-value`       | Gave an option that takes a value none                                               |
| `missing-argument`    | Left out a required argument, or one a prompt asks for when there is no terminal     |
| `missing-option`      | Left out a required option, or one a prompt asks for when there is no terminal       |
| `invalid-value`       | Gave a value its type rejects (`--port eight` on an `int`), or one outside `choices` |
| `unsupported-format`  | Asked for an output format the command does not present                              |

`invalid-value` covers a value from the environment as well as from argv, since
a variable somebody exported is something somebody typed. A `default` the type
rejects (`default: 'eight'` on an `int`) is a mistake in the schema rather than
in the invocation, and stays a plain `Error` -- a crash -- as does everything an
invalid schema throws. `choices` follows the same rule: a `default` outside its own
`choices` is a plain `Error` naming the option (`The default "z" for option
--mode is not one of its choices`), while a value from argv or the environment
outside them, or one an `afterParse` hook wrote over a default, is
`invalid-value`.

What `transform` and `run()` throw is yours: the parser cannot tell a
`transform` rejecting a bad value from a `transform` with a bug in it, so it
does not guess. (A string a `transform` _returns_ is a value like any other, and
the type still judges it.) Throw a `UsageError` there to have your own check reported the
way the parser's are:

```js
import { UsageError } from '@ttylabs/sigil';

options: {
  '--port <n>': {
    type: 'int',
    transform(port) {
      if (Number(port) < 1024) {
        throw new UsageError(`Port ${port} is reserved`, 'invalid-value');
      }
    },
  },
},
```

With `--format json`, the serialized error carries the same facts:
`{ "error": { "message": "...", "name": "UsageError", "code": "missing-option" } }`.
`code` is there for any `CLIError` that has one and absent for a crash, and
`exitCode` is deliberately not in the payload because the process already
carries it.

**Upgrading.** Exit code `2` for a bad invocation is a change for anything that
checked for `1`. A script that only tests for non-zero is unaffected, and a test
that asserts `ran.code` for a usage error now reads `2`. `err.name` is
`'UsageError'` rather than `'Error'`, so a check against the name changes with
it. The messages are unchanged.

### The `beforeError` hook

Every error passes through the `beforeError` hooks on its way out, whatever
threw it: a missing required option, an invalid choice, a value that will not
coerce, an unknown option, a command module that will not load, a `transform`
or a `beforeParse` hook of your own that threw, an invalid schema, and an error
from the command's `run()`. They fire inside the parse for everything it
throws, and inside `main()`'s catch for everything else. Either way they fire once.

They run before the error is rendered, before a custom `errorHandler`, and
before the `errorHandler: false` opt-out, so the error that leaves is the error
the hooks made of it, whichever way it goes out.

**A hook may observe the error, mutate it, or replace it. It may never suppress
it.**

| The hook        | Effect                                                                                |
| --------------- | ------------------------------------------------------------------------------------- |
| returns nothing | The error is unchanged — this is the observing case                                   |
| returns a value | That value is the error from there on, for the hooks after it too                     |
| mutates `err`   | The change sticks; it is the same object                                              |
| throws          | Logged under `DEBUG=sigil:error` and skipped; the error it was handed stays in flight |

Suppression is deliberately not on that list. It would have to mean something
different at every throw site — what does `parse()` return when the argv it was
given is unusable, does the command still run, what is the exit code — and a
rule that cannot hold everywhere is worse than no rule. An error that has been
raised gets reported. What a hook gets to change is _which_ error that is:

```js
await main({
  schema: {
    hooks: {
      beforeError: (err, state) => {
        if (err?.code === 'ENOENT') {
          return new CLIError(`${state?.cmd?.name ?? 'cli'}: no such file or directory`);
        }
      },
    },
  },
});
```

A replacement carries the parse state along with it, under the same
`ErrorState` symbol, so swapping the error out does not cost the renderer its
usage line. That is a reason to replace an error with an `Error`: a string, or
anything else that cannot carry a property, arrives at the handler with no
state and so with no usage line.

Commands declare `beforeError` hooks too. They fire innermost command first,
then outward along the context chain, and the schema's own hooks last — the
direction the error itself travels — and each hook is handed whatever the hook
before it made of the error. A hook listed twice, which is what the schema's
hooks would be if the context chain were walked naively, still fires once.

Both arguments are as wide as the truth: anything at all can be thrown, and an
error raised before parsing produced a state arrives without one.

```ts
type BeforeErrorHook = (err: unknown, state: ParseState | undefined) => unknown;
```

### Handling errors yourself

| `settings.errorHandler` | Effect                                                 |
| ----------------------- | ------------------------------------------------------ |
| unset                   | Built-in handler renders and sets `process.exitCode`   |
| `false`                 | `main()` rethrows; nothing is written, no code is set  |
| a function              | Replaces the handler; it owns output and the exit code |

A custom handler that throws rejects `main()`. That is a bug in the handler,
and swallowing it would leave nothing at all reporting the original error.

```js
await main({
  schema,
  settings: {
    errorHandler(err, { state }) {
      console.error(`${state?.cmd?.name ?? 'cli'}: ${err.message}`);
      process.exitCode = 2;
    },
  },
});
```

### Rendering more than the message

`errorHandler(err, opts)` takes a `render` function, which is how an app adds a usage
line or color to what is printed:

```js
import { errorHandler, renderError } from '@ttylabs/sigil';

errorHandler(err, {
  render: (err, { state }) => `${renderError(err)}\n\n${usageFor(state?.cmd)}`,
});
```

The renderer is handed the `ParseState` on `ctx` whenever there is one, which
is where the matched command — and therefore the usage line — comes from. That
includes a parse error: the errors that most want a usage line are exactly the
ones that stop `parse()` from returning, so `parse()` stashes its in-flight
state on the error it throws, under the exported `ErrorState` symbol from
`@ttylabs/sigil`, stored non-enumerably, and `main()` reads it back. Only an
error thrown before there is a state at all — invalid parse options, an invalid
schema — arrives without one. A renderer that throws falls back to the default one,
so a broken renderer cannot swallow the error it was given. `opts.stderr`
redirects the output, which is mostly there for tests. A `write` that throws
is swallowed — rendering an error must not raise a second, worse one — and an
asynchronous `EPIPE` arrives as an `error` event on the stream, which `main()`
listens for before it parses anything, so a reader that went away ends the
output quietly.

## Differences from Commander and yargs

Much of this parser's test suite is a port of Commander's and yargs-parser's,
so the places they disagree are known and deliberate. If you are coming from
Commander, these are the ones that will bite:

| Behavior                        | Commander                        | Here                                     |
| ------------------------------- | -------------------------------- | ---------------------------------------- |
| `<value>` in an option format   | value required when option used  | **option itself** is required            |
| Unspecified flag                | `undefined`                      | `false` (`true` when negated)            |
| `--opt` with no value           | `true`                           | error: `Missing value for option --opt`  |
| `--opt` when option required    | error                            | error                                    |
| Bare positional name `foo`      | required                         | optional                                 |
| Value that looks like an option | error                            | taken, unless it is a declared option    |
| Negative numbers                | number-shaped check              | just a value nobody declared             |
| Undeclared option               | error                            | collected onto `argv`                    |
| String `default`                | used as-is                       | coerced to the declared type             |
| Option format strictness        | one short, one long              | extras become aliases; bare word allowed |
| Repeatable option               | `<v...>` eats consecutive values | `multiple` collects repeated uses        |
| `...` in an option hint         | makes the option variadic        | rejected; only arguments are variadic    |
| `-p=value`                      | value is `=value`                | value is `value`                         |
| `-0`                            | negative zero                    | undeclared short option `0`              |

Coming from yargs-parser, the difference that matters most is that this parser
is schema-driven and yargs-parser is not — it infers everything from argv:

| Behavior               | yargs-parser              | Here                                    |
| ---------------------- | ------------------------- | --------------------------------------- |
| Short group `-cats`    | always expanded           | expanded only against a schema          |
| `--no-moo`             | `moo: false`              | `noMoo: true` unless declared           |
| `--n1 -33`             | `n1: -33`                 | `n1: true`, `-33` left positional       |
| Destinations           | every spelling and alias  | one camelCase destination               |
| `state._`              | values are type-guessed   | raw strings                             |
| `--foo` with a default | falls back to the default | error: `Missing value for option --foo` |
| Repeated `--multi`     | collects into an array    | last wins, unless `multiple`            |

The reasoning for each is in the deliberate-decisions list in `AGENTS.md`.

## Hooks

Schema-level hooks are functions on `schema.hooks` -- one each, not a list:

| Hook               | When                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------ |
| `init`             | When the schema is initialized into the root command — before `beforeParse`          |
| `beforeParse`      | Before argv is walked                                                                |
| `afterParse`       | After the values exist, before any of them is judged                                 |
| `afterRun`         | After the matched command's `run()` returned or threw — see below                    |
| `beforeError`      | On the way out of any error — see [Errors](#errors)                                  |
| `help`             | Before the root's own help is rendered — see [sections](#contributing-help-sections) |
| `subcommandLoaded` | After one of the root's own subcommands has loaded — see below                       |

The schema is the root command, so `init` and `help` are the ones a command has,
with the same parameters. `parse` is declared too, but it fires when argv matches
a command and a run's own root is never matched: it runs only for a schema that
a host mounts as an extension, which is the command argv matched.

Command-level hooks live on `command.hooks`:

| Hook               | When                                                                      |
| ------------------ | ------------------------------------------------------------------------- |
| `init`             | When the command is initialized                                           |
| `parse`            | When the command is matched during parsing                                |
| `help`             | Before its help is rendered — see [sections](#contributing-help-sections) |
| `afterRun`         | After its own `run()` returned or threw, before the schema's — see below  |
| `beforeError`      | On the way out of any error, before the schema's own hooks                |
| `subcommandLoaded` | After one of its own subcommands has loaded — see below                   |

A command hook is called with `{ cmd, ...cmd[Internal] }`, so it is handed the
initialized command along with the registries the parser reads — see below for
what it may change.

`afterRun` is the one that fires outside `parse()`: `main()` fires it once the
matched command's `run()` has returned **or thrown**, innermost command first
and the schema last, before the `beforeError` hooks of that same `main()` call.
It is handed `{ cmd, result, ms, state }`, where `result` is
`{ ok: true, value }` or `{ ok: false, error }` and `value` is what `run()`
returned, which is the `value` `main()` resolves with too. It fires only for a command
that **ran**: a run answered by `--help` or `--version`, a command with no
`run`, and a parse that failed reach no `afterRun`.

It returns nothing and the result it is handed is frozen, so it cannot turn a
failed run into a successful one — there is deliberately no `catch`-as-recovery
hook, for the reason `beforeError` may not suppress an error. A hook that throws
is reported under `DEBUG=sigil:run` and the next one still runs. See
`packages/sigil/README.md` for the worked example.

Two things that both want to happen at one hook go in one function, or wrap the
one that is already there:

```js
const previous = cmd.hooks.parse;
cmd.hooks.parse = async (data) => {
  await previous?.(data);
  // ...and yours
};
```

The command's `hooks` object is a copy, so replacing one on the command a hook
was handed does not reach back into the declaration and change what every later
parse of that schema does.

### The `subcommandLoaded` hook

A command declared with a `path` or a `load` is a placeholder until it is
matched, so what it really is — its description, its options, its own
subcommands — is not knowable to anything above it until the module arrives.
`subcommandLoaded` is the moment it becomes knowable. It fires on the command
that **declared** the subcommand, once per subcommand, with the loaded command in
hand:

```js
commands: {
  db: {
    hooks: {
      async subcommandLoaded({ cmd, parent }) {
        // cmd is `migrate`, loaded; parent is `db`
        await cmd[Internal].options.add({ format: '--dry-run' });
      },
    },
    commands: { migrate: { load: () => import('./migrate.js') } },
  },
}
```

An option added there is matchable on that same parse, like one an `init` hook
adds — so this is how a parent gives every subcommand a flag it could not have
declared for them in advance.

There is deliberately **no** hook around a command's own load. A command has to
be loaded before anything of its own can fire, so its module body and its `init`
hook already _are_ that moment; the direction that had nothing is a parent
watching its children.

**The schema is the root command.** `parse()` builds it from a copy of the
schema, so a `subcommandLoaded` on the schema fires for every top-level command
through the same mechanism rather than a second one — which is why the hook
appears in both tables above and there is only one rule to remember.

It fires:

- after **both** halves of a load. A directory command reads its own level
  before its module is fetched, so "loading a command" is two events, and the
  command is only final after the second.
- for a command with **no module at all** — an inline `run`, or a namespace
  directory with no `index`. The alternative is a parent that sees some of its
  subcommands and not others according to how each happened to be declared.
- when `help <command>` loads a command to describe it, which is a load like any
  other.
- for a `default` command, which argv never named.

That includes the `help` command the framework adds, on a parse that named it —
it is an ordinary registered subcommand of the root.

#### Replacing the subcommand

Return nothing and the loaded command stands; mutate it in place to adjust it.
Return a command and it replaces the one that loaded, the way `beforeError`
replaces an error:

```js
subcommandLoaded({ cmd }) {
  return { desc: cmd.desc, run: wrap(cmd.run) };
}
```

A replacement may be an initialized command or a plain declaration. A
declaration keeps the replaced command's name unless it brings its own, and its
relative paths resolve against the **declaring** command's directory, because the
hook is that command's code.

It may not carry a `path` or a `load`, and that throws. This fires past the
fetch, so nothing would read one — a command whose module was never imported
would reach the parse looking perfectly valid.

A throw propagates, the way an `init` hook's does. The command is already marked
loaded by then, so a hook that fails does not cause the module to be imported a
second time.

## Changing a command from a hook

A command is initialized once, and what the parser reads afterwards is the
`Internal` state, not the declaration. So a hook changes a command through the
registries it is handed, never through the command's own properties:

| To do this       | Use                                        |
| ---------------- | ------------------------------------------ |
| Add an option    | `await options.add({ format: '--x [v]' })` |
| Change an option | `options.get('x')!.choices = [...]`        |
| Add an argument  | `args.push('[entry]')`                     |
| Add a subcommand | `await commands.add({ name: 'go', ... })`  |

Those take effect immediately: the registries are what a parse walks, and an
`init` hook runs before any argv is read, so an option it adds is matchable on
that same parse.

`commands.add()` and `options.add()` answer with a promise, so `await` them: a
declaration a hook never awaits may not be registered when the parse reaches it.
`args.push()` is synchronous. Each also takes what is already built, and each
refuses a bad value with a code. Two limits: only `push()` takes a declaration and
holds the list to its rules (a variadic argument last, an optional one before a
required one made required), so add an argument with `push()` and do not reorder
the list afterwards -- `unshift()`, `splice()` and an assignment by index take
only what is already built and apply no rule; and a relative `path` in a subcommand's declaration is read from the working directory,
as an inline schema's is.

`cmd.args`, `cmd.commands`, and `cmd.options` are something else — they are the
declaration as it was given, copied so a consumer editing one is not editing
their own schema. The parser never looks at them again, and their shape differs
from the registries on purpose: an inline `<arg>` in the command name, a
subcommand still waiting on its module, and an option's parsed names, aliases,
and data type only exist on the internal side.

So those three properties are **read-only**. Assigning one, deleting one, or
adding an entry to one throws, rather than appearing to reconfigure a command
that has already been built:

```js
cmd.options = { '--extra [v]': null }; // throws
cmd.options['--extra [v]'] = null; // throws
delete cmd.args; // throws
```

Everything else about a command is a plain property. An option or an argument
the registry hands back is a plain object too, so editing one in place is a
supported way to reconfigure it — with one line drawn through its properties:

| Property                                                          | After init                                                 |
| ----------------------------------------------------------------- | ---------------------------------------------------------- |
| `choices`, `default`, `multiple`, `required`, `transform`, `type` | Read on every parse — editing one takes effect             |
| `complete`                                                        | Read when a completion is asked — editing it takes effect  |
| `desc`, `hidden`, `hint`                                          | Carried for the help screen; the parser does not read them |
| `alias`, `env`, `format`, `name`, `negate`                        | Read once, at init — **read-only**, assigning throws       |

The last row is everything the registry was built from: the spellings an option
answers to, its camelCase destination, and the environment variables it falls
back to are all resolved by the time `init*()` returns. Moving one afterwards
could only mislead, so it throws and names the way through — declare another
option or argument and `add()` or `push()` it.

One thing the first row does not cover: whether `choices` is present at all is
read once, because an option with choices is not a flag. Editing the values in
a `choices` array is live; adding a `choices` array to an option that did not
declare one does not turn it into an option that takes a value. The same is true
of `complete`.

Nor does it cover a negated twin's `default`. When an option and its negated
twin share a destination the valued twin owns the default, and which one owns
it is settled when the registry links the pair — before any `init` hook runs.
So editing `default` on the valued twin is live as the table says, while
editing it on the negated twin has no effect. Declare the default on the
valued twin instead.

## Parse state

Every hook is handed a `ParseState`, and so is a command's `run()`. `main()` does not
resolve with one: it resolves with a `RunResult`, which carries what the command
returned or the error that was handled. (A parse that was refused has no state to hand
a `run()`, though `beforeError` hooks are given the one the parse died with.)

| Field         | Description                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| `argv`        | Resolved values, keyed by camelCase destination                                                        |
| `_`           | Every positional value, in order                                                                       |
| `$`           | The classified token stream — see below                                                                |
| `$orig`       | The original argv                                                                                      |
| `cmd`         | The innermost matched or default command, if any                                                       |
| `contexts`    | The context chain, innermost first                                                                     |
| `env`         | The environment used for fallbacks                                                                     |
| `format`      | The output format argv selected, by name; set only when a command that opted in was asked for one      |
| `help`        | Set when argv asked for help: `--help`, `-h` or the `help` command                                     |
| `input`       | The `input` `main()` was given, as passed                                                              |
| `quiet`       | Set when argv asked for no progress                                                                    |
| `passthrough` | What followed a [passthrough](#a-command-that-claims-the-rest-of-argv) command's name; unset otherwise |
| `schema`      | The schema, exactly as it was given                                                                    |
| `settings`    | The settings in effect: the schema's, with the call's laid over them                                   |
| `version`     | The version to print, set when argv asked for it; `main()` writes it and runs nothing                  |

Each entry in `$` is classified as one of `Command`, `Option`, `UnknownOption`,
`Extra`, `Passthrough` or `Unknown`, the last being a positional value.

The entries are types exported from `@ttylabs/sigil`, and `ParsedValue` is the union of them.
Each is a `ParsedBase` -- the `inputs` that made it, the token as typed in `orig`, and its
`type`, a `ParsedType` -- and adds what its kind has: a `ParsedCommand` the matched `cmd`, a
`ParsedOption` the `option` and its `value`, a `ParsedUnknownOption` the `dest` it was written
to and its `value`. `ParsedExtra` is a token after `--`, `ParsedPassthrough` is everything after
a passthrough command's name, and `ParsedUnknown` is a positional value; none of the three adds
a field.

## The schema is read, never written

`main()` never writes to the schema it is given. The parsed command name, the
`hidden` flag, normalized arguments, the data type an option format implies,
and the `Internal` state all land on objects the parser builds for itself, so:

- The same schema object can be parsed any number of times, with different
  argv each time, and every parse sees what the first one saw.
- A schema can be frozen — `Object.freeze`, deeply — and still parse.
- A schema can be shared between CLIs, or exported as a module constant,
  without one consumer's parse changing what another one sees.
- A lazily loaded command module is merged into a copy. The ESM loader hands
  the same object to every importer, so writing the placeholder's name and
  aliases into it would outlive the parse.

`state.schema` is therefore the caller's own object, unchanged. The
initialized form of it is the outermost entry of `state.contexts`, whose
`Internal` state carries the built registries.

Every array a declaration carries is copied with it — `alias`, `args`,
`choices`, `default`, `env`, the hook lists, and anything custom — as is an
array `default` on its way to `argv`. So nothing the parser hands back can be
appended to and have that reach the declaration, whether it is reached from an
`init` hook or from the parse state afterwards.

The copy is shallow beyond that. A `run` handler, a `transform`, an object used
as a `default`, and the argument and option declarations sitting inside
`cmd.args` and `cmd.options` are the very ones that were declared; cloning a
function is not something a library can do. The parser never writes to any of
them, but a consumer who reaches into one and mutates it is mutating their own
schema — and is not changing the parse either, since the parser reads the
normalized copies in the registries. The containers holding them are frozen, so
replacing an entry throws instead; see "Changing a command from a hook".
