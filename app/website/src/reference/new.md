---
title: "sigil new"
path: ["new"]
description: "Create a new app"
---

# `sigil new`

Create a new app

## Usage

```
sigil new [options] [project-name]
```

## Arguments

| Argument | Type | Description |
| --- | --- | --- |
| `[project-name]` | `string` | The package name, which may be scoped; the directory and executable are named after it |

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--bin [name]` | `string` | What the executable is called, defaulting to the name without its scope |
| `--cwd [dir]` | `string` | The directory to create it in, defaulting to the working directory |
| `--dir [path]` | `string` | Exactly the directory to create it in |
| `--lang [js\|ts]` | `string` | Which language the app is written in |
| `--linter [oxlint\|eslint\|biome\|none]` | `string` | Which linter to set up |
| `--no-git` | `bool` | Do not run git init |
| `--pm [pnpm\|vlt\|npm\|bun\|yarn]` | `string` | Which package manager to set the app up with |
| `--no-install` | `bool` | Do not install dependencies |
| `--layout [single\|multi]` | `string` | One command (single) or a commands directory (multi) |
| `--no-workspace` | `bool` | Make a standalone project, even inside a monorepo |
| `--syntax [jsx\|ui]` | `string` | Which template syntax the full-screen app is written in: jsx, or ui for the Sigil UI template |
| `--no-tui` | `bool` | Do not include a full-screen app, and do not ask |
| `--tui` | `bool` | Include a full-screen app, launched from the app itself |
| `--tui-command [name]` | `string` | Include a full-screen app, launched from a command of this name |
| `-y, --yes` | `bool` | Take the defaults for anything not passed. The name has none, so it is still required |

## Examples

Start an app; it asks about what no flag answers

```
sigil new my-cli
```

Take every default, for a script or an agent

```
sigil new my-cli --yes
```

Add a CLI to a monorepo, as a package of the workspace

```
sigil new @acme/cli --dir apps/cli --bin acme --yes
```

Include a full-screen app, launched from a command

```
sigil new my-cli --tui-command dashboard --yes
```

Write one command, with no subcommands, in JavaScript

```
sigil new my-cli --layout single --lang js --yes
```

Make a standalone project inside a monorepo

```
sigil new my-cli --no-workspace --yes
```
