# @ttylabs/create-sigil

Creates a [sigil](https://github.com/cb1kenobi/sigil) app, with nothing installed first:

```sh
npm create @ttylabs/sigil@latest my-cli
pnpm create @ttylabs/sigil my-cli
vlt create @ttylabs/sigil my-cli
bun create @ttylabs/sigil my-cli
```

It runs `sigil new`, from [`@ttylabs/cli`](https://github.com/cb1kenobi/sigil/tree/main/packages/cli)
at the same version, so it asks the same questions and takes the same flags. npm
and vlt need `--` before the flags; pnpm and Bun take them as they are:

```sh
npm create @ttylabs/sigil@latest -- my-cli --lang ts --yes
pnpm create @ttylabs/sigil my-cli --lang ts --yes
vlt create @ttylabs/sigil -- my-cli --lang ts --yes
bun create @ttylabs/sigil my-cli --lang ts --yes
```

`--help` lists them. The app is set up with the package manager that ran
`create`, where that is npm, pnpm or vlt and more than one is installed; `--pm`
chooses another. Node.js 22.19.0 or newer is required, with Bun too.

Run inside a monorepo, it adds the app to the workspace as a package, with the
workspace's own package manager. See
[Add a CLI to a monorepo](https://github.com/cb1kenobi/sigil/blob/main/packages/cli/README.md#add-a-cli-to-a-monorepo).

[Getting started](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/docs/getting-started.md)
goes on from the app it writes.
