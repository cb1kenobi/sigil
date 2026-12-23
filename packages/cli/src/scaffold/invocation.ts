/**
 * What `sigil new` calls itself, and which package manager ran it.
 *
 * `@ttylabs/create-sigil` imports the toolchain into its own process and leaves a
 * global saying both, since somebody who ran `create` has no `sigil` on their
 * `PATH`. Run as `sigil`, there is none.
 */

/** Read per call, so that it does not matter when the global was set. */
function createdBy(): { command?: string; manager?: string } | undefined {
  return (globalThis as Record<symbol, unknown>)[Symbol.for('@ttylabs/cli.create')] as
    | { command?: string; manager?: string }
    | undefined;
}

/**
 * The command that starts a new app, as the reader can type it.
 *
 * @returns The command, to be followed by the project's name and any flags.
 */
export function newCommand(): string {
  return createdBy()?.command ?? 'sigil new';
}

/**
 * The package manager that ran `create`, if that is how this process started.
 *
 * @returns `npm`, `pnpm`, `vlt`, `bun`, or `undefined`.
 */
export function invokingManager(): string | undefined {
  return createdBy()?.manager;
}
