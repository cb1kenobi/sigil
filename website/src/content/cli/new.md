`sigil new` writes a complete TypeScript or JavaScript app: a command you can run, a test, a linter setup, a release workflow, and an `AGENTS.md` that points coding agents at the docs for the version you installed. It then runs `git init` and installs the dependencies.

At a terminal it asks about anything a flag did not answer. With `--yes` it takes the defaults and asks nothing, which is how a script or an agent runs it.

Inside a pnpm, npm, vlt, Bun or Yarn workspace, the app is made as a package of that workspace. It uses the workspace's package manager, adds itself to the workspace file if the globs do not cover it, and leaves out what the root already has. Pass `--no-workspace` for a project that stands alone.
