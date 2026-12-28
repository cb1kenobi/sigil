<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="website/public/brand/sigil-lockup-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="website/public/brand/sigil-lockup-light.svg">
    <img alt="sigil" src="website/public/brand/sigil-lockup-light.svg" height="64">
  </picture>
</p>

<p align="center"><strong>Command-line apps in TypeScript, with nothing else to install.</strong></p>

<p align="center">
  <a href="https://sigil.ttylabs.dev">Website</a> ·
  <a href="https://sigil.ttylabs.dev/docs/getting-started">Getting started</a> ·
  <a href="https://sigil.ttylabs.dev/docs">Docs</a> ·
  <a href="https://sigil.ttylabs.dev/examples">Examples</a>
</p>

Start an app:

```sh
npm create @ttylabs/sigil@latest my-cli    # or pnpm, vlt or bun create @ttylabs/sigil
```

sigil is a framework for building CLI apps in Node.js, and the toolchain that
packages them. The heart of it is a multi-pass hierarchical argument parser
built for CLIs that lean heavily on subcommands. On top of that it is a
component runtime for full-screen terminal apps: a cell canvas, stylesheets
with real selectors, a flexbox layout engine, signals, and templates in JSX or a
tagged string. The runtime has **zero dependencies, always.**

<p align="center">
  <a href="https://sigil.ttylabs.dev/examples">
    <img alt="Six example apps built on sigil: a dashboard, a git client, a text editor with a Markdown preview, a file manager, a chat interface and a system monitor" src=".github/readme/examples.png" width="100%">
  </a>
</p>

Those are some of the [examples](examples), each a complete full-screen app.
They are played back, in a terminal, at
[sigil.ttylabs.dev/examples](https://sigil.ttylabs.dev/examples).

## Packages

This is a pnpm workspace with nine published packages.

| Package                                                            | Name                             | What it is                                                                                         |
| ------------------------------------------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`packages/sigil`](packages/sigil)                                 | `@ttylabs/sigil`                 | The runtime an app is written against. **Zero dependencies, always.**                              |
| [`packages/cli`](packages/cli)                                     | `@ttylabs/cli`                   | The toolchain. Provides the `sigil` bin and may depend on whatever it needs.                       |
| [`packages/config-xml`](packages/config-xml)                       | `@ttylabs/config-xml`            | An XML config store for an app that wants one. Opt-in, and brings its own parser.                  |
| [`packages/config-yaml`](packages/config-yaml)                     | `@ttylabs/config-yaml`           | A YAML config store, the same way. Opt-in, and brings its own parser.                              |
| [`packages/highlight-tree-sitter`](packages/highlight-tree-sitter) | `@ttylabs/highlight-tree-sitter` | A tree-sitter syntax highlighter for every seam that takes one. Opt-in, and brings its own parser. |
| [`packages/create-sigil`](packages/create-sigil)                   | `@ttylabs/create-sigil`          | What `npm create @ttylabs/sigil` runs: `sigil new`, with nothing installed first.                  |
| [`packages/mcp`](packages/mcp)                                     | `@ttylabs/mcp`                   | A sigil app's commands as MCP tools, served over stdio. Opt-in.                                    |
| [`packages/pty`](packages/pty)                                     | `@ttylabs/pty`                   | A pseudo-terminal for the terminal element, under Node and Bun. Opt-in.                            |
| [`packages/screenshot`](packages/screenshot)                       | `@ttylabs/screenshot`            | A canvas as SVG or PNG, with the fonts it needs. Opt-in.                                           |

The split exists because the artifacts answer to different constraints. A
CLI is installed by end users, so install weight is the whole point of the
zero-dependency rule — but a compiler that has to bundle, tree-shake, and emit
a binary has no business rewriting rollup. Keeping them apart lets each be
honest: an app that builds through `@ttylabs/cli` inlines the runtime and ships
no `node_modules` at all, and an app that skips the build still depends on
nothing. The last five are separate packages for the same reason: an app that
wants XML config, tree-sitter highlighting, an MCP server or screenshots installs a thing that brings what
it needs, and an app that does not pays nothing.

See [`packages/sigil/README.md`](packages/sigil/README.md) for the API, and
[`packages/sigil/docs/parser.md`](packages/sigil/docs/parser.md) for the parser
reference.

## Commands

Run from the repository root. `build`, `test`, and `type-check` fan out through
turborepo; `lint` and `fmt` are repo-wide and run in one pass.

```sh
pnpm test          # vitest, every package
pnpm check         # type-check + lint + format check
pnpm build         # tsdown -> packages/*/dist
pnpm fmt           # oxfmt --write
pnpm readme        # the picture above, again, after pnpm record
```

To work in one package, run the same scripts from inside it, or use
`pnpm --filter @ttylabs/sigil test`.

## Demos

Small runnable examples, one idea each — see [`demos/`](demos). They import
`@ttylabs/sigil` by name, so they need a build first:

```sh
pnpm build
node demos/parser/01-hello.js
```

## License

MIT
