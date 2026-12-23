# Companion packages

`@ttylabs/sigil` has no dependencies, so anything that needs one is a package of its own: an XML
or YAML config layer, a tree-sitter highlighter, an MCP server, a pseudo-terminal and screenshots.
An app that wants one installs it, and an app that does not pays nothing. Each takes
`@ttylabs/sigil` as a **peer dependency**, so the app and the package share the app's own copy of
the runtime. This page says what each is for and shows the smallest use of it; each package's
README is the full reference.

| Package                                                       | What it adds                                                            | Depends on                         |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------- |
| [`@ttylabs/config-xml`](#an-xml-config-layer)                 | An XML file as a layer of `createConfig()`                              | `@xmldom/xmldom`                   |
| [`@ttylabs/config-yaml`](#a-yaml-config-layer)                | A YAML file as a layer of `createConfig()`                              | `yaml`                             |
| [`@ttylabs/highlight-tree-sitter`](#tree-sitter-highlighting) | A `Highlighter` that reads code with a real grammar                     | `web-tree-sitter`, the grammars    |
| [`@ttylabs/mcp`](#an-mcp-server)                              | The app's commands as MCP tools, served over stdio                      | nothing                            |
| [`@ttylabs/pty`](#a-pseudo-terminal)                          | A pseudo-terminal for a child process, for `TerminalView` or on its own | `@lydell/node-pty`, under Node     |
| [`@ttylabs/screenshot`](#screenshots)                         | A canvas, or a testing screen, as SVG or PNG                            | nothing, plus the fonts it bundles |

## An XML config layer

`xml()` is a store for [`createConfig()`](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/README.md#sigilconfig),
beside the `json()` and `jsonc()` stores the runtime has. Attributes and child elements share one
path space, so `<server port="9090"/>` and `<server><port>9090</port></server>` are both
`server.port`. A single element is a scalar unless the schema says it is a list, so pass the
config's `schema` to the store as well whenever a setting is `multiple`. It writes back through the
DOM, keeping the rest of the document.

```sh
npm install @ttylabs/config-xml
```

```js
import { xml } from '@ttylabs/config-xml';
import { createConfig } from '@ttylabs/sigil/config';

const schema = { 'server.port': { type: 'int', default: 8080 } };

const config = await createConfig({
  schema,
  layers: [{ name: 'system', readOnly: true, store: xml('/etc/myapp/config.xml', { schema }) }],
});

config.get('server.port');
```

The mapping, the lists, what a write keeps and what XML cannot hold are in the
[`@ttylabs/config-xml` README](https://github.com/cb1kenobi/sigil/blob/main/packages/config-xml/README.md).

## A YAML config layer

`yaml()` is the same kind of store for a YAML file. It reads YAML 1.2's core schema, follows merge
keys and aliases, and writes by editing the document, so the file's own comments and layout are
kept. A write that would touch an anchor, an alias or a merge key is refused rather than made.

```sh
npm install @ttylabs/config-yaml
```

```js
import { yaml } from '@ttylabs/config-yaml';
import { createConfig } from '@ttylabs/sigil/config';

const config = await createConfig({
  schema: { 'server.port': { type: 'int', default: 8080 } },
  layers: [{ name: 'system', readOnly: true, store: yaml('/etc/myapp/config.yaml') }],
});

config.get('server.port');
```

See the [`@ttylabs/config-yaml` README](https://github.com/cb1kenobi/sigil/blob/main/packages/config-yaml/README.md).

## Tree-sitter highlighting

Every place sigil highlights code -- `markdown()`, `diff()`, `codeView()`, `TextArea()` and the
prompts -- takes a `highlight` function, and by default that is `highlightCode()`, a lexer.
`treeSitterHighlighter()` loads WebAssembly grammars and resolves with a function of the same
shape that reads code with a parser instead. Loading is asynchronous and highlighting is not, so
load it once at startup and pass it wherever a `highlight` goes.

```sh
npm install @ttylabs/highlight-tree-sitter
```

```js
import { treeSitterHighlighter } from '@ttylabs/highlight-tree-sitter';
import { markdown } from '@ttylabs/sigil/components';

const highlight = await treeSitterHighlighter({ languages: ['typescript', 'json'] });

highlight('const a = 1;', 'ts');
// [ { start: 0, end: 5, token: 'keyword' }, { start: 10, end: 11, token: 'number' } ]
markdown(source, { highlight });
```

It has grammars for JavaScript, TypeScript, TSX, JSON, Bash, YAML, Markdown and diffs, and takes
grammars of your own. `languages` says which to load (all of them by default). A highlighter that
is made and thrown away calls `dispose()`. An app bundled into one file has to say where
`web-tree-sitter.wasm` is, with `runtime`. See the
[`@ttylabs/highlight-tree-sitter` README](https://github.com/cb1kenobi/sigil/blob/main/packages/highlight-tree-sitter/README.md).

## An MCP server

`mcpCommand()` is a command that serves every other command of the app as an
[MCP](https://modelcontextprotocol.io) tool, over stdin and stdout. Each tool's input schema is
the command's options and arguments, and each call runs the command in a child process of its own,
exactly as from a terminal. A progress bar or spinner the command runs is reported as progress, and
a prompt is asked of the client's user when the client can ask.

```sh
npm install @ttylabs/mcp
```

```js
import { mcpCommand } from '@ttylabs/mcp';

export default {
  name: 'mycli',
  commands: {
    mcp: mcpCommand(),
    // ...the app's own commands
  },
};
```

`@ttylabs/mcp/protocol` is the protocol layer on its own, `serveTools()`, for a server whose tools
are not an app's commands. [Agent-friendly apps](agent-friendly.md#serve-it-over-mcp-ttylabsmcp)
covers when to use it, and the
[`@ttylabs/mcp` README](https://github.com/cb1kenobi/sigil/blob/main/packages/mcp/README.md) the
protocol. `sigil mcp` in `@ttylabs/cli` is a different thing: a server for an agent to run a
full-screen app and read its screen.

## A pseudo-terminal

`TerminalView` runs a child over pipes by default, with the emulator in `@ttylabs/sigil/vt`, and a
program that checks for a terminal -- a shell, an editor, `top` -- refuses to draw over a pipe.
`@ttylabs/pty` gives the child a real pseudo-terminal: it reads `isTTY` as true, learns its size
from the terminal, and gets echo, line editing and Ctrl-C. `spawnInEmulator()` takes the place of
the one in `@ttylabs/sigil/vt`, and `spawn()` is the pty on its own.

```sh
npm install @ttylabs/pty
```

```js
import { spawn } from '@ttylabs/pty';

const pty = spawn('top', [], { cols: 100, rows: 30 });
const decoder = new TextDecoder();
pty.onData((data) => process.stdout.write(decoder.decode(data, { stream: true })));
pty.write('q');
const { code, signal } = await pty.exited;
```

Under Node it is node-pty, which is a native module: an app built with `sigil build` keeps
`@ttylabs/pty` external (`"build": { "external": ["@ttylabs/pty"] }` in
[`sigil.json`](sigil-json.md)), and `sigil build` warns when it would inline it. Under Bun it is
Bun's own terminal, so `sigil package --runtime bun` makes a single binary with nothing to install,
while `--runtime node` refuses an app that uses it. It runs on macOS, Linux and Windows 10 1809 or
newer, and not on Alpine or another musl system. See the
[`@ttylabs/pty` README](https://github.com/cb1kenobi/sigil/blob/main/packages/pty/README.md).

## Screenshots

`screenshot()` draws a frame as SVG, or as PNG with `format: 'png'`, in a bundled JetBrains Mono
with a symbol fallback: for a README, a bug report or a visual regression test. It takes a canvas's
`snapshot()`, a `Screen` from `@ttylabs/sigil/testing`, or any cell buffer with the style table it
was painted through. It is synchronous, and returns a string for SVG and the bytes for a PNG.

```sh
npm install @ttylabs/screenshot
```

```js
import { screenshot } from '@ttylabs/screenshot';
import { writeFileSync } from 'node:fs';

canvas.present();
writeFileSync('frame.svg', screenshot(canvas.snapshot()));
writeFileSync('frame.png', screenshot(canvas.snapshot(), { format: 'png', scale: 2 }));
```

A snapshot is of what was presented, so a canvas with no terminal behind it has a blank one until
it calls `present()`. The same frame and options draw the same image on every machine; the colour
scheme is the one thing read from the environment, so a golden-file test passes `env: {}`. Colours,
fonts and every option are in the
[`@ttylabs/screenshot` README](https://github.com/cb1kenobi/sigil/blob/main/packages/screenshot/README.md).
