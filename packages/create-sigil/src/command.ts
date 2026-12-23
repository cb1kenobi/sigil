/**
 * Who ran this bin, and the command somebody would type to run it again.
 */

/** What `sigil new` reads: the command it prints, and its default package manager. */
export interface Create {
  /** To be followed by the project's name and any flags. */
  command: string;
  /** The package manager that ran `create`, where it can be told. */
  manager?: string;
}

/**
 * Reads the package manager out of the environment it gave this process.
 *
 * npm, pnpm and Bun set `npm_config_user_agent`, as `<name>/<version> ...`. vlt
 * sets none, and leaves `__VLT_INTERNAL_EXPLICIT` for what it starts. Anything
 * else is answered with npm's command and no manager.
 *
 * npm takes a flag as its own without a `--` in front, and may run a copy it
 * already has without `@latest`; vlt refuses the flag without the `--`. pnpm and
 * Bun hand a `--` on to the app, so theirs have none.
 *
 * @param env - The environment.
 * @returns The command and the manager.
 */
export function detectCreate(env: Readonly<Record<string, string | undefined>>): Create {
  const manager =
    env.npm_config_user_agent?.split('/', 1)[0] ||
    (env.__VLT_INTERNAL_EXPLICIT === undefined ? undefined : 'vlt');
  const suffix = manager === 'vlt' ? ' --' : '';

  return manager === 'pnpm' || manager === 'bun' || manager === 'vlt'
    ? { command: `${manager} create @ttylabs/sigil${suffix}`, manager }
    : {
        command: 'npm create @ttylabs/sigil@latest --',
        manager: manager === 'npm' ? manager : undefined,
      };
}
