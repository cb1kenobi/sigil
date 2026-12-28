---
title: "sigil package"
path: ["package"]
description: "Build an app and compile it into a single executable"
---

# `sigil package`

Build an app and compile it into a single executable

## Usage

```
sigil package [options] [dir]
```

## Arguments

| Argument | Type | Description |
| --- | --- | --- |
| `[dir]` | `string` | The app's root, defaulting to the working directory |

## Options

| Option | Type | Description |
| --- | --- | --- |
| `--aot` | `bool` | (Experimental) Compile ahead of time with Bun's bun compile: host platform only, Bun 1.5.0 or newer |
| `--commands [dir]` | `string` | The app's command directory, when its entry does not say |
| `--entry [file]` | `string` | The module declaring the app's schema, when the conventions find the wrong one |
| `--external [pkg]` | `string` | A package to import rather than inline, for one carrying a native binding (may be repeated) |
| `--features [list]` | `string` | Settle features in the binary, as in newDeploy,-legacyAuth; over sigil.json, name by name (may be repeated) |
| `--name [name]` | `string` | What the binary is called. Defaults to the name in package.json |
| `--no-clean` | `bool` | Keep what is already in the output directory |
| `--no-shake` | `bool` | Keep every utility rule, rather than only the ones the source can name |
| `--out [dir]` | `string` | Where the binaries go, relative to the app. Not where the build goes (default: release) |
| `--runtime [runtime]` | `string` | Which runtime the binary embeds, as bun or node, optionally bun@1.3.14. There is no default: it asks at a terminal and stops anywhere else, unless sigil.json names one |
| `--sign [identity]` | `string` | A codesigning identity for macOS. Ad-hoc by default, which is what makes it run |
| `--target [target]` | `string` | A \<platform\>-\<arch\> to build for, repeatable. Defaults to this machine (may be repeated) |
| `--format [name]` | `string` | Present the result in this format |
| `--json` | `bool` | Present the result as JSON |

## Examples

Make a binary for this machine, with Bun inside

```
sigil package --runtime bun
```

Make one with Node.js inside

```
sigil package --runtime node
```

Make a release for three platforms from one machine

```
sigil package --runtime bun --target darwin-arm64 --target linux-x64 --target windows-x64
```

package.runtime, package.target and package.out in sigil.json stand in for the flags; every key is in the guide (https://sigil.ttylabs.dev/docs/sigil-json)

```
sigil package
```

Package for another platform; a package with a native addon needs that platform's addon installed first (https://sigil.ttylabs.dev/docs/native-addons)

```
sigil package --runtime bun --target linux-x64
```
