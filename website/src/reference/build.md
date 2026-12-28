---
title: "sigil build"
path: ["build"]
description: "Build an app into a bundle that depends on nothing"
---

# `sigil build`

Build an app into a bundle that depends on nothing

## Usage

```
sigil build [options] [dir]
```

## Arguments

| Argument | Type | Description |
| --- | --- | --- |
| `[dir]` | `string` | The app's root, defaulting to the working directory |

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--bin [file]` | `string` | An executable of your own, bundled instead of a generated one |
| `--commands [dir]` | `string` | The app's command directory, when its entry does not say |
| `--entry [file]` | `string` | The module declaring the app's schema, when the conventions find the wrong one |
| `--external [pkg]` | `string` | A package to import rather than inline, for one carrying a native binding (may be repeated) |
| `--features [list]` | `string` | Settle features for this build, as in newDeploy,-legacyAuth; over sigil.json, name by name (may be repeated) |
| `--name [name]` | `string` | What the built executable is called. Defaults to the name in package.json |
| `--no-clean` | `bool` | Keep what is already in the output directory |
| `--no-shake` | `bool` | Keep every utility rule, rather than only the ones the source can name |
| `--no-sourcemap` | `bool` | Skip the sourcemaps, which are several times the size of the code |
| `--out [dir]` | `string` | Where the bundle goes, relative to the app (default: dist) |
| `--format [name]` | `string` | Present the result in this format |
| `--json` | `bool` | Present the result as JSON |

## Examples

Build the app in this directory into dist

```
sigil build
```

Build an app in a monorepo from its root

```
sigil build apps/cli
```

Turn a feature on, and another off, for good in this build

```
sigil build --features newDeploy,-legacyAuth
```

A flag beats sigil.json for one build; every key it takes, compileCache included, is in the guide (https://sigil.ttylabs.dev/docs/sigil-json)

```
sigil build --no-sourcemap
```

Leave a package that loads a native addon as an import; the guide covers carrying it in the build instead (https://sigil.ttylabs.dev/docs/native-addons)

```
sigil build --external @node-rs/xxhash
```
