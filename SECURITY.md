# Security policy

## Reporting a vulnerability

Email [security@ttylabs.dev](mailto:security@ttylabs.dev). Please do not open a
public issue or pull request for it.

Include what you can of:

- the package and version, such as `@ttylabs/sigil` 0.0.2
- your operating system, and your Node.js or Bun version
- what an attacker could do, and what they would need first
- the steps or a small program that shows it

## Supported versions

sigil is pre-1.0. Fixes go into the next release, and older releases do not get
them, so please check that the problem is still there in the latest one.

## What this covers

- Every package published from this repository under `@ttylabs`.
- What sigil itself puts into the apps and binaries that `sigil build` and
  `sigil package` produce: its runtime library, its launcher and the packaging.

A bug in an app's own code is not covered, even when the app is built with sigil.
Please report it to that app's author.

For a vulnerability in a dependency, or in the Node.js or Bun inside a packaged
binary, please tell that project first. Do write to us if the way sigil uses it
makes the problem worse.
