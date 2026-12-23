# @ttylabs/create-sigil

## Deliberate decisions

### `create` is `sigil new` in the same process (SIG-1431)

`npm create @ttylabs/sigil`, and pnpm's, vlt's and Bun's, each run this
package's one bin. It finds `@ttylabs/cli`'s bin through the dependency, puts
`new` in front of the arguments and imports it. There is no scaffold, question
or flag here.

- **Imported, not spawned.** The terminal, signals and exit code are then
  `sigil new`'s own, with nothing to forward and no second Node to start.
- **`@ttylabs/sigil` is a dependency too.** It is a peer of the toolchain, and
  naming it gives every package manager the one copy at this version.
- **What differs is passed as a global**, `Symbol.for('@ttylabs/cli.create')`:
  the command somebody typed, which `sigil new` prints in its help and in the
  second command it suggests, and the package manager, which is the default of
  its question. Not an environment variable, which the `git` and the install
  that `sigil new` starts would inherit. `packages/cli/src/scaffold/invocation.ts` reads
  it. Run as `sigil`, there is none and nothing changes.
- **The package manager is read here only.** npm, pnpm and Bun set
  `npm_config_user_agent`. vlt 1.10.1 sets none, and is told by
  `__VLT_INTERNAL_EXPLICIT`, which is vlt's own and undocumented: if it goes, a
  vlt user is shown npm's command. The user agent is read first, so `vlt create`
  typed inside an npm or pnpm script, whose variable it inherits, is taken for
  that manager; the other order gets the reverse case wrong.
- **The command differs per manager.** npm takes a flag as its own without `--`
  in front, and may run a copy it already has without `@latest`. vlt refuses the
  flag without `--`. pnpm and Bun hand a `--` on to `sigil new`, which refuses
  it, so theirs have none.
- **It checks the Node version itself.** `engines` only warns, and the toolchain
  ran far enough on Node 20 to write an app.

Each manager was run for real against a local registry holding packed tarballs
(npm 12.2.3, pnpm 12.29.0, vlt 1.10.1, Bun 1.5.0); each ran this package and
not `@ttylabs/sigil`. The tests are `packages/cli/test/create.test.ts`, which
run the built bin and need no network.
