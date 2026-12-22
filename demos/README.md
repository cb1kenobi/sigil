# Demos

Small runnable examples, one idea each. Every file is plain JavaScript and
imports `@ttylabs/sigil` by name, so what you read is what you would write in an app.

```sh
pnpm build            # the demos import the built output
node demos/parser/01-hello.js
```

Each file opens with the commands worth trying. The parser demos run a sample
argv when you give them none, so they do something on their own — pass your own
arguments and yours are used instead.

Almost every schema here says `completion: false, schema: false`, which is the
opt-out for the shell-completion and JSON Schema commands `parse()` adds to every
app. They are off because no demo is **about** them, so on a `--help` screen each
is a row the file did not write — where `help` stays, because `07-help.js` is
about exactly that. One demo keeps them and that is the interesting one:
`10-palette.js` lists `completion` and `schema` because the palette reads the
**registry** rather than the declaration, so the commands the app never declared
are the rows that prove it.

## The parser

|                                                                |                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------- |
| [`parser/01-hello.js`](parser/01-hello.js)                     | The smallest thing that works                                       |
| [`parser/02-options.js`](parser/02-options.js)                 | Flags, values, types, defaults, `env`, choices, repeats, negation   |
| [`parser/03-arguments.js`](parser/03-arguments.js)             | Required, optional, and variadic positionals                        |
| [`parser/04-subcommands.js`](parser/04-subcommands.js)         | Nesting, aliases, hidden commands, and how options resolve          |
| [`parser/05-default-command.js`](parser/05-default-command.js) | A single-command CLI                                                |
| [`parser/06-lazy-commands.js`](parser/06-lazy-commands.js)     | Commands read from a directory, loaded when matched                 |
| [`parser/07-help.js`](parser/07-help.js)                       | Groups, contributed sections, and writing your own                  |
| [`parser/08-hooks.js`](parser/08-hooks.js)                     | Watching a parse, adding an option mid-parse, rewriting an error    |
| [`parser/09-errors.js`](parser/09-errors.js)                   | The default handler, your own, and catching it yourself             |
| [`parser/10-palette.js`](parser/10-palette.js)                 | A command palette generated from the command registry               |
| [`parser/11-dispatch.js`](parser/11-dispatch.js)               | Re-routing and executing one command from another                   |
| [`parser/12-formats.js`](parser/12-formats.js)                 | `--json` and `--format`, out of one value with no two-answer branch |
| [`parser/13-topics.js`](parser/13-topics.js)                   | `topicSeparator: ':'`, and the value it refuses to eat              |
| [`parser/14-telemetry.js`](parser/14-telemetry.js)             | One event per run from `afterRun` and `beforeError`, nothing typed  |
| [`parser/15-features.js`](parser/15-features.js)               | A feature: a command and an option absent until it is switched on   |
| [`extensions/01-host.js`](extensions/01-host.js)               | A host that mounts a sigil app, a script and a binary as commands   |

Two worth running with `--help` to see what the screen does:

```sh
node demos/parser/07-help.js build --help     # groups and a contributed section
node demos/parser/06-lazy-commands.js --help  # commands listed by name alone
```

The palette is a `default` command whose `run()` opens it, which is how one is
reached idiomatically: the context chain a `run()` is handed is what the palette
is scoped to, and `main()` already dispatches whatever argv it answers with.
Type to filter, Enter to run, Escape to dismiss — and try `up`, which is
`migrate`'s alias and ranks it without being shown. It needs a terminal on
**both** sides, because the query is read off stdin and drawn to the terminal's
output; piped it prints the catalog it would have offered and exits 0:

```sh
node demos/parser/10-palette.js | cat
```

Every line of that came out of the registry the parser built. `db` is absent
because it is a namespace with nothing to run, `internal` and the palette itself
because they are hidden, `--verbose` because it is optional, and `--steps`
because it is required and has a default, so the parse already answers for it —
four rules the palette did not have to invent.

`11-dispatch.js` is the other half of that, and the one a palette inside a
long-running app actually needs: one command **re-routing** to another, and one
**executing** another as a step of its own work. Both are a list of tokens and a
`main()` call, which is the interface on purpose — it is the one path that
applies defaults, coercion, `choices`, `transform`, the hooks and a lazy load.
You never touch `process.argv` and you never build a string.

```sh
node demos/parser/11-dispatch.js shortcut
```

`12-formats.js` run bare walks every one of the command lines in its own header,
in order, with each one's point above it and the exit code printed where there is
one — which is the only way to see the design rather than read it, since any
single run shows one presentation of it:

```sh
node demos/parser/12-formats.js
```

It is also the one to run piped, because that is the half a screen cannot show:

```sh
node demos/parser/12-formats.js list --json | jq .total
node demos/parser/12-formats.js list --format csv
node demos/parser/12-formats.js report --json | jq .total   # table still on screen
node demos/parser/12-formats.js boom --json
node demos/parser/12-formats.js boom --format csv
```

The last one is there because a serializer an app writes is handed **both** of a
run's two answers: the data on success and `{ error: { message, name } }` on
failure. One written only for the data loses the error without saying so, which
is what the first version of that demo did.

Every command in it computes one value and returns it, and which presentation
reaches the terminal is the framework's — so there is no `if (json)` anywhere in
it. What the framework cannot decide is where a command's **own** human form
goes, because stdout belongs to the serializer once a format is selected, and
`list` and `report` are the two honest answers: one asks `state.format` whether
to draw, which is a question about presentation rather than the two-answers
conditional the design deletes, and the other writes to stderr so both can be on
screen at once. `watch` declares no `format`, so `--json` is not one of its
options at all.

`13-topics.js` is the one to run several ways, because the claim is that three
spellings of one path are one path:

```sh
node demos/parser/13-topics.js db:migrate:up --steps 2
node demos/parser/13-topics.js db migrate up --steps 2
node demos/parser/13-topics.js db:migrate up
node demos/parser/13-topics.js db:migrate --help        # the usage line reads in colons
```

The three that matter are the ones where nothing happens. `fetch
http://example.com` and `fetch localhost:8080` are values that hold a colon,
which is the ordinary case the split has to survive, and `db:bogus` is the
sharp one: `db` really is a command, and the token is still left whole, because
a path that resolves half way is not a path. Taking `db` there would leave
`bogus` to land on whatever argument `db` declares.

That one is worth running. It reaches a sibling through the registry and calls
its `run()` directly, which is the obvious shortcut and is silently wrong twice
over: handed the caller's own state, the sibling sees none of its own options
and does not know which command it is; handed a patched one, the declared
default is never applied and `choices` is never consulted. Then `deploy`, which
is deferred, settles it — the registry holds a placeholder with no `run` at all,
so for a lazily loaded command the shortcut is not wrong but impossible, and a
parse is what loads it.

## Translating

|                                                    |                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`i18n/01-translating.js`](i18n/01-translating.js) | A translated string, plurals, a prompt's vocabulary, and the locale changing mid-run |

The English sentence _is_ the catalog key, so there is nothing to invent and
nothing to look up:

```sh
node demos/i18n/01-translating.js
LANG=de_DE.UTF-8 node demos/i18n/01-translating.js
SIGIL_LOCALE=pl node demos/i18n/01-translating.js   # four plural forms
```

Four things in one screen. `__` is a tagged template whose key is the English
with its slots numbered, and the German **reorders** them — `Copied {0} to {1}`
becomes `Nach {1} wurde {0} kopiert`, which is the whole reason numbered slots
beat `%s`. `__n` takes two forms and selects with `Intl.PluralRules`, so Polish
gets four categories with no grammar written for it, German two, and Japanese
one — which is why a plural entry may be a plain string rather than an object.
And `setLocale()` runs four times, which is what an app does once it has read
its config.

The fourth is a prompt's own vocabulary, printed rather than prompted so that
this demo still needs no terminal. A yes-or-no hint **is** the keys it reads, so
one entry decides both and there is no second place for a translator to
contradict themselves:

```
en            confirm draws (Y/n)          yes: y      no: n
de  j/n       confirm draws (J/n)          yes: j y    no: n
pl  tak/nie   confirm draws (Tak/nie)      yes: t y    no: n
ja  はい/いいえ   confirm draws (はい/いいえ)   yes: は y   no: い n
```

The key is each half's first **code point**, so a half may be a whole word and
the key is still one character of it. `y` and `n` keep working on top of
whatever the entry named — and are named once rather than twice where the entry
already used them, which is why Polish has one `n`. What does _not_ move is
`argv`: `type: 'yesno'` accepts `y`/`yes`/`n`/`no` in every locale, because a
value in a shell script must not mean something different under another `LANG`.

The thing to notice is what does **not** happen: nothing already printed
changes. A string is translated where it is built, so each line is in the locale
that was in effect when it was written. That is also why a parse error and
`--help` are always in the environment's locale — both happen before a command
runs, so an app whose parse failed never got to read its config.

`--help` comes out of the same catalog with no second mechanism, and the
Japanese one is deliberately partial so you can see what that does:

```sh
LANG=de_DE.UTF-8 node demos/i18n/01-translating.js --help   # fully German
SIGIL_LOCALE=ja node demos/i18n/01-translating.js --help    # falls back whole
```

A missing key renders the English sentence it was keyed on, silently, because a
partial catalog is the normal state of a translation and `[missing: …]` would
replace a working message with a broken one. What is loud is `sigil check`,
which compares the key sets both ways — so a reworded English sentence shows up
as one missing key and one orphan.

## Config

|                                              |                                                                                                             |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [`config/01-layers.js`](config/01-layers.js) | The layer stack, the merged read, a schema, the environment on top, and what `set()` does to one layer      |
| [`config/02-xml.js`](config/02-xml.js)       | A store from another package in the same stack, and the two refusals the interface exists for               |
| [`config/03-yaml.js`](config/03-yaml.js)     | The second one, which writes properly — anchors, merge keys, and a version that changes what a scalar means |
| [`config/04-watch.js`](config/04-watch.js)   | Reloading when a file changes, the diff it publishes, and surviving our own atomic write                    |

```sh
node demos/config/01-layers.js
PORT=3000 node demos/config/01-layers.js     # a variable beats every file
node demos/config/01-layers.js --bad         # what a wrong value says
```

One merged view over an ordered stack. A setting's environment variable wins,
then the layers from last to first, then the setting's `default` — written as a
single chain because that is the only form in which a precedence rule can be
read. `set()` mutates **one** layer rather than the merged view, because a
merged value has no single home to write to, and `get()` hands back a frozen
value, because mutating a computed one would change what a later `get()`
answers while changing no layer.

The other two are the ones that are not about config at all:

```sh
node demos/config/02-xml.js
PORT=3000 node demos/config/02-xml.js        # the environment still wins
```

`ConfigStore` is public API so that a store nobody in this repository wrote can
be _correct_ rather than merely compile, and
[`@ttylabs/config-xml`](../packages/config-xml) is the first one from outside.
It needed **no change to that interface** — what it needed was the store kit,
the six exports `@ttylabs/sigil/config` publishes for exactly this. So the
thing to watch is that nothing past the layer list asks which format a layer
is: an XML file sits under a JSON one and is shadowed by it at the same path.

That last clause is the whole of the mapping. An attribute and a child element
are the **same setting at the same path**, so `<server port="8080"/>` and
`<port>8080</port>` are one thing:

```
<config mode="production">        mode          'production'
  <server port="8080">            server.port   '8080'
    <host>0.0.0.0</host>          server.host   '0.0.0.0'
```

The obvious alternative is a reserved key — `_attributes`, `$`, `@_`, which
xml2js and fast-xml-parser both use — and it is wrong for a reason that has
nothing to do with spelling: a sentinel puts one setting at **two paths
depending on the format of the layer it came from**, so an XML system default
would stop being shadowed by the JSON user file above it. The precedence chain,
broken by a layer's format, is exactly what a store interface exists to hide.

XML has no scalar kinds, so every value in that file is text and the schema is
what turns `"8080"` into `8080` — through the parser's own `transformValue()`,
which is why `--port=off`, `PORT=off` and an XML `off` cannot come to mean three
different things.

Then the two refusals, which are what the interface is really for. The write
walks the DOM and puts back only what changed, so the declaration, the comment,
the indentation and a self-closing tag all survive a `save()` that moved two
tokens. `canRepresent()` is the store saying what the format cannot hold —
asked at the `set()` that wrote the value rather than discovered by a `save()`
in an exit handler, which is why it is synchronous. And `wouldLose` is the
other direction: a write either preserves everything it was not asked to change
or it **names what it would lose and refuses**, with `lossy: true` as the
deliberate way past. The built-in stores never report a loss, so these two
demos are the only places in the repository where that rule can be seen firing.

```sh
node demos/config/03-yaml.js
PORT=3000 node demos/config/03-yaml.js       # the environment still wins
```

The third is the **second** external store, and that matters more than either
format: one implementation proves an interface is writable, two prove it is not
shaped around the first one. [`@ttylabs/config-yaml`](../packages/config-yaml)
needed no change to the interface either.

What it shows that the XML one cannot is the three things only YAML has. A
**version** that changes what a scalar means — the famous row is `yes` becoming
`false`, the Norway problem, and the two that would actually bite a CLI config
are `017` and `12:30`, because a file mode and a time are each a different
number under YAML 1.1. **Anchors and merge keys**, read: `<<: *d` is three
settings at three paths and `worker: *d` is the same map again. And a write
that **refuses** rather than guessing, three times over, because each of the
three would be wrong in a different way — `setIn()` through an alias throws an
internal error, `deleteIn()` of a merged key answers `false` and changes
nothing, and editing an aliased anchor moves a path nobody claimed.

It is also the one store whose `canRepresent()` is **wider** than JSON's:
`Infinity` is `.inf`, and a padded string, a control character and a lone
surrogate each round-trip through a real file, where XML refuses the whole
class. That is the format rather than a preference, in both directions.

```sh
node demos/config/04-watch.js
```

The fourth watches. It writes its own files and then changes them the way an
editor that saves atomically does — a temp file and a rename — which is the
thing a naive watcher does not survive: a rename swaps the inode, so
`fs.watch(file)` is watching a file nothing will ever write to again. Measured
on macOS, a file watch saw the first rename and **nothing** for the second,
where a watch on the directory saw both.

What it shows beyond that is the half that makes watching worth having: a
handler is handed **a diff rather than the fact of a change**, so a change in the
system file that the user file **shadows publishes nothing at all** — the one
thing a per-file watcher can never tell you. And our own `save()` publishes
nothing either, because the value read back is the one just written, which is
better than suppressing events for a window after a write: that would also
swallow somebody else's write in the same window.

It takes a few seconds, because every step that expects a change **awaits** a real
filesystem event and **throws** if it never comes — so a watcher that is wholly
dead fails the demo rather than printing "nothing was published" six times
and exiting 0. A step that expects silence can only wait, and what confirms the
watcher survived it is the next step's own change arriving, since the steps run
in order. The one line in it that is not about the feature is the warm-up loop: a
watcher written to in the moment after it is created can lose its event, measured
at about 3% under heavy parallel load, so the demo makes one throwaway change and
waits for it rather than reporting a silence that is not one. The other is a
second `fs.watch` on the same directory: on a machine whose event stream stalls
the platform reports a write late or not at all, and a step it never reported is
printed as such and carried on from rather than blamed on the watcher, which is
the same `fs.watch` and cannot have been told either. A dead watcher on a live
platform still throws.

## MCP

|                                        |                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [`mcp/01-server.js`](mcp/01-server.js) | An app's commands as MCP tools, by adding one command, and a client calling them, a progress bar and a prompt included |

```sh
node demos/mcp/01-server.js                     # it starts itself as a server and calls it
node demos/mcp/01-server.js mcp                 # the server itself, for a real client
claude mcp add sigil-ops -- node "$PWD/demos/mcp/01-server.js" mcp
```

[`@ttylabs/mcp`](../packages/mcp) turns an app into an MCP server with one entry
in its `commands`: `mcp: mcpCommand()`. Every command that runs is a tool, named
after its path (`cache clear` is `cache_clear`); its options and arguments are
the tool's input schema, the same JSON Schema `mycli schema` prints; and what it
declares about running it -- `readOnly`, `destructive`, `idempotent` -- are the
tool's annotations, which is what a client reads before asking whether to run it.

Run with no arguments, the file is its own client. It starts itself with `mcp`,
speaks JSON-RPC over the pipe and prints each exchange: the handshake, the tool
list, and the calls below. What a command returns is the call's `structuredContent`;
what a command prints is its answer when it returns nothing, and never reaches
the protocol stream, because each call runs in a child process of its own; and a
usage error comes back as `isError` with its `code`, so an agent can tell a call
it got wrong from a command that broke.

The `sum -5 12 30` call is the one to look at. Arguments travel as data rather
than as a rebuilt command line, so `-5` arrives as a number. From the command
line the same app cannot take it at all -- `sum -- -5 12` is
`Extra arguments are not allowed`, because what follows `--` is extra arguments
rather than positionals -- which is the reason the server does not rebuild argv.

`deploy` is the command a terminal would draw: a `select()` for the region and a
progress bar. A tool call has no terminal, so the bar is sent as
`notifications/progress` -- to a client that asked for it with a `progressToken`
-- and the prompt is asked of the client's user as `elicitation/create`, with the
choices as the schema's `enum`. Three calls show the three answers a prompt that
names `--region` can get: elicited where nothing answered it, skipped where the
call passed `region`, and, to a client that cannot elicit, the usage error that
says what to pass, exactly as a run without a terminal gets.

## Components

|                                                                                          |                                                                                        |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [`components/01-spinner.js`](components/01-spinner.js)                                   | Work whose length is not known                                                         |
| [`components/02-progress.js`](components/02-progress.js)                                 | Work whose length is                                                                   |
| [`components/03-table.js`](components/03-table.js)                                       | Columns that line up, whatever is in them                                              |
| [`components/04-prompts.js`](components/04-prompts.js)                                   | Text, password, select, multiselect, confirm, multiline                                |
| [`components/05-live-region.js`](components/05-live-region.js)                           | A string frame repainted in place, on its own                                          |
| [`components/06-ansi-and-wrap.js`](components/06-ansi-and-wrap.js)                       | Styling, wrapping, and display width                                                   |
| [`components/07-typewriter.js`](components/07-typewriter.js)                             | Text that arrives rather than appears                                                  |
| [`components/08-large-text.js`](components/08-large-text.js)                             | Banner text, and the `.flf` format behind it                                           |
| [`components/09-decrypt.js`](components/09-decrypt.js)                                   | Text that jumbles, then resolves into itself                                           |
| [`components/10-qrcode.js`](components/10-qrcode.js)                                     | A QR code, in half blocks and in full cells                                            |
| [`components/11-choices.js`](components/11-choices.js)                                   | Headings, disabled choices, descriptions, and `min`/`max`                              |
| [`components/12-autocomplete.js`](components/12-autocomplete.js)                         | Type to filter a list, or search an async source                                       |
| [`components/13-number.js`](components/13-number.js)                                     | A number prompt: range, steps, and the parser's reading                                |
| [`components/14-group.js`](components/14-group.js)                                       | Prompts as one flow, and the session frame around them                                 |
| [`components/15-tasks.js`](components/15-tasks.js)                                       | A list of work, and a subprocess's output in a window                                  |
| [`components/16-log.js`](components/16-log.js)                                           | Leveled status lines, fields, and text that is still arriving                          |
| [`components/17-note.js`](components/17-note.js)                                         | A titled, bordered block in a state's colour                                           |
| [`components/18-path.js`](components/18-path.js)                                         | A text field that completes against the file system                                    |
| [`components/19-date.js`](components/19-date.js)                                         | A date prompt: segments you step or type into                                          |
| [`components/20-key-help.js`](components/20-key-help.js)                                 | A key-help footer read off the bindings themselves                                     |
| [`components/21-list.js`](components/21-list.js)                                         | A list prompt: one line, split, returned as an array                                   |
| [`components/22-group-multiselect.js`](components/22-group-multiselect.js)               | A multiselect with its choices under named groups                                      |
| [`components/23-autocomplete-multiselect.js`](components/23-autocomplete-multiselect.js) | Type to filter a list, and tick several; ticks outlive the filter                      |
| [`components/24-select-key.js`](components/24-select-key.js)                             | Choose by pressing a key: numbered, and expanded on `h`                                |
| [`components/25-sort.js`](components/25-sort.js)                                         | A sort prompt: pick a row up, carry it, put it down                                    |
| [`components/26-multi-progress.js`](components/26-multi-progress.js)                     | Several progress bars at once, each with a rate and an ETA                             |
| [`components/27-charts.js`](components/27-charts.js)                                     | A sparkline, bars, a braille line chart and a gauge                                    |
| [`components/28-calendar.js`](components/28-calendar.js)                                 | A month grid: printed, picked from, or under a date field                              |
| [`components/29-toggle.js`](components/29-toggle.js)                                     | A toggle prompt: two named states, flipped with the arrows, Tab or Space               |
| [`components/30-badge.js`](components/30-badge.js)                                       | A short status label, in a table cell, on a line, or live from signals                 |
| [`components/31-rule.js`](components/31-rule.js)                                         | A horizontal divider, with a label set into it                                         |
| [`components/32-paginator.js`](components/32-paginator.js)                               | Page state, and a dot or numeric indicator of where you are                            |
| [`components/33-masked-text.js`](components/33-masked-text.js)                           | A masked text prompt: a line that follows a template                                   |
| [`components/34-outline.js`](components/34-outline.js)                                   | Bulleted, numbered and nested lists, and one that changes live                         |
| [`components/35-file-picker.js`](components/35-file-picker.js)                           | A file picker: browse a directory tree with the arrows                                 |
| [`components/36-select-row.js`](components/36-select-row.js)                             | An interactive table: pick a row, sort by a column                                     |
| [`components/37-clock.js`](components/37-clock.js)                                       | A stopwatch beside a spinner, and a countdown before an action                         |
| [`components/38-spinners.js`](components/38-spinners.js)                                 | Every spinner frame set in the package, and the ASCII fallback                         |
| [`components/39-tree.js`](components/39-tree.js)                                         | A tree printed with guides, a prompt over one, and a directory tree                    |
| [`components/40-pager.js`](components/40-pager.js)                                       | A pager: `less` keys, line numbers, and `/` search with highlights                     |
| [`components/41-collapsible.js`](components/41-collapsible.js)                           | A section that opens and closes, and an accordion of them                              |
| [`components/42-group-back.js`](components/42-group-back.js)                             | Escape back a step in a group, and a prompt that opens on an answer                    |
| [`components/43-concurrent-tasks.js`](components/43-concurrent-tasks.js)                 | Tasks side by side, subtasks under a parent, a retry, and `failFast`                   |
| [`components/44-editor.js`](components/44-editor.js)                                     | An editor prompt: the answer is written in `$VISUAL` or `$EDITOR`                      |
| [`components/45-multiline-extras.js`](components/45-multiline-extras.js)                 | A multiline field with line numbers, a gutter, a limit and highlighting                |
| [`components/46-accessible.js`](components/46-accessible.js)                             | Accessible mode: the prompts as plain lines, for a screen reader                       |
| [`components/47-diff.js`](components/47-diff.js)                                         | A diff view: unified or side by side, a patch, and a highlight seam                    |
| [`components/48-tabs.js`](components/48-tabs.js)                                         | Tabs: a row of labels that scrolls, and the panel each one shows                       |
| [`components/49-modal.js`](components/49-modal.js)                                       | A confirm dialog over a list, with a focus trap and a stack of two                     |
| [`components/50-text-field.js`](components/50-text-field.js)                             | A rename dialog with a text field in it, and a paste the field keeps                   |
| [`components/51-toast.js`](components/51-toast.js)                                       | Toasts in a corner over a list: a stack of three, the focus untouched                  |
| [`components/52-tooltip.js`](components/52-tooltip.js)                                   | Tooltips: hover or focus, flipped at an edge, following a scrolled row                 |
| [`components/53-settled-answers.js`](components/53-settled-answers.js)                   | Where an answer goes once it is chosen: beside the question, or under it               |
| [`components/54-markdown.js`](components/54-markdown.js)                                 | A changelog entry from markdown at two widths, themed, and highlighted                 |
| [`components/55-image.js`](components/55-image.js)                                       | A photograph in half blocks: fitted three ways, and RGBA with a soft edge              |
| [`components/56-panels.js`](components/56-panels.js)                                     | Panels with words in the border, and panes with an edge to drag                        |
| [`components/57-form-controls.js`](components/57-form-controls.js)                       | A settings form: checkboxes, a switch, a radio set and two buttons                     |
| [`components/58-list-view.js`](components/58-list-view.js)                               | A list view over two thousand packages: filtered, ticked, updating live                |
| [`components/59-text-area.js`](components/59-text-area.js)                               | A scratch editor: line numbers, a selection, a copy, and 50,000 lines                  |
| [`components/60-live-charts.js`](components/60-live-charts.js)                           | Live charts fed from a `Series` and sized by the layout: a small monitor               |
| [`components/61-menus.js`](components/61-menus.js)                                       | A menubar, a dropdown select and a context menu over a file list                       |
| [`components/62-slider.js`](components/62-slider.js)                                     | A settings screen of sliders: keys, a press, a drag past the edge                      |
| [`components/63-data-table.js`](components/63-data-table.js)                             | A process table re-read every second: sorted, ticked, narrowed                         |
| [`components/64-tree-list-view.js`](components/64-tree-list-view.js)                     | A tree list view: a directory read as it opens, a slow branch and a failing one        |
| [`components/65-highlight.js`](components/65-highlight.js)                               | One highlighter for markdown, a diff and a text area, and a theme that recolours it    |
| [`components/66-diff-view.js`](components/66-diff-view.js)                               | A diff that scrolls, with a cursor on its hunks and a hunk written back to stage       |
| [`components/67-treemap.js`](components/67-treemap.js)                                   | A treemap of a bundle: divided, gathered, picked, hovered and zoomed by the app        |
| [`components/68-repl.js`](components/68-repl.js)                                         | A REPL over a word list: history, a completion popup, a suggestion and a footer        |
| [`components/69-command-repl.js`](components/69-command-repl.js)                         | An app's own commands as a REPL: completed from the parser, the usage in the footer    |
| [`components/70-terminal-view.js`](components/70-terminal-view.js)                       | A program's screen in a box: a child that redraws in place, typed to and read back     |
| [`components/71-grid-multiselect.js`](components/71-grid-multiselect.js)                 | A grid of checkboxes: columns across, rows down, a heading that ticks its line         |
| [`components/72-highlight-tree-sitter.js`](components/72-highlight-tree-sitter.js)       | The highlight seam over tree-sitter grammars: what a parser knows that a lexer guesses |

`20-key-help.js` is a footer that is `router.bindings()` rather than a string
somebody typed: each key is described where it is bound, the footer follows the
focus with Tab, and `?` -- the app's own binding, since the component claims no
key -- expands it into groups. On a terminal it is a small full-screen app; piped
it has nobody to type, so it replays Tab, a Down and `?` through the testing
terminal and prints the whole app after each -- the `›` marker moves down the file
list -- including a 24-column step where the app narrows, the footer refits to the
box inside its border, the lowest-priority keys go first and the line ends in `…`.

`24-select-key.js` is a prompt, so a pipe cannot answer it: piped, it plays the same
prompts against an in-process terminal from `@ttylabs/sigil/testing` and prints the
screen after each key. A key nobody has changes nothing and a capital is the same
key as the small letter; the numbered list keeps a `q` of its own beside 1 to 4;
the expanded one is a line of keys until `h`, with Enter taking the capital. The
run ends on two choices that share a key, which is refused when the prompt is
asked and says which two.

`27-charts.js` prints every chart as a string, so a pipe and a terminal differ only in
colour: the sparklines take the `accent` role, the gauge changes role at its
thresholds, and `NO_COLOR=1` leaves the shapes, which carry the data. Two series
with `fill` are an area chart, the shade a quarter of the dots so each line still
reads over it. The last section is the same charts with `ascii: true`, which is
what a Linux console or `TERM=dumb` gets.

`26-multi-progress.js` runs four simulated downloads through one
`createMultiProgress()`, adding the bars a quarter second apart and finishing each
on its own. On a terminal each row carries a rate and a time remaining; piped,
every bar writes its own labelled line every 25 percent and no rate, which would
differ on every line. The `await` on the whole set is what ends the group.

`31-rule.js` is a string like the note: it passes a `width` so that it prints the
same lines wherever it is run, and shows the three alignments, the four line
styles, the roles, a label that is cut to fit, and the ASCII line chosen because
`TERM=linux` was read out of the `env` it was handed. `NO_COLOR=1` leaves the
line and the words and takes the dim and the colour.

`28-calendar.js` prints three months first -- a selected day in `[]`, highlighted
days with a `*`, a Monday start in German and a leap February in French -- which is
all `calendar()` is and works on a pipe. The prompts after it (`pickDate()`, and
`date()` with `calendar: true`) have nobody to ask when piped, so it plays them
against an in-process terminal from `@ttylabs/sigil/testing` and prints the grid
after each key: a month change pulling the 31st back to the 29th, and a range
holding the cursor at its edge. The month, language and week are pinned in the
piped run so the output is the same anywhere; the answers it prints are
`Date.toString()`, so the time zone in them is yours.

`32-paginator.js` pages through twenty-three results five at a time, printing the
page and a dots-and-number indicator under each, then the three indicator styles at
one position, a row of dots giving way to a number at forty pages, and a `total`
that shrinks and grows back. It is a pure function of numbers, so it prints the
same on a pipe and under `NO_COLOR`.

`34-outline.js` prints lists as strings -- the default bullets, a numbered outline
with a letter level under it, roman numerals, a custom enumerator and a narrow
width where the items wrap under their own text -- so a pipe and a terminal differ
only in colour. The last section is `createOutline()`: on a terminal it redraws in
place as items are ticked off, and piped it writes the finished list once.

`36-select-row.js` is a prompt, so piped it plays the same `selectRow()` against an
in-process terminal and prints the screen after each key: the cursor moving over
whole rows, a digit sorting by age with the cursor staying on its row and a second
press reversing it, a name sort that folds case, and the heading still there when
the rows have scrolled. The terminal is short enough that the table needs its
position line, and under that is the key footer, `enter pick · 1/2/3/4 sort`. On a
terminal it asks for one of six deployments instead.

`37-clock.js` runs a `stopwatch()` beside a spinner and a `timer()` as a node in a
tree. On a terminal the spinner reads `Installing... 1s` and the countdown ticks
`00:02`, `00:01`; piped, neither ticks and neither draws a number -- a stopwatch in
a log would say `0s` once -- while the countdown still runs out and the demo ends
at `Deployed`.

`38-spinners.js` runs each of the seven frame sets the package ships for a second,
at its own interval, and then one spinner with `ascii: true`, which is what a
terminal that cannot draw braille gets by default. Piped, a spinner draws no
frames, so it is one line per set and does not wait.

`39-tree.js` prints trees as strings first -- a root with its children hung from
it, the rounded guide numbered with `outline()`'s enumerators, an item wrapping
with its guide carried down beside it, and the ASCII fallback -- so that half is
the same on a pipe. The rest is prompts, so piped it drives `selectTree()` and
`directoryTree()` with a scripted keyboard and prints the screen after each key: a
branch whose children are read when it opens, Right stepping in and Left coming
back out, and a directory tree reading `src/` only once it is opened. On a terminal
it asks for a region out of a tree of continents and then for a file under the
working directory.

`40-pager.js` pages a made-up changelog on the whole screen with line numbers on,
or any file named on the command line, and gives the screen back on `q`. Piped, it
plays the same `page()` against an in-process terminal and prints the screen after
each key: a folded line numbered once, Space keeping one line of context, a
smart-case `/fix` landing on the first match on screen, `n` moving the window only
when the next match is off it, `n` after `G` finding the next match from where you
are rather than from the last one, and `(pager` searched literally. It ends with
`page()` on a piped output, which writes the document straight through, the way
`less` does.

`41-collapsible.js` is a failed deploy with its stack folded under `Show stack`,
and an accordion of three questions where opening one closes the open one. On a
terminal Tab walks the titles, Enter and Space flip one, Right opens and Left
closes, a click flips the title it lands on, and the footer lists those keys while
a title has the focus. Piped, a scripted keyboard drives the same tree and the
demo prints it after each step, with the focus said in words, since the inverse
that marks it on a terminal is an attribute a pipe drops. The last step tabs into
a field inside the open answer, which is in the ring only while its section is
open.

`48-tabs.js` is six tabs in forty columns, which is two more than fit: the row
scrolls to keep the active tab in view and shows `‹` or `›` on the side that is
clipped, and a heavy stretch of the rule under the labels marks the active one.
On a terminal Tab puts the focus on the row, Left and Right move one tab, Home and
End go to the ends, `1` to `6` go to that tab, and a click on a label picks it; the
footer lists the arrows and Home and End while the row has the focus. Only the
active panel is laid out, so the field in the "Settings" panel is in the Tab ring
only while that panel is showing. Piped, a scripted keyboard drives the same tree
and the demo prints it after each step, with the focus said in words, since the
inverse that marks it on a terminal is an attribute a pipe drops.

`44-editor.js` asks for a commit message in your own editor -- `$VISUAL`, then
`$EDITOR`, then `vi` (Notepad on Windows) -- on a temporary `.md` file that starts
with a draft, and rejects a message that still starts with `wip`. While the editor
is open the prompt holds nothing and leaves `Waiting for your editor to close the
file…` on screen, which is what you see behind an editor that opens a window
(`EDITOR='code --wait'`). Piped, there is nobody to type and no editor to look at,
so a scripted keyboard drives the prompt and the editor is the demo itself run
again with `--as-editor`: a real child process, opened through the shell exactly as
`$EDITOR` is, that saves `wip` the first time and a real message the second. The
screen is printed at each step -- the question, the waiting line, the rejection
under the question, and the settled answer's first line.

`45-multiline-extras.js` is the multiline field asking for a snippet of code, with
`lineNumbers`, a `│ ` gutter mark, a `charLimit` of 120 and a `highlight` hook made
of two regular expressions -- keywords and comments, which the framework draws in
the accent and muted with no stylesheet. The block comment it opens with runs over
a line break, which is why the hook is handed the whole value rather than a line.
Piped, a scripted keyboard adds a comment long enough to soft wrap -- numbered once,
on its first row -- and then pastes more than fits, so the paste is cut and the
count reads `120/120`.

`46-accessible.js` asks four questions as plain lines -- a name, a layout from a
numbered list, extras as numbers with a range, and a yes or no -- which is what
`SIGIL_ACCESSIBLE=1` gives every app. Nothing is redrawn: the question is written
once, what you type is echoed after it, and a refused name gets its reason on the
next line and the question again. Piped, a scripted keyboard answers, starting with
a name the validator refuses, and the transcript is printed whole.

`47-diff.js` is a string like the rule: it passes a `width` so that it prints the
same thing in any terminal. It draws one edit to a function as a unified diff, then
side by side at a width that has the room for it, then asks for side by side at 59
columns to show it fall back to unified; it reads a patch the way `git diff` prints
one, passes a keyword highlighter to show the seam, and folds a line of wide
characters. It needs no terminal, so piped it prints the same lines minus the
colour.

`49-modal.js` is a three-row file list with `d` asking before it deletes. The confirm
opens over the list on `No`, and while it is open Tab and Shift-Tab cycle through
its two buttons and never reach a row, a key typed at it goes to its button and no
further, and Escape dismisses it as a no -- after which the focus is back on the row
it was opened from. On a terminal it is a small full-screen app and a click outside
the panel lands on the transparent box under it rather than on a row. Piped, a
scripted keyboard drives the same tree and the demo prints it after each step, with
the focus said in words; it also opens a second dialog over the first, which has no
key in the terminal session, and shows Escape closing only the top one and the one
below having the keys again.

`50-text-field.js` is the same list with `r` opening a rename dialog that holds a
`TextField`, focused, with the row's name in it. The rows claim Up and Down, so the
arrows move along the list and Tab, the router's default, works as well. The field joins the dialog's trap,
so Tab cycles through it and the two buttons; Enter in the field renames, because it
was given `onSubmit`; and Escape still dismisses, because Tab and Escape are never
the field's. The field is on a grey background of its own, so `parser.ts` in the
dialog reads as something to edit before the caret appears -- bright black on a dark
terminal, white on a light one. The app registered a paste handler of its own at
startup, and a paste on the list reaches it -- while a paste with the field focused
goes into the field and the app's handler never hears of it. Nor does a paste with
one of the dialog's buttons focused: a button claims no paste, and the dialog stops
what reaches it rather than let it through to the app behind. Piped, a scripted
keyboard drives the same tree and the focus is said in words, since the caret is an
inverse cell a pipe drops -- and so is the field's background, so the demo also
prints the dialog's field row at colour level 1, where it is.

`51-toast.js` is the same list with `s` saving the row you are on and `e` pretending
the save failed, each saying so in a toast -- bottom-right by default, and `c` moves
the corner round. Toasts in one corner stack with the newest nearest the corner, and
a fourth pushes the oldest out. None of it moves the focus: the row keeps it, Tab
walks the rows and never a toast, and what you type still goes to the row. On a
terminal a click on a toast dismisses it and reaches nothing under it. Piped, a
scripted keyboard drives the same tree with short timeouts, so the demo waits one
out; it asks for `--quiet` part way through and the toast raised then is never
drawn; and it exits with a minute-long toast still showing, because a toast's timer
holds nothing open.
`52-tooltip.js` is a toolbar of three buttons and a status line, three of them
carrying a tooltip. Rest the pointer on one and its bubble appears after half a
second, below it where there is room; the one against the right-hand edge ends where
its button ends rather than running off the screen, and the status line on the
bottom row has its bubble flipped above it. The pointer can move onto a bubble
without losing it. With no mouse, Tab to a button and its bubble appears the same
way -- the focus is the keyboard's hover -- and the bubble never takes the focus for
itself; `Open` has no tooltip, so Tab passing through it shows nothing. Escape hides
a bubble and still reaches the app. Below the toolbar is a list in a scroll box
whose `notes.md` row has a tooltip too: with the focus on it, the arrows or the
wheel scroll the list and the bubble follows its row in the same frame, is hidden
while the row is scrolled out of the box, and comes back with it. Piped, a
scripted pointer and keyboard drive the same tree and the focus is said in words;
one step sets `--quiet`, under which a tooltip is chrome and does not appear, and
the last ones scroll the list with Down and Up.

`53-settled-answers.js` is about the one line a prompt leaves behind once it is
answered: the question and what was chosen. The answer goes beside the question when
it fits there whole, and on a line of its own under the question when it does not,
indented to where the question starts -- rather than squeezed into whatever room the
question left, which for a question as wide as the line was one column, so a list
prompt drew `Show the diff` a letter per row down the right-hand edge and a text
field was cut to its first letter. Piped, `select()`, `sort()` and `textPrompt()` are each
asked one question at 60 columns, where the answer fits beside it, and at 40, where
it moves under. `toggle()` is the contrast: it reserves room for its longer state
while it is being asked, so the question wraps instead and the answer stays beside
it. On a terminal it asks the same four at your own width. Either way it ends by
printing the values the prompts resolved with, which where an answer is drawn does
not change.

`54-markdown.js` draws a release's notes from markdown three times: at the
terminal's width, at 44 columns -- where the table is wider than the room, so its
widest column gives up width and its cells wrap -- and through a theme that
recolours the accent, the second-level headings, the strong words and the quote bar
without the document saying anything about colour. The first rule says how the
links came out: as OSC 8 hyperlinks on a terminal known to draw them, with the URL
out of sight behind the words, and anywhere else with the URL written after them.
Piped there is no colour and no hyperlink, so every URL is in the text;
`FORCE_HYPERLINK=1` says yes for a terminal the detection does not know. The
notes use GitHub's extensions too: a task list, whose boxes stand where the bullets
would and are `[ ]` and `[x]` where box drawing is not safe; a struck-out flag,
whose tildes stay beside it with the line through it where colour is drawn, so
piped it reads as it was typed; and two footnotes, gathered under a rule at the end
and numbered by where each is first referred to. The quote shows what the subset
leaves alone: raw HTML comes out as it was written. Last, a short document is drawn with `highlight`, through a
JavaScript highlighter the demo writes in a dozen lines: the `js` block's keywords,
strings, comment and number come out in the theme's roles, the rest of it in the
plain foreground, while the `sh` block -- a language the highlighter returns no
spans for -- and the inline code span are drawn as they always are. Piped, there
is no colour, so the highlighted block reads exactly as the plain one would.

`55-image.js` draws a photograph -- a public-domain macaw by Adrian Pingstone,
committed as `images/macaw.png` -- from the bytes of the file, 40 columns wide, with
the height worked out from its proportions at two pixels a row. Then the same
photograph three times side by side, each in its own 24 by 8 box: `contain`,
which shows all of it and leaves the rest of its box empty; `cover`, which crops it to fill; and `fill`,
which stretches it. Last, a disc generated as raw RGBA with an edge that fades out,
over a blue box, a red one, and nothing: its soft edge is mixed with each box's
colour, and over the terminal's own background, whose colour nothing here knows, a
pixel is drawn where it is more than half there. `FORCE_COLOR=2` and `=1` draw the
same pictures at 256 colours and at the basic sixteen. Piped there is no colour,
and the pictures draw nothing at all -- only the captions are left.

`56-panels.js` is the layout of a file manager: a sidebar, the main region and a log,
each a `Panel` with a title in its top border, an annotation at its right end and a
footer along the bottom, and the two at the sides each in a `Pane`. Drag the edge of
either, click one and use the arrows (Shift for five), double-click the sidebar's to
collapse it, or press `b`. Piped, it draws the tree at two widths -- the narrow one
shows an annotation going first and a title being cut -- and then moves the edge with
real keys and with `resize()`, which is what a drag calls, up to a maximum, through a
collapse and back.

`57-form-controls.js` is a settings form: two `Checkbox`es, a `Switch` between
`light` and `dark`, a `RadioSet` of log levels with `trace` disabled, and Save and
Revert `Button`s that stay disabled until something has changed -- their `disabled`
is a `Computed` over the values and what was saved, handed over as it is. Tab stops once on
each control -- the radio set is one stop, and the arrows select inside it -- and
skips a disabled button. Space ticks, flips and selects; Left and Right pick a state
of the switch; a click does what Space does. Enter is the form's everywhere but on a
button, and this form's own Enter handler saves. The focus is drawn as content too
-- the `❯` in a column every value control keeps blank, and a button's brackets in
its padding -- so piped, where the scripted keyboard drives it, the focus is still
on the page. The footer is `keyHelp()` over the four `describe*()` helpers.

`58-list-view.js` is one `ListView` over two thousand packages sorted by their
downloads, with a filter field above it, and only the twelve rows on screen built.
It is `multiple`: Space ticks the current row, Ctrl-A every row, a click the row
clicked, and Enter opens one. Every second a few packages are downloaded again,
which replaces their items and re-sorts the list, and the cursor stays on its
package wherever it lands; the view follows the cursor only when the cursor moves.
The filter is the app's -- a `Computed` over the field and `rankBy()` -- and `/`
reaches it from anywhere, as a fallback. Tick a row, filter it out of sight, and
clear the filter: it is still ticked. Piped, a scripted keyboard drives the same
tree, with an update standing in for the clock, and prints it after each step.

`59-text-area.js` is a scratch editor: a `Panel` holding a `TextArea` with line
numbers, a small JavaScript highlighter the demo writes itself, and Tab typing two
spaces. Shift with an arrow selects, and so does a drag; Ctrl-Y copies the
selection to the clipboard with OSC 52 and Ctrl-X cuts it -- the area hands the
text to `onCopy` and the app writes it, since an element has no terminal. Ctrl-G
swaps in fifty thousand lines, and PageDown and Ctrl-End through them are as quick
as through ten, because only the lines on screen are laid out. Esc quits, since
Escape is never the area's. Piped, a scripted keyboard types, selects, copies, cuts
and pastes, says in words what was copied -- a selection is reversed cells, which a
pipe drops -- and times a page of the long buffer against a page of the short one.

`60-live-charts.js` is a small monitor, and nothing in it builds a chart twice. Four
cores are a `Series` each and a `Sparkline` beside their names; under them a
`LineChart` draws two shaded series in braille with a legend, scrolling left as
samples are pushed, and a `BarChart` and a `Gauge` read a `State`. On a terminal it
ticks ten times a second and every chart takes the size its panel has, so widening
the window widens all of them; pointing at the line chart stands a rule at the
sample under the pointer with a tooltip of both values, which is why the mouse is on
with motion. Piped, it ticks by hand and prints the tree twice at 72 columns -- the
history filling in from the right, then full and scrolled -- and once at 52, where
every chart is narrower and nothing else changed; then it runs on a test terminal,
types a pointer report at the line chart, and prints the crosshair.

`61-menus.js` is a small file browser with a menubar across the top, a dropdown that
sorts the list, and a context menu on the files. F10 opens File and Alt with a title's
letter opens that one; Left and Right move between the titles, Open Recent has a
submenu, and Undo is disabled and says why. A press on a title opens it, a press on
it again closes it, and a press dragged onto an item and released chooses it. The
shortcuts beside the items are labels the menu draws, and the app binds them itself,
so Ctrl-N, Ctrl-O and Ctrl-Y work with no menu open. The list shows each file's
size and modified date, and the dropdown really sorts it -- by name, by size largest
first, or by date newest first, with an arrow on the column. Tab to the dropdown and
Enter, Space or Down opens the list under it with the value highlighted, while a
letter picks the next choice starting with it without opening anything. View > Sort
by is the same choice as a submenu of radio items, which marks the sort in use and
opens on it, whichever of the two changed it last, and View > Hidden files is a
check item that is ticked while it is on. Right click
a file, or press Shift-F10 or the Menu key with the focus on one, for a menu about
that file, at the pointer or under the row. The focus never leaves where it was
while a menu is open, and the keys are the menu's until it closes, so `q` does not
quit with one open. At the bottom the same menubar and dropdown are styled on a blue
background: `props.class` for the bar and the field, and `menuClass` for the menus
they open, which are drawn on the root where a rule under the bar cannot reach them.
Piped, a scripted keyboard and pointer drive the same tree and the demo prints it
after each step, without the colour.

`62-slider.js` is a settings screen: four rows, each a label the app lays out and a
`Slider` with a readout. Tab moves between them, Left and Right a step, Page Up and
Page Down a tenth of the range, Home and End to the ends; press a track and the
thumb jumps under the pointer, and hold the button to drag it, past the end of the
track and off the region, until the release. The focused slider's thumb fills in,
`○` to `●`, which is what says it where colour is dropped. Each readout is as wide
as the widest value its range formats to, so nothing moves as the volume goes from
`9%` to `100%`; "Brightness" is disabled, so it is muted and out of the Tab ring.
Piped, a scripted keyboard and a scripted pointer drive the same tree, and the demo
prints it after each step.

`63-data-table.js` is one `DataTable` over three hundred made-up processes in the
shape htop draws them, sorted by CPU and re-read every second: every row object is
replaced, a few processes exit and a few start, and the ticks stay on their pids
wherever the sort carries them. The cursor keeps its place on screen while the
processes re-sort under it, as htop's does; `f` makes it follow its process instead,
and `f` again puts it back. A click on a heading or a digit sorts --
its first way, the other way, then back as the rows came -- and the arrow takes two
columns every sortable heading already keeps back. Make the terminal narrower and the
command column gives way to its minimum, and then RSS, USER and STATE are hidden,
lowest priority first, while PID, CPU and the command stay; the footer's digits
follow. Piped, a scripted keyboard drives the same tree, with a tick standing in for
the clock and a second width for a resize.

`64-tree-list-view.js` is one `TreeListView` over two kinds of branch: a directory
from `directoryRoot()` -- the root node `directoryTree()` asks over -- read a level at
a time as it opens, and a pretend registry whose packages are read over a network
that is slow and, the first time, down. Right opens a branch and steps into it, Left
closes it and steps out, Space opens and closes, Enter opens a file, and a click on
a twisty opens or closes. A read shows `Loading…` while it runs and is kept once it
lands; one that fails says why under the branch, and Right reads it again. Close a
branch the cursor is inside -- Left, a click, or `c`, which has the app close
everything -- and the cursor goes to that branch. `r` reads the current branch
again. Piped, a scripted keyboard browses a small directory the demo makes and
removes, and prints the tree after each step.

`65-highlight.js` hands `highlightCode()` to three seams as it is: `markdown()`,
which passes it each fence's language, so a JSON block, a shell line and a
TypeScript one each come out in their own colours; `diff()`, which passes it each
file's extension, so the two files of one patch are read as JSON and as shell; and
a `TextArea` with `lang: 'yaml'`. The last block is drawn under a theme that
restyles three roles and names no token, and the code changes colour anyway,
because a token draws in a role. Piped there is no colour, and what is left is the
text each seam drew.

`66-diff-view.js` is one `DiffView` over blocks: a heading, a patch of two files and
a line about a binary file that the cursor stops on as it does on a hunk. `]` and `[`
move the cursor, whose hunk is marked down the left with `▌` -- `>` in ASCII, and
there at colour level 0 -- and scrolled into view with its file's header where that
fits; the arrows scroll. The cursor is a `State` the demo holds, and Space asks
`diffStops()` over the same blocks what is under it and writes it with
`hunkPatch()`, which is what `git apply --cached` would stage. Piped, a scripted
keyboard moves through the stops and prints the view after each step.

`67-treemap.js` is one `Treemap` over a made-up bundle, colored by kind: the app's
code, its dependencies, its styles and its assets. A directory with room is divided
into its files inside its box -- `node_modules/`, and `react-dom/` inside that --
one with none is drawn whole as a checker, as `lodash-es/` is, and the smaller files
of `src/components/`, too small for a tile each, are gathered into one that says how
many -- `32 more` at 80 columns. A click or an arrow moves the outline and calls
`onPick`, which a gathered tile hands all its files; `h`, `j`, `k` and `l` move too,
because the map is `vim`. Enter and a double click call `onActivate`, and what that
does is the demo's: it maps the directory, or the one a file is in, by writing a new
root -- a file whose directory is already mapped is "opened" -- and Backspace maps
the one above. Point at a tile and the line under the map says what a click would
pick, without picking it -- `onHover` -- and a moment later a `tooltip` beside the
tile gives its name and size, then follows the pointer from tile to tile; both need
`mouse: { motion: true }`. The
colors are asked for at the level the frame is drawn at: an RGB the map degrades,
and at 16 colors a palette index of the demo's, so four kinds stay four hues; with
no color the map is shapes. On a terminal, a level as the argument -- `1`, `2` or
`0` -- draws at that one. Piped, a scripted keyboard and pointer drive the same app
on a test terminal and print the screen after each step, then the same map with
`ascii: true` -- whole rows, `#` for one item and `.` for many, lines for the edges
and the outline -- which is the default on a terminal that cannot draw a block, and
`ascii` as the argument draws it live; then what each kind's color comes to at each
level.

`68-repl.js` is one `repl()` over `wordCompleter()`: type `de` and the popup lists
`deploy` and `destroy` under the start of the word with the rest of `deploy` dim
after the caret, which Right takes; Tab takes the highlighted item, Down moves in
the popup and Escape puts it away. Up and Down walk the lines already run, Ctrl-R
searches them, and they are kept in a file a second REPL reads and appends to. The
footer is a function of the line, and the commands check their own arguments and throw -- `deploy` alone, `deploy mars`, `destroy prod` without `--force` -- which the Repl writes to stderr before it draws the prompt again. Ctrl-C clears the line and a second one on an
empty line leaves, as does Ctrl-D, as `node` does. What `console.log()` prints while
the line is up lands above it -- `status` logs from a timer to show it -- and the
submitted line stays in the scrollback with the terminal free for the command, which
may ask a prompt or take the screen. Piped there is nobody to type, so a scripted
keyboard plays all of that through `createTestTerminal()` and prints the screen after
each step. Lines piped _in_ are the other no-terminal case and are not this demo's:
`echo status | node my-repl.js` reads them with no editing, popup or prompt.

`69-command-repl.js` is `commandRepl()` over a small schema, so the parser does what
`68-repl.js` does by hand: a line is split as a shell would split it and run through
`main()`, Tab and the popup offer the subcommands, the options once a `-` is typed and
an argument's or an option's `choices` at its value, and the footer is the usage of the
command being typed -- `deploy [options] <env>` -- with the part under the cursor picked
out and described. `deploy mars` is the parser's own refusal, and the prompt comes back.
`stats` is declared with `load`, so its module is read only once a line names it and
rests there, and its `--since` completes from what was read. `help`, `exit` (`quit`) and
`history` are commands like the rest. Piped, the keys are played through
`createTestTerminal()` again, and the run sets `errorHandler: false` so that a refused
line's message lands on that screen rather than on this process's stderr.

`70-terminal-view.js` is `TerminalView()` over a real child process: a few lines of
Node that draw the way a full-screen program does -- clear the screen, move the cursor
to a row and erase it to redraw a progress bar in place, keep a prompt on row five --
run with `spawnInEmulator()`, so its output is the emulator's input. The box shows
what a terminal would, where a log of the child's output would show every redraw as
another line. What is typed into the box is encoded and written to the child's stdin,
which is how `hello`, Backspace and Enter reach it, and Ctrl-D ends the child. The box
has the focus from the start, and the app runs with `quit: false`, so Ctrl-C is the
child's too, which drops the line it was typing. Ctrl-Q
ends the demo and is a binding, which is consulted before the focused box. The child
runs over pipes, which is all Node has, so it is a program that draws without a
terminal; `pty/01-terminal.js` runs one that does not, under a pty. Piped, the keys are played through
`createTestTerminal()`, and the screen is printed once the child has drawn what each
step should produce.

`71-grid-multiselect.js` is a prompt too, so piped it plays its own keys through the
testing terminal. The thing to watch is the heading: the cursor can stand on the name of a
row or a column, and Space there ticks every cell in it that is on offer -- the cell
whose pair does not exist is drawn `-`, skipped, and left alone -- or clears them when
they are all ticked, with the heading's box `◐` while only some are. The second prompt is
`selectableHeadings: false`, where the labels are only labels and the cursor stays on
the cells, and a column's `hint` is the line under the grid.

`72-highlight-tree-sitter.js` is `65-highlight.js` with a grammar behind the seam instead of a
lexer, from [`@ttylabs/highlight-tree-sitter`](../packages/highlight-tree-sitter): one
`await` to load the WebAssembly, and what it resolves to is the same `(code, lang)`
function the other demo hands `markdown()`, `diff()` and a `TextArea`. It starts with
what the grammar buys, which it measures rather than asserts -- it asks both
highlighters about the same two lines and prints the stretches they disagree about:
a regular expression after `if (ready)`, which the lexer reads as a division, and
`default` and `class` as property names, which it reads as keywords. Piped there is no
colour, so that table is the part to read; the drawn blocks under it are the same
tokens in the same roles.

### Try them without a terminal

The interesting half. Pipe any of them and there is no cursor to move, so
nothing is repainted — a spinner writes one line per change instead of one per
frame, a bar one line every ten percent, and a typewriter the whole text at once
rather than one line per step -- seven lines for that run rather than about a
hundred:

```sh
node demos/components/01-spinner.js | cat
node demos/components/02-progress.js | cat
node demos/components/07-typewriter.js | cat
node demos/components/09-decrypt.js | cat
node demos/style/05-quiet.js | cat
```

`style/05-quiet.js` is the one of the five a pipe cannot show on its own, because its
point is the state a pipe does **not** produce: piped, its first two blocks still
write a line per change, which is `reduce`, and in its third the spinner, the bar
and the typewriter write nothing at all, which is `quiet`. The two `console.log`
lines around them stay, which is the rule -- the answer survives and the progress
does not. Reduced motion means an animation that has already finished and
quiet means nothing was drawn, so they are two answers rather than two strengths
of one -- and nothing in that demo passes the answer to a component, because
`resolveOutput()` is the one fold and every built-in reads it.

That is what a CI log gets, and no component had to know about it. The decrypt is
the sharpest case: six texts, written once each, which is eight lines because one
of them is three — against a couple of hundred frames of noise on a terminal. Its
fifth text is also the one that shows colour doing the work: an app sheet puts the
cipher in one colour and what it resolves to in another, which is two class rules
rather than an option, because a built-in carries no colour in its props. Per
character, not per block — each one turns the resolved colour the moment it lands,
because the cipher cells and the resolved ones are two elements over one
rectangle and each resolves its own style. The sixth is `text-overflow` on a path
too long for its box: a decrypt is cut and marked the way any other text is, in
`ellipsis-middle`, which keeps the project at one end and the file at the other.

`12-autocomplete.js` is the prompt that needs a keyboard, so piped it plays the keys
itself through `createTestTerminal()` and prints the screen after each step -- the
way a test of your own prompt would. The second half is the one to read: three
characters are typed faster than the debounce, so the waits for `r` and `re` are
cancelled by the signal and only `red` ever reaches the pretend registry, and the
list on screen says `Searching...` until it answers. `debounced()` in that file is
the recipe the prompt leaves to the caller.

`22-group-multiselect.js` is a prompt too, so piped it plays its own keys through the
testing terminal. The thing to watch is the group's box: `◐` when some of what is
under it is ticked, which it works out from the choices and never stores, so ticking
the last choice by hand turns it `◉`. Space on a group leaves a disabled choice
under it alone, and the second prompt is `selectableGroups: false`, where the
headings are only headings and the cursor never lands on one.

`23-autocomplete-multiselect.js` plays its keys the same way. The step to read is the
third: after `eu` the first row it ticked is no longer on screen, and the line under
the list still counts it -- `Selected: 1, 1 not shown` -- until clearing the term
brings the row back with its tick. Under that line is the key footer, which names
Space and Enter; the tally above it says nothing until something is ticked.

`19-date.js` is a prompt, so a pipe cannot answer it: piped, it plays the same
prompts against an in-process terminal from `@ttylabs/sigil/testing` and prints the
screen after each step. The four runs are the four things worth seeing -- January
31st stepped into February landing on the 28th, a typed `31` in February clamped
to the 28th, an `initial` outside `min` refused on Enter and then moved to the
bound by a step, and a clock that wraps without carrying into the day. The answer
it prints is `Date.toString()`, so the time zone in it is yours.

`16-log.js` is the one whose real output is all on **stderr**, which is the point of
it and is also why a piped run cannot just call `log`: the demo suite requires an
empty stderr. So piped, it replays the same calls against a test terminal and
prints the screen those calls produced, with the status line that arrived while the
spinner was running sitting above where the spinner was. On a terminal it uses the
real `log` and a real spinner. The last scene is `log.stream.info()` fed an answer
as four-byte pieces, which cut words, a colour and multi-byte characters in half --
the lines that come out are the ones a whole string would have given. Two lines
carry fields, one of them with a value that tries to start a second line and is
written as an escape instead, and the piped run ends with a logger stamped by a
fixed clock so that its output does not change from one run to the next.

`15-tasks.js` runs a list under spinners and then a build under a window of its
own output, spawning real node subprocesses so the lines arrive over time. The
window shows the last six and collapses to one line when the build succeeds; the
type check after it fails on purpose and keeps everything it printed, and the demo
catches that one rejection by message so any other throw still fails it. Piped
there is no window: each title, each line of output and each settled line is
written once, so the success has all ten lines in the log and the failure has them
plus the error.

`43-concurrent-tasks.js` is `15-tasks.js` with the list run three at a time.
Five fetches run as subtasks of one install, three at once, each a row under the
parent, and the install collapses to one line when the last of them lands; a
registry check beside it fails twice and its row says which retry it is on; a
window of output and a skip run alongside. Then a second list runs with
`failFast: false`, so the type check fails while the lint and the tests still
finish, and the demo catches the `AggregateError` by type so that any other
throw still fails it. Piped there is no frame, and every line is written as it
happens -- which is why an output line carries its task's title and a subtask's
lines carry the parent's, since the line above them may be anybody's.

`21-list.js` is a prompt too, so it plays the same three prompts through
`createTestTerminal()` and prints the screen after each key: an `initial` array
edited and answered with the empty entries dropped, a regular expression taking
commas and spaces alike, and a `validate` that holds the answer to two entries.
On a terminal the prompts are asked for real.

`33-masked-text.js` is a prompt too, so it plays the same three prompts through
`createTestTerminal()` and prints the screen after each key: a phone number whose
fixed characters are drawn and skipped while a stray letter is ignored and
Backspace steps back across them, a licence key with a slot of its own that keeps
what it is given upper case, and a paste that fills the slots from text that is
not quite the template's shape. On a terminal the prompts are asked for real.

`10-qrcode.js` is the one where a pipe and a terminal get the **same bytes**. A
scanner wants dark modules on a light background and a terminal already has a light
colour and a dark one, so the component borrows them rather than painting any: the
drawn modules are whichever ones the terminal's foreground already is, which puts
dark modules on dark and light on light on either scheme. So every run is block
characters with not one escape sequence in it, at any colour level, and
`SIGIL_COLOR_SCHEME=light` flips which modules are drawn. `paint: true` paints
black on white instead, for a terminal whose own two colours lack the contrast a
camera needs, and it costs an uneven border — a painted code is a white rectangle
of whole cells around an odd number of module rows, so its vertical border is odd
and splits one module and two. It reads no keys, so there is nothing in it that
needs a terminal on both sides.

What it cannot tell you is whether the code **scans**, which is the only thing
about a QR code that matters and is the one claim nothing in a process can make.
`node packages/sigil/scripts/terminal-probe.mjs --qrcode` is that, with a camera.

`11-choices.js` is the only prompt demo that runs piped, and it does so by not
being piped: with no terminal to read it drives the same two prompts with
`createTestTerminal()` and prints the screen after each key, so the arrows
stepping over a heading and a disabled row are something you can read in a log.
On a terminal it is two ordinary prompts. The multiselect's last row is its key
footer -- `space select · a all · i invert · enter confirm` -- which is the
prompt's own key table printed, so select-all and invert are on screen rather than
only in the README. That is the deliberate difference from
`04-prompts.js`, which proves a prompt with nobody to answer it fails rather than
waits -- this one never reaches that rule, because it always has somebody.

`14-group.js` is two demos with one flow in them. In a terminal it asks three
questions with `group()`, the second worded and offered from the first answer,
framed by `intro()` and `outro()` on stderr, which draw only when both stdout and
stderr are terminals. Piped or redirected there is nobody to ask and no framing, so
it builds a test terminal, sends the keys a person would have typed and prints the
screen after each step: once answering everything, once pressing Ctrl-C at the
second question, where `onCancel` is handed the one answer given and `cancel()`
closes the session.

`42-group-back.js` is the same kind of flow with Escape in it. Each step spreads
the `{ back, value }` it is handed into its prompt, so Escape goes back a step and
the step comes back on its earlier answer. Piped, it answers four questions, goes
back three times -- the name still holding what was typed, the list still on
`pnpm` -- and changes the first answer from `node` to `bun`, whose list has no
`pnpm` in it: the package manager is asked again rather than skipped, and the
earlier answer it cannot show is dropped. The screen is a transcript, so the first
pass stays above the second.

`08-large-text.js` is the one where the answer is that nothing changes: a banner
is static text, so there is no cursor to move and a pipe gets byte for byte what
a terminal gets. What the destination does change is how much colour it takes,
which is the last section of that run and is what `NO_COLOR=1` turns off. It
reads its font from `components/fonts/blocks.flf`, written for these demos --
no third-party `.flf` is committed here and none is bundled in the runtime,
because the look of a banner is the app's choice and there are hundreds of fonts
already written.

`17-note.js` is the same kind of demo as the banner: a note is a string and the
caller does the writing, so a pipe gets what a terminal gets and `--quiet` does
not reach it. It passes a `width` so that it prints the same blocks wherever it
is run, and its last two blocks show the ASCII border -- asked for by name, and
chosen because `TERM=linux` was read out of the `env` it was handed. The state
colours are the theme's roles, so `NO_COLOR=1` leaves the box and the words and
takes the colour.

`30-badge.js` is a string demo like the note: a badge is a label and the caller does
the writing, so a pipe gets what a terminal gets. A piped run is colour level 0, so
what it prints is the bracketed form, `[PASS]`; `FORCE_COLOR=1` shows the same
labels as padding on a coloured ground. The table is the point of the third block:
its status column holds `badgeView()` trees, because a string cell has its escape
sequences dropped and would print a badge's colour as literal characters. The
last block is `Badge`, the live form: it is drawn at colour level 1 whatever the
pipe says, so that the change of variant between its two lines shows.

The typewriter and the decrypt answer the same way to a preference rather than to
a pipe, so a terminal whose user has asked for less motion gets the text in one go
too:

```sh
SIGIL_REDUCED_MOTION=reduce node demos/components/07-typewriter.js
SIGIL_REDUCED_MOTION=reduce node demos/components/09-decrypt.js
```

A prompt has nobody to ask, so it fails rather than waiting forever on a stdin
that will never produce a keystroke:

```sh
node demos/components/04-prompts.js < /dev/null
# Cannot prompt for "Project name" because the input is not a terminal
```

`13-number.js` is the one prompt that does not fail piped. Its subject is what a
number prompt does with keys, and a pipe has none -- so it plays the same three
prompts through `createTestTerminal()` and prints the screen after each key: a
letter that changes nothing, Enter above `max` showing the bound and not
clamping, a float stepping from `0.2` to `0.8` without noise, and an integer
past 2^53-1 refused with the sentence the same integer gets as an option. In a terminal
the same prompts are asked for real.

`18-path.js` is a prompt, and a prompt has nobody to ask when piped, so it does
what the rest of this section does a different way: it drives the same `path()`
calls with a scripted keyboard over a throwaway directory made under the OS temp
directory (`createTestTerminal()` from `@ttylabs/sigil/testing`) and prints the
screen after each step, so a pipe shows Tab completing a shared prefix, a lone
directory taking its separator, and the highlight walking the list. On a terminal
it asks for a config file and an output directory instead.

`35-file-picker.js` is a prompt as well, so piped it drives the same `filePicker()`
with a scripted keyboard over a throwaway directory and prints the screen after each
key: Right going into a directory, Left coming back out onto the one it left, `.`
showing the dotfiles, and `directory` mode answering the directory it is in. On a
terminal it asks for a config file and then a directory instead.

`25-sort.js` is a prompt too, so piped it plays the same `sort()` against an
in-process terminal and prints the screen after each key: a row picked up with
Space and carried with the arrows, a pinned (`disabled`) row that stays where it
is while the rows around it move past, and Home sending a carried row to the top.
The last row is the key footer, and it changes with the grab: `space grab · enter
confirm` with nothing in hand, `↑/↓ move · space drop · enter confirm` while a row
is carried. On a terminal it asks for the order of five steps instead.

`29-toggle.js` is a prompt too, so piped it plays the same `toggle()` against an
in-process terminal and prints the screen after each key: Tab and Space flipping
the state, Left and Right choosing one outright, and a pair of caller-named
states (`enabled` and `disabled`) settling to the name chosen. On a terminal it
asks for two settings instead.

And `NO_COLOR=1` turns the styling off everywhere:

```sh
NO_COLOR=1 node demos/components/06-ansi-and-wrap.js
NO_COLOR=1 node demos/components/09-decrypt.js
```

The decrypt is where that reads as a decision rather than as an absence: the only
thing its stylesheet says is that a block with anything still hidden is
de-emphasised, and at colour level 0 the attributes go along with the colour — so
what is left is the characters changing, which is the whole effect.

## Style

|                                                              |                                                   |
| ------------------------------------------------------------ | ------------------------------------------------- |
| [`style/01-cascade.js`](style/01-cascade.js)                 | Which declaration wins a property, and why        |
| [`style/02-themes.js`](style/02-themes.js)                   | Restyling the built-ins, which is what a theme is |
| [`style/03-animation.js`](style/03-animation.js)             | Transitions and keyframes, over whole cells       |
| [`style/04-theme-switcher.js`](style/04-theme-switcher.js)   | The themes sigil ships, swapped live              |
| [`style/05-quiet.js`](style/05-quiet.js)                     | `live`, `reduce` and `quiet`, which is one axis   |
| [`style/06-gradient.js`](style/06-gradient.js)               | A colour ramp over a string and a border          |
| [`style/07-gradient-motion.js`](style/07-gradient-motion.js) | The same ramp in motion, round a border too       |

`01-cascade.js` prints its answers rather than drawing them, because the contest
is the point. Each section is one contest between two declarations that both reach the
same property; the last section is what the parser refuses and what it says
about it. Edit a sheet in the file and re-run it — that is what it is for.

`04-theme-switcher.js` is the vocabulary rather than the mechanism, and what ships
with it: the five named themes come from `@ttylabs/sigil/theme/presets`, which an app
imports by name so a bundler drops the ones it did not take. Every
declaration the framework shares between two built-ins is on a **role** —
`.sigil-accent`, `.sigil-muted`, `.sigil-heading`, `.sigil-success`,
`.sigil-error`, `.sigil-warn`, `.sigil-info` — and an element carries its
component class and its role together. So the panel wears a dozen component
classes and each theme sets exactly seven things.

On a terminal, `1`-`6` swap the theme under a live frame and `q` quits — the
panel prints its own key map, derived from the theme list so it cannot name five
of six. A switch is one `cascade.replace(old, next)` on the theme sheet, and
nothing tells the renderer: it subscribed to the cascade, so the change restyles
on its own. `sigil` is no sheet at all, so going back to it is
`cascade.remove(sheet)`. Piped, it
renders each theme one after another instead, including a real `table()`, which
is what shows the roles reaching a built-in rather than only the hand-built panel.

```sh
node demos/style/04-theme-switcher.js        # 1-6 switch, q quits
node demos/style/04-theme-switcher.js | cat  # every theme, one after another
SIGIL_COLOR_SCHEME=light node demos/style/04-theme-switcher.js
NO_COLOR=1 node demos/style/04-theme-switcher.js
```

Three things in it are worth more than the colours. A switch **replaces** the
theme sheet rather than layering another over it, so a property a theme does not
mention is back at the framework's default and nothing is reset or restated. That
is not the same as a theme owing a role a declaration: a theme overrides per
_property_, so a theme that sets only a colour on `.sigil-muted` inherits the
framework's `dim: true` and comes out dim **and** coloured; `dim: false` is the
fix and `color: initial` is how a theme says "nothing here". And every theme here
carries a light half, which is what
`SIGIL_COLOR_SCHEME=light` is there to show — but they are two different halves,
and that is the part worth seeing. `MONO` de-emphasises with `dim`, so its light
half moves that one declaration onto `gray`; the four colour themes have no `dim`
to fix and instead carry a second _palette_ for white, inside
`@media (min-color-level: 2) and (prefers-color-scheme: light)`. So the light run
changes one role under `mono` and all seven under `violet`. `sigil` is named for
what ships rather than `framework`, because that name is taken: `framework` is the
_origin_ the real defaults sit at, and `sigil` is those defaults with no theme
over them.

The last row of the panel is a real hyperlink, and it is the one row a `text`
could not be: `link` is a **canvas** style property rather than a cascade one, so
no stylesheet can say it and no theme can reach it. A `raw` paints its own cells,
which is the trapdoor that node type exists to be — and it still takes its colour
from the `.sigil-accent` it wears, so the link moves with every switch while only
the OSC 8 is the raw's own. Nothing degrades it: `NO_COLOR=1` drops the colour and
the underline and leaves the row clickable, because a hyperlink is neither a colour
nor an attribute, and a terminal that has never heard of OSC 8 shows the label and
ignores the sequence.

`03-animation.js` needs a terminal, because it moves. Space widens a bar, `c`
changes two colours at once, and Tab moves a focus ring that fades rather than
jumping — all of it declared in the sheet at the top of the file, with no
component code driving any of it.

```sh
node demos/style/03-animation.js            # space, c, Tab, q
SIGIL_REDUCED_MOTION=1 node demos/style/03-animation.js
```

The counter at the bottom is the part worth watching. Geometry interpolates in
**whole cells**, so a bar going from 4 to 30 columns has twenty-seven visible
states however long it takes — and the frame loop does not wake for a frame that
would paint what is already on screen. What it prints is frames painted against
the thirty a second a loop without that would have drawn.

Piped, nothing moves: a pipe, a file and a CI log have no frames, so every
animation collapses to the state it would have ended on.
`SIGIL_REDUCED_MOTION=1` says the same thing on a terminal.

`06-gradient.js` is a helper that returns a string, not a style property, so a
pipe shows it fine: it names each colour level itself and prints the escape
sequences it wrote for `abc` at every one. Truecolor is a different colour per
cell, 256 colours is the same ramp quantized through the cascade's degrader, 16
colours is **one** colour -- the first stop's nearest of the sixteen, never
bands of unrelated hues -- and level 0 is the text and nothing else. The first
block asks for no level and gets the detected one, so `NO_COLOR=1` makes it plain.

`07-gradient-motion.js` animates `06-gradient.js` without adding anything to the
library. `gradient()` spaces its stops evenly, so one stop per column puts each
column on a stop of its own, and sliding that list along a looped ramp is the
animation. It shows three things: a banner flowing, `gradientBox()`'s top and
bottom edges flowing, and a border that cycles round the box, painted from
`gradientColors()`. The helpers leave that last one out because a still
perimeter ramp has a seam, and a looped ramp in motion does not. A pipe and
`SIGIL_REDUCED_MOTION=1` get one still frame. On a 16-colour terminal nothing
visibly moves, because a gradient there is a single colour.

## The canvas

|                                                        |                                            |
| ------------------------------------------------------ | ------------------------------------------ |
| [`canvas/01-sparkline.js`](canvas/01-sparkline.js)     | A chart at 2x4 the resolution the grid has |
| [`canvas/02-image.js`](canvas/02-image.js)             | A picture at two pixels per cell           |
| [`canvas/03-links.js`](canvas/03-links.js)             | Text that is also a URL                    |
| [`canvas/04-inline.js`](canvas/04-inline.js)           | A canvas at the bottom of a scrolling log  |
| [`canvas/05-fullscreen.js`](canvas/05-fullscreen.js)   | The alternate screen, given back           |
| [`canvas/06-transitions.js`](canvas/06-transitions.js) | Four transitions over one mechanism        |
| [`canvas/07-screenshot.js`](canvas/07-screenshot.js)   | A frame as an SVG and a PNG                |

The first two draw with ordinary characters — braille patterns and half blocks —
so they need nothing from the terminal but the font. Each prints what the frame
cost in bytes, and the two answers are very different:

```sh
node demos/canvas/01-sparkline.js   # a plot: cheap to change
node demos/canvas/02-image.js       # a picture: every cell its own two colours
node demos/canvas/04-inline.js      # the log keeps scrolling above the frame
node demos/canvas/05-fullscreen.js  # Ctrl-C it: the terminal comes back anyway
```

`03-links.js` is worth running in a terminal that implements OSC 8 — Ctrl-click or
Cmd-click the underlined text. In one that does not, you get the same words with
no link and nothing broken, which is why setting the underline and the colour
matters: they are what says "this is a link" when the link itself is invisible.

`06-transitions.js` is a dissolve, a blue-noise dissolve, a wipe and an iris, and
the point is that all four are the same six lines with a different generator:

```sh
node demos/canvas/06-transitions.js
node demos/canvas/06-transitions.js | cat   # the end state of each, once
```

What cannot be faked in the `paint()` callback is that a transition needs the
**previous screen's content**, and by the time anybody wants one the state that
produced it is gone — `canvas.snapshot()` is that content and is the only thing
here a caller could not write for themselves. Piped it prints one frame per
state and no half-dissolved ones, which is not a special case: a backend with no
terminal writes its text and returns before `canvas.present()` -- `render()` does
call `backend.present()`, which is the method that skips the diff -- so there is
nothing on screen to snapshot, the
layer composites nothing, and every frame of the ramp is the end state. An
animation with no screen to play on is one that has already finished, which is
the same answer `SIGIL_REDUCED_MOTION=1` gives one layer up.

`07-screenshot.js` takes the frame `canvas.snapshot()` holds and writes it out
with [`@ttylabs/screenshot`](../packages/screenshot/README.md), as an SVG and as a
PNG at 2x. With no argument it says what each came to; give it a directory and it
writes both files there to open:

```sh
node demos/canvas/07-screenshot.js
node demos/canvas/07-screenshot.js ./shots   # screenshot.svg and screenshot.png
```

The canvas is never written to the terminal, and it does not have to be: a
snapshot is of what was _presented_, and `present()` is what makes a frame the
presented one, wherever its bytes go. That is also why a canvas behind a backend
with no terminal photographs as blank -- its backend never presents.

## The terminal

|                                                              |                                                          |
| ------------------------------------------------------------ | -------------------------------------------------------- |
| [`terminal/01-capabilities.js`](terminal/01-capabilities.js) | What was guessed, what was answered, and where they part |

Two halves and five stacked sections, and the point is the fourth. Everything
sigil knew about its terminal, it used to infer from `TERM`, `COLORTERM` and
`NO_COLOR`; this asks the terminal as well and prints both, with a paragraph per
place they part:

```sh
node demos/terminal/01-capabilities.js
```

A terminal that exports `COLORTERM=truecolor` and then resolves as something else
is exactly what asking is for, and a dump that prints only one half is how nobody
notices. `NO_COLOR=1 COLORTERM=truecolor` is the case to try: it says which
variable outranked which, by name, rather than leaving the reader three to check.

The sections, in order: **what the environment says**, as a table; **what the
terminal answered** -- DA1, XTVersion's name and version, the cell and text-area
geometry, the background from OSC 11, the cursor position, and DECRPM for three
modes; **asked and never answered**, with what the whole sequence cost against
what five deadlines would have; **where the two columns disagree**; and **where
they confirm each other**. The last two are separate because most runs have
something in each, and a heading promising disagreement over a paragraph saying
the two agree is a heading that lies.

The three modes are 2004, 1006 and 9999, and each is there for its own reason.
The router turns bracketed paste (2004) on when it starts, so DECRPM should read
it back as `set` -- `permanently-set` also means on, and anything else means a
mode we believe is set is not. 1006 is mouse tracking, which nothing here turns
on, so it is the honest "off". 9999 is a mode no terminal has: it should come back
`unrecognised` rather than silent, and that distinction -- off versus never heard
of it -- is the whole reason to ask DECRPM anything.

A terminal that understands none of the queries answers nothing, and then all
five wait out their own 250ms deadline. The run prints what it measured rather
than working it out from which queries were silent, because an empty `CSI ? c`, a
cursor report or a single mode reply each end a probe early -- so counting the
silences and multiplying gives the wrong number. 250ms is what the default is a
judgement about: too short and a slow link reports no capabilities with nothing to
point at, too long and a timer is held open.

### Without a terminal

A probe needs one on **both** sides: the reply arrives on stdin, so there has to
be somebody to send it, and the query is written to stdout, so there has to be
somewhere to write it. Pipe either and no router is built and no query is written.
It prints the inference, says which side is missing, and exits zero:

```sh
node demos/terminal/01-capabilities.js | cat        # stdout is a pipe
node demos/terminal/01-capabilities.js < /dev/null  # stdin is not a terminal
# ...
# Nothing was probed: stdout is not a terminal, so there is nobody to answer.
```

`| cat` is the one worth trying, and it is where this was wrong once: run from a
terminal it leaves stdin a TTY while piping stdout, so a guard that asked about
stdin alone let it through and `createInput()` threw a stack over the dump. The
demos test could not have caught it -- it spawns with stdin ignored, which takes
the other branch.

That branch is not the exception `04-prompts.js` is. A prompt with nobody to
answer it has no answer, so it fails loudly; a capability dump has a perfectly
good one, which is the guess, labelled as a guess. It is also the rule the whole
feature is built on -- a CLI must not pay a round trip to print one line, so
nothing probes unless something asked.

`packages/sigil/scripts/terminal-probe.mjs --detect` is the other half and is not
replaced by this. That one is run by hand to falsify claims only a real terminal
can, and it reads `dist/` directly; this reads the same capabilities back through
the public API, which is also what makes it prove the API is usable from outside
the package.

## The element tree

|                                                      |                                                    |
| ---------------------------------------------------- | -------------------------------------------------- |
| [`element/01-tree.js`](element/01-tree.js)           | A tree, a stylesheet, a layout, and cells          |
| [`element/02-overlay.js`](element/02-overlay.js)     | An overlay, a stacking order, and a scrolling pane |
| [`element/03-focus.js`](element/03-focus.js)         | One router owns stdin, and Tab moves the focus     |
| [`element/04-mouse.js`](element/04-mouse.js)         | `:hover` from a hit test, a click, and the wheel   |
| [`element/05-drag.js`](element/05-drag.js)           | A drag, and the capture that makes one work        |
| [`element/06-panes.js`](element/06-panes.js)         | Full screen: a clip, a scroll and a stacking order |
| [`element/07-selection.js`](element/07-selection.js) | Selecting cells, and OSC 52 to the clipboard       |
| [`element/08-scroll.js`](element/08-scroll.js)       | Ten thousand rows, a scrollbar, and paint culling  |
| [`element/09-virtual.js`](element/09-virtual.js)     | The same list windowed: 49 elements, not 10,008    |
| [`element/10-sequences.js`](element/10-sequences.js) | `g g`, a leader key, and the pending state         |

The whole stack in one file, and the point of it is what it prints at the end: a
mutation says exactly what it implies and nothing else.

```sh
node demos/element/01-tree.js
```

The last eight need a terminal on both sides, because they read what you press. In
`04-mouse.js` the highlight is zero lines of component code for the same reason
the focus ring's is: the hit test sets a state and the stylesheet matches it with
`:hover`.

```sh
node demos/element/03-focus.js   # Tab, Shift-Tab, type, q
node demos/element/04-mouse.js   # move, click, scroll a tile, q
node demos/element/05-drag.js    # press the bar and drag past the edge, q
node demos/element/06-panes.js   # hover, scroll a pane, click a row, q
node demos/element/07-selection.js  # drag, alt-drag, ctrl-y to copy, q
node demos/element/08-scroll.js  # arrows, wheel, drag the thumb, tab, q
node demos/element/09-virtual.js # the same list, windowed
node demos/element/10-sequences.js  # g g, g, Space f, Ctrl-X Ctrl-S, q
```

**`10-sequences.js`** is the one place the three shapes of a pending sequence are
side by side, and the thing to watch is which of them waits. `g` and `g g` are
both bound, so a lone `g` has to find out which: the status line shows `g` and
half a second later `g` fires on its own, while a second `g` inside that window
fires the pair instead -- and an ordinary key inside the window, `x` say, fires
`g` at once, because a key that does not continue the sequence has answered the
question the deadline was waiting on. Escape and Backspace do not, and nor does
Ctrl-C: the first two are the user saying "forget it" rather than answering, and
Ctrl-C never reaches the trie. `Space` is the leader and nothing else, so it waits with
**no deadline at all** -- press it and leave it, and the `space` sits there,
because there is nothing to disambiguate and any key that does not continue it
already cancels it. And Ctrl-C quits from inside a half-entered sequence, because
a function binding sees every key before the trie is consulted at all. The
pending keys are a signal rather than a getter for the reason the status line
shows: a sequence committing on a deadline is not a key, so a redraw-on-keypress
could not follow it.

**`08-scroll.js`** is ten thousand rows in a twenty-row window, and the number is
the point: a frame paints the twenty rows on screen rather than the ten thousand
that exist, because paint culls a subtree whose extent misses its clip. The paint
goes from 34.8ms to 0.29ms on that tree — without it the demo is a slideshow, and
with it what is left is the layout, which is what windowing is for and is
deliberately not here: `09-virtual.js` is this list windowed. Those two numbers
are not this demo's to prove:
`node packages/sigil/scripts/benchmark-paint-cull.mjs` is what measures them, and
it checks the two grids are identical before it times anything.

Four things to try, each of which is a claim. The arrows, PageUp/PageDown and
Home/End are claimed only where the axis has somewhere to go, so a box whose
content _fits_ hands the key on rather than swallowing it — while one at its end
keeps it, since Home in a list already at its top is still that list's key rather
than the outer pane's. The wheel is three lines a notch and up
to four times that in a flick, which is the difference between crossing ten
thousand rows and 3,333 notches. The thumb drags, and the press capture is what
lets a drag wander off the bar and still end. And Tab walks the rows, with
`scrollIntoView()` wired to the focus ring, so tabbing past the last visible row
scrolls rather than leaving the highlight somewhere you cannot see.

**`09-virtual.js`** is that list with only the visible rows **built**, and it is
meant to be run straight after `08-scroll.js`: the two look the same, scroll the
same, report the same range and draw the thumb in the same place. The only visible
difference is the line at the bottom, which counts the elements that exist — 49
against the 10,008 that list comes to with every row built, measured both ways
(08 prints no count of its own). It reads 45 at the very bottom, which is the
arithmetic rather than a leak: at the end of the list there are only eighteen
rows left to see. Paint culling took the paint from 34.8ms to
0.29ms and left the **arrange** as the whole frame at 72ms; an element that does
not exist is not measured, not re-resolved and not painted, so a wheel notch goes
from 81ms to 0.61ms. What makes it cheap is that it is only a component: a spacer
above and below is an ordinary box with a declared height, so nothing in the
layout engine, the cascade, the paint walk or `scrollRange()` knows a window is in
play. `node packages/sigil/scripts/benchmark-virtual-list.mjs` is what measures
it, and it asserts three sides paint the same frame before it times any of them.

Four things to try, and Tab is the tier's honest edge. Scroll it every way —
Home and End are the sharpest, because the thumb reaches the very top and the very
bottom, which it could not do if the range came from what was built. **Resize the
terminal**, which writes no scroll offset at all: the window is rebuilt for the
rows the viewport gained, because the frame tells the viewport its new height after
the layout and lays out again before it paints. That used to leave the rows it
gained blank until something scrolled — ten held where forty-one were needed — and
is SIG-132. Then press Tab: the rows are focusable and Tab walks the ones that
**exist**, so the focus can never end up somewhere you cannot see — which is the
failure `scrollIntoView()` is wired to the focus ring to prevent, and a window
makes it unreachable rather than fixed. What it costs is the other direction:
tabbing past the last visible row wraps instead of scrolling on, because a row
nobody built is not in the ring. And press `+`, which adds a thousand rows while
nothing scrolls — a log growing — and the thumb shrinks at once: the count is the
app's own number, so the app says it moved, with `scrollControl(log).resync()`.

Each of the three mouse demos is for a claim the others cannot make.

**`04-mouse.js`** is the ordinary case: hover, click-to-focus and the wheel over an
inline canvas.

**`05-drag.js`** is the **capture**, which is invisible until you drag past the edge
of the region. A report arriving outside the canvas is dropped — a click on the log
above it is not the app's — and on its own that strands anything tracking a press:
the release lands outside, is dropped, and the thumb sticks to the pointer forever.
So while a button is held, the motion and the release go to whatever the press
landed on, wherever the pointer got to. Drag the bar off the left or right edge and
watch the readout keep counting past the canvas: that is the same thing `clientX`
does during a drag on a web page. There is deliberately no `drag` event — press,
move and release are three events a component already has, and what a drag _means_
differs per component. `components/62-slider.js` is the same drag in the `Slider`
element, which is what an app should reach for; this one stays hand-drawn because
what it shows is the fifteen lines a component writes on top of the capture.

**`06-panes.js`** is the other backend. It takes the whole screen, where translating
a report is free — the alternate buffer starts at the top-left, so there is no
cursor query to pay and nothing to re-learn on a resize — and spends that on the
three things the hit test claims. Scrolling moves the _boxes_ rather than the
drawing, so hovering a row of a scrolled pane needs no correction. The rows scrolled
out of a pane still have boxes, and those boxes are outside what the pane clips to,
so the pointer goes straight through them. And the overlay is written before both
panes and lifted with `z-index`, so it is painted last and hit first: hover it where
it covers a pane and the pane underneath does not light up.

It is also the demo written on `runApp()`, because the wiring it used to carry is
exactly what the runner is: a full-screen backend, a router given that backend as
the surface a report is translated against, a quit key, and the screen back before
the summary is printed. `q` exits `0` and Ctrl-C `130`, the code the demo hands
`process.exitCode`. Piped, where there is no mouse and no screen to own, the runner
refuses -- one line on stderr and exit `1`, which a script can test for, where one
frame of a full-screen app would be output nobody can use:

```sh
node demos/element/06-panes.js | cat; echo $?
# Error: Cannot run an app because stdin or the output is not a terminal: it needs somebody to type and a screen to draw on
# 1
```

**`07-selection.js`** is selection and the clipboard. Drag to select, alt-drag for
a rectangle -- which is what copies one pane of a two-column layout without the
other -- and Ctrl-Y to send it with OSC 52, which is what makes this work over ssh.
Three things to watch. The paragraph copies with its wrap points in it, because
the selection is over the _laid-out_ grid rather than over the tree. The braille
sparkline does not copy at all: `raw` elements are `selectable={false}` by
default, so a plot's block characters stay out of your clipboard. And there is no
success to report -- a terminal does not answer an OSC 52, several refuse it by
default, and tmux needs `set -g set-clipboard on` -- so the status line says the
bytes were written and nothing more. Paste somewhere to find out, which is the
only way there is. It needs no `motion: true`: a drag's motion is what `1002`
already reports.

Three things about the mouse are worth knowing before you run any of them.

**It takes away text selection.** A terminal reporting the mouse stops doing its
own, so while this demo is running, selecting and copying with the pointer does
not work. Shift-drag overrides it in most terminals and not all -- iTerm2 uses
alt/option and shift does nothing there at all, which is the terminal's own
choice and nothing an app can detect. That is the price of the feature rather
than a bug in the demo, and it is why an app has to ask for tracking rather than
getting it by default. **`07-selection.js` is the answer to it**: the app gives
selection back, over the painted grid, with Ctrl-Y to copy.

**`:hover` costs a report per cell of pointer travel.** It needs xterm's `1003`,
which reports every cell the pointer crosses for as long as the app runs, so the
demo opts in with `motion: true`. Without it `:hover` matches nothing — which is
what it did before there was a mouse at all, so no stylesheet changes meaning by
turning tracking on.

**Do not print a report's own bytes.** iTerm2 watches for a mouse report being
printed to the screen, because that is what a stuck mouse looks like — the TUI
died, tracking stayed on, and the shell is echoing the reports. Its check reduces
a report to its printable digits (`0;41;13M` for a press at column 41, row 13) and
looks for them in the next 100ms of screen text, so an app with a debug line that
dumps the raw sequence gets offered "Looks like mouse reporting was left on when
an ssh session ended unexpectedly or an app misbehaved. Turn it off?" — correctly,
from the terminal's point of view. These three demos print `(39, 11)` instead,
which is why they are quiet. If the bytes really are the point, space them out:
`ESC [ < 0 ; 41 ; 13 M` says the same thing and is not the thing. It is nothing to
do with the alternate screen, which was the guess for a while — the check runs on
either buffer.

Worth watching in the three inline demos: resize the window while one is running.
That throws the canvas's anchor away, so the backend no longer knows which screen
row it is on, and the first report afterwards is the one that pays for asking — the
status line does not move for that one click. `06-panes.js` has nothing to re-learn,
because a full-screen canvas is always at the origin.

## Signals

|                                                    |                                                                      |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| [`signals/01-resource.js`](signals/01-resource.js) | A value that loads: aborts what it superseded, holds its last answer |

Needs no terminal.

```sh
node demos/signals/01-resource.js
```

**`01-resource.js`** is the race every loader writes a counter for. A search is
typed faster than it answers and the first one is the slowest, so by hand the late
answer for `a` lands after the answer for `abc`. `resource()` aborts the load a new
key supersedes -- the demo's search stops its timer when the `AbortSignal` fires --
and an answer from a load that was aborted is never shown, even from a loader that
ignores the signal. The second half is a load that fails: `get()` rethrows, `error()`
reads it without the throw, `latest()` still answers the last good value for a
view to show beside it, and the next load that lands clears the error.

## The renderer

|                                                |                                                         |
| ---------------------------------------------- | ------------------------------------------------------- |
| [`renderer/01-app.js`](renderer/01-app.js)     | Bodies that run once, effects that update in place      |
| [`renderer/02-tasks.js`](renderer/02-tasks.js) | A list that keeps what each row holds, through moves    |
| [`renderer/03-debug.js`](renderer/03-debug.js) | Captured console output and frame stats, inside the app |

All three need a terminal on both sides, because they read what you press.

```sh
node demos/renderer/01-app.js    # Tab, space, a, d, q
node demos/renderer/02-tasks.js  # j/k, space, e, x, J/K, f, n, q
node demos/renderer/03-debug.js  # space, l, c, ctrl-g, q
```

**`01-app.js`** is what a component runtime _is_. A component is a function of
props that builds elements, its body runs **once**, and the reactive parts are
`createEffect()`s that write to the node they built — so the interesting thing to
watch is what does _not_ happen: the counter prints how many component bodies have
run, and that number does not move however much the screen changes.

**`02-tasks.js`** is the question that justifies the tax. `Show` and `For` exist
because an `if` in a body runs once and a `.map()` builds the list it saw, so a
conditional and a list have to be components — the only thing that can own a
branch and dispose it. What you buy for writing them out is in the reorder: each
row owns state nothing above it can see, and `J`/`K` move the row without the
expansion, the move count or the focus going anywhere, because a row keyed by
identity is the _same_ row rather than a new one at a new position.

The honest half is the filter. `f` cycles all/open/done, and a row filtered out is
**disposed** rather than hidden — so its expansion is gone when it comes back.
That is `For` keying on the items it was given, and `n` is the same rule one level
up: collapsing the list with `Show` loses every expansion at once. Hiding is
`visibility` and a different question.

`n` is also where the deferred frame shows through. Collapsing takes the focus with
the rows, and the ring does not repair that — nothing focused is a legitimate state,
and the element it would repair _to_ is exactly what has gone — so the app puts the
focus back itself on the way out. The obvious spelling does not work:
`listOpen.set(true)` only _marks_ the branch stale, so focusing immediately walks a
tree that still has no rows in it. There is a `view.frame()` in between, and that is
the one line of this demo you would not have guessed.

The panel at the bottom is why this demo was written rather than merely run. `e`
inspects a task, and the panel is a `Show` whose `when` produces a **value** — the
shape anybody writes for a detail pane, an error banner or a selected row. Press
`e` on one task and then on another and it follows, because `children` is handed
an _accessor_ onto what `when` produced. It was handed the value itself until this
demo existed, and then it did not follow: both tasks are present, so presence never
moved, so the branch was never rebuilt, and the panel described the first task for
the rest of the run.

**`03-debug.js`** is full screen, which is the case the overlay is for: that
backend holds what is written to it and flushes it on the way out, so the only
`console.log` you can read while the app is running is one inside the app. `ctrl-g`
toggles the pane -- `position: fixed`, so the counter above it does not move when it
appears, which is what lets the pane be appended to a root that knows nothing about
it.

`l` is the one thing worth doing deliberately, because it reads as a bug and is not.
It logs a line and the line does **not** appear: a write into the ring marks nothing
and asks for no frame, since a log line that asked for a frame from inside the effect
that logged it is a loop. Press `space` and it arrives, on the frame that was already
happening. The counter's own effect logs too, so most lines do appear at once -- the
write that caused the frame is what carried them in.

The stats line is where the second half of it shows. `f` is the frame number, `L`/`P`
is whether that frame laid out and painted, and `n/m el` is how many elements moved
out of how many there are -- and `m` stays at the app's own handful while the pane
holds hundreds of rows, because a stat that counted the pane would be a measurement
of the instrument. The four fields after it do include the pane, and for two
different reasons: `re` is how many elements the cascade re-resolved, which is a
count it hands back rather than a set to filter, and `c`/`b`/`s`/`w` are the
canvas's -- a cell count cannot leave a subtree out, since the diff is over a grid
and there is no tree left to ask which element painted a cell.

Without a terminal on **both** sides `02-tasks.js` and `03-debug.js` say so and
exit `0`, which is what the component demos do and for the same reason — the keys
arrive on stdin and the frame is drawn to the output, so either one being a pipe
means there is nothing to run:

```sh
node demos/renderer/02-tasks.js | cat
# This demo reads keys and draws frames, so it needs a terminal on both sides.
```

`01-app.js` is written on `runApp()`, which asks the same question and answers it
as a refusal a script can detect: one line on stderr and exit `1`, the same rule
`04-prompts.js` follows for a prompt. Run in a terminal, `q` exits `0` and Ctrl-C
`130`; the runner resolves the code and the demo's last lines set
`process.exitCode` from it, because `runApp()` touches neither that nor
`process.exit()`. The runner is what the hand-wired guard below was standing in
for.

Both sides is the point rather than pedantry, and `| cat` is exactly the case that
needs it: run from a terminal, stdin is still a TTY while stdout is a pipe. A guard
that asked only about stdin let that through, drew half a frame, and then threw an
`InputError` stack over a minified module — which is the failure
`demos/terminal/01-capabilities.js` already carries an entry for, and which four
demos still had. `demos.test.ts` cannot catch it: it spawns with stdin ignored, so
every demo it runs takes the no-terminal branch.

## Task guides

|                                                                |                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`guides/01-list-detail.js`](guides/01-list-detail.js)         | A list with a detail pane, kept in step by one signal              |
| [`guides/02-form-saves.js`](guides/02-form-saves.js)           | A form that validates, says why once a field is left, and saves    |
| [`guides/03-load-data.js`](guides/03-load-data.js)             | A table that loads: a spinner, an error state, and a refresh       |
| [`guides/04-prompt-progress.js`](guides/04-prompt-progress.js) | A command that prompts, shows progress, then a summary or `--json` |
| [`guides/05-settings.js`](guides/05-settings.js)               | Settings in a config file: `list`, `get` and `set`                 |
| [`guides/06-confirm.js`](guides/06-confirm.js)                 | A confirm before a destructive command, with `--yes`               |
| [`guides/07-test-a-screen.js`](guides/07-test-a-screen.js)     | Mounting a screen on a test terminal and reading what it drew      |
| [`guides/08-update-check.js`](guides/08-update-check.js)       | `updateCheck` on the schema, and the line a user reads             |

Each is the code of one guide in `packages/sigil/docs/` -- the guide quotes it, and
`packages/cli/test/task-guides.test.ts` fails if a quote stops matching. `01` to `03` are
full-screen and need a terminal on both sides; piped they refuse with one line and exit
`1`. The rest need none: `04` to `06` walk a few command lines of their own when you give
them none, and your own arguments are used instead.

```sh
node demos/guides/01-list-detail.js   # arrows, q
node demos/guides/02-form-saves.js    # Tab, type, Enter saves, Ctrl-C
node demos/guides/03-load-data.js     # r refreshes, q
node demos/guides/04-prompt-progress.js
node demos/guides/05-settings.js
node demos/guides/06-confirm.js
node demos/guides/07-test-a-screen.js
node demos/guides/08-update-check.js
```

`01` to `03` export their component and start themselves only when node was told to run the
file, which is what lets `task-guides.test.ts` and `07` mount the same `App` on a test
terminal. `05` writes to `TOOL_CONFIG` when that is set and the user's config directory
when it is not, and a bare run points it at a directory of its own that it removes.
