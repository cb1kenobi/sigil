/**
 * The runtime package, and where an app has it installed: its name, and the walk that finds its
 * copy and reads its package manager.
 *
 * Its own module, and not `discover.ts` or `bundled-extensions.ts`, where these were: both import
 * the parser, and the launcher (`launcher.ts`) bundles what it reads into one file that must hold no
 * import of the runtime and nothing native. `discover.ts` re-exports `RUNTIME`, so its readers are
 * unchanged.
 */

import type { DiscoveredApp } from './discover.ts';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * What makes a directory an app this can check.
 *
 * Exported because two other places name the same package and each had its own
 * spelling of it: `generate.ts` imports `main` from it in the entry it writes,
 * and the bundle tells rolldown to compile JSX against its `./jsx-runtime`. The
 * package whose presence in a manifest makes a directory a sigil app is the
 * package the built app imports and the package whose JSX runtime it uses, so it
 * is one constant -- the rule `COLOR_PROPERTIES` and `INHERITED` already follow,
 * met over a string.
 */
export const RUNTIME = '@ttylabs/sigil';

/**
 * What the package manager and the runtime's version are read from: a directory, and nothing a
 * discovery found. The launcher asks about the directory it was run in, before any app has been
 * discovered, and a `DiscoveredApp` is a structural superset, so the toolchain's own callers pass
 * theirs unchanged.
 */
export interface AppRoot {
  /** The directory the walk starts from. */
  readonly root: string;
}

/**
 * The version of `@ttylabs/sigil` the app's own bundle inlines.
 *
 * Found the way the bundler finds it: the nearest `node_modules` above the app's **real**
 * path that holds the package, and its manifest. The root is resolved through symlinks first,
 * because the bundler and node resolve from where a file is and not from how it was reached:
 * `sigil check link-to-app` has the runtime hoisted above the target, not above the link
 * (SIG-1114). `require.resolve()` is not that -- it also reads
 * `NODE_PATH`, which pnpm sets to its own store, so it could name a copy the bundler
 * never looks at.
 *
 * It takes a `DiscoveredApp` and not an `AppRoot`, though it reads only the root: the type is
 * erased from the launcher's bundle, and a test passes it a whole discovered app as a literal,
 * which a type of one property would refuse as an excess one.
 *
 * @param app - The app.
 * @returns The version, or `undefined` when the runtime or its version cannot be read.
 */
export function runtimeVersion(app: DiscoveredApp): string | undefined {
  for (const dir of ancestorsOf(app)) {
    try {
      const file = join(dir, 'node_modules', '@ttylabs', 'sigil', 'package.json');
      const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown };
      return typeof version === 'string' ? version : undefined;
    } catch {
      // not here, or not readable: the next directory up is where the bundler looks
    }
  }

  return undefined;
}

/**
 * The app's root and every directory above it, nearest first, from the **real** path of the
 * root: the walk the bundler and node make, to the file system root. The runtime's version is
 * read over all of it; the package manager that installed it and a Plug'n'Play file are read over
 * the part of it a repository or a workspace bounds (SIG-1120, SIG-1150: `package-manager.ts`).
 *
 * @param app - The app.
 * @returns The directories, ending at the file system root.
 */
export function* ancestorsOf(app: AppRoot): Generator<string> {
  let start = resolve(app.root);
  try {
    start = realpathSync(start);
  } catch {
    // not there, which every walk reports as nothing found
  }

  for (let dir = start; ; dir = dirname(dir)) {
    yield dir;

    if (dirname(dir) === dir) {
      return;
    }
  }
}
