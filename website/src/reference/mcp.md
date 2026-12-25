---
title: "sigil mcp"
path: ["mcp"]
description: "Serve a full-screen app to an agent over MCP: start it, press keys, read the screen"
---

# `sigil mcp`

Serve a full-screen app to an agent over MCP: start it, press keys, read the screen

## Usage

```
sigil mcp [options]
```

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--allow [command]` | `string` | Start only this command, as written or as PATH resolves it. It limits which program starts, not what the program does (may be repeated) |
| `--cwd [dir]` | `string` | Run programs in this directory or inside it, and nowhere else |

## Examples

Give the server to Claude Code

```
claude mcp add sigil -- npx -y @ttylabs/cli mcp
```

Let it run programs in this directory, and nowhere outside it

```
claude mcp add sigil -- npx -y @ttylabs/cli mcp --cwd .
```

Let it start only the app you are working on

```
claude mcp add sigil -- npx -y @ttylabs/cli mcp --allow ./dist/my-cli.mjs
```
