---
title: "sigil check"
path: ["check"]
description: "Check an app without building it"
---

# `sigil check`

Check an app without building it

## Usage

```
sigil check [options] [dir]
```

Read-only: it changes nothing. Idempotent: running it again with the same input changes nothing more.

## Arguments

| Argument | Type | Description |
| --- | --- | --- |
| `[dir]` | `string` | The app's root, defaulting to the working directory |

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--bin [file]` | `string` | Check the app as sigil build --bin would build it, with an executable of your own |
| `--commands [dir]` | `string` | The app's command directory, when its entry does not say |
| `--entry [file]` | `string` | The module declaring the app's schema, when the conventions find the wrong one |
| `--tree` | `bool` | Print the command tree as it resolved. Not with --json or --format |
| `--format [name]` | `string` | Present the result in this format |
| `--json` | `bool` | Present the result as JSON |

## Examples

Check the app in this directory

```
sigil check
```

See the commands it found, and the file behind each

```
sigil check --tree
```

Report as data, for CI or an agent

```
sigil check --json
```

Check an app in a monorepo from its root

```
sigil check apps/cli
```
