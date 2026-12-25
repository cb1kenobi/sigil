---
title: "sigil api"
path: ["api"]
description: "Look an export of the installed @ttylabs/sigil up, or list a subpath: its subpath, signature and docs"
---

# `sigil api`

Look an export of the installed @ttylabs/sigil up, or list a subpath: its subpath, signature and docs

## Usage

```
sigil api [options] <name>
```

Read-only: it changes nothing. Idempotent: running it again with the same input changes nothing more.

## Arguments

| Argument | Type | Description |
| --- | --- | --- |
| `<name>` | `string` | An export of @ttylabs/sigil (a function, a constant, an interface or a type alias), or a subpath such as ./components to list what it exports |

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--comments` | `bool` | Keep the JSDoc of the members inside the signature, where it describes them |
| `--dir [dir]` | `string` | Resolve @ttylabs/sigil from here instead of the working directory |
| `--format [name]` | `string` | Present the result in this format |
| `--json` | `bool` | Present the result as JSON |

## Examples

Find which subpath exports a name, and what it takes

```
sigil api createResource
```

List what a subpath exports

```
sigil api ./signals
```

Keep the notes on an interface's members

```
sigil api WhichOptions --comments
```

Answer as data, for an agent or a script

```
sigil api which --json
```
