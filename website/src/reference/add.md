---
title: "sigil add"
path: ["add"]
description: "Copy a component into your app, so you own it"
---

# `sigil add`

Copy a component into your app, so you own it

## Usage

```
sigil add [options] [components...]
```

## Arguments

| Argument | Type | Description |
| --- | --- | --- |
| `[components...]` | `string...` | The entries to copy in, named as the listing shows them, or as @scope/package/entry for another registry. With none, lists what the registry has |

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--dir [path]` | `string` | Where they land, overriding sigil.json and the convention |
| `--force` | `bool` | Overwrite a file that is already there |
| `-y, --yes` | `bool` | Write without asking |

## Examples

List what there is to copy

```
sigil add
```

Copy one, without being asked first

```
sigil add spinner --yes
```

Copy several into a directory you name

```
sigil add select-key badge --dir src/ui --yes
```

Replace a copy you have with the current one

```
sigil add spinner --force --yes
```

Copy from another package's registry

```
sigil add @acme/ui/button
```
