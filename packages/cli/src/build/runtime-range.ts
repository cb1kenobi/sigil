/**
 * The runtime this toolchain builds an app against, and the check that the app has it.
 *
 * `sigil build` writes code that imports names out of the app's own installed
 * `@ttylabs/sigil` -- the template emitter's helpers, the entry's `main` and the rest, and
 * the symbols the generated schema carries -- so the two packages share a protocol with a version on neither end. The
 * toolchain's manifest names the runtimes it was written against in `peerDependencies`
 * (SIG-1114), and `checkRuntime()` is the one place that range is asked of the app's copy.
 *
 * ## Which copy, and which range
 *
 * The app's copy is `runtimeVersion()` -- the nearest `node_modules` above the app, which
 * is where the bundler looks, and the one definition of that. The range is the toolchain's
 * **own** manifest's, found by walking up from this file to the package named
 * `@ttylabs/cli`: the built toolchain keeps this code in `dist/chunks/` and the source
 * run is `src/build/`, so a fixed `../` would be right for one of them and wrong for the
 * other. The toolchain keeps its own exact dependency on the runtime as well, because it
 * runs one itself; the peer says what the *app's* must be.
 *
 * ## Asked twice
 *
 * The published bin asks the same question of the runtime the toolchain is about to load, before it
 * imports anything from it (`launcher.ts`, SIG-1152), through `refuseRuntime()`; this file is
 * bundled into that launcher, so it may import nothing that holds a parser or a native binding.
 *
 * ## What it says to do
 *
 * The install line is the app's package manager's (`package-manager.ts`), read off the app
 * and not off whatever ran the toolchain. An app installed by Yarn Plug'n'Play has no
 * `node_modules` and is refused as unsupported rather than as having no runtime (SIG-1120).
 *
 * ## What it cannot judge, it does not refuse
 *
 * A range `isRange()` does not read is no range, and the check says nothing -- nor does
 * an empty one, which says nothing either. That is
 * what a checkout is: the manifest there says `workspace:^`, which only the package
 * manager turns into `^<version>` when it packs, so the repository's own examples and
 * tests build against a toolchain that has not been told what it is for. A version is
 * judged by the installer's `satisfies()` -- one semver reader -- so a pre-release is
 * held to npm's rule, which allows `1.0.0-rc.2` under `^1.0.0-rc.1` and not under
 * `^1.0.0`.
 */

import { word } from '../shell.ts';
import { displayPath } from './diagnostic.ts';
import type { DiscoveredApp } from './discover.ts';
import { installCommand, pnpFileOf } from './package-manager.ts';
import { type AppRoot, RUNTIME, runtimeVersion } from './runtime.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { isRange, satisfies } from '@ttylabs/sigil/extensions/install';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The toolchain's own package name, which is how its manifest is told from an app's. */
const TOOLCHAIN = '@ttylabs/cli';

/** What the toolchain's manifest says about the runtime. */
export interface RuntimeRange {
  /** The range as written, which is `workspace:^` in a checkout. */
  readonly range: string;
  /** The toolchain's own version. */
  readonly version: string;
}

/**
 * The runtime range the toolchain declares, read from its own manifest.
 *
 * @param from - The directory to start the walk from. This file's own, unless a test
 *   stands a manifest somewhere else.
 * @returns The range and the toolchain's version, or `undefined` when no manifest names
 *   one.
 */
export function ownRuntimeRange(from: string = import.meta.dirname): RuntimeRange | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    try {
      const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as {
        name?: unknown;
        peerDependencies?: Record<string, unknown>;
        version?: unknown;
      };

      if (json.name === TOOLCHAIN) {
        const range = json.peerDependencies?.[RUNTIME];
        return typeof range === 'string'
          ? { range, version: typeof json.version === 'string' ? json.version : 'unknown' }
          : undefined;
      }
    } catch {
      // no manifest here, or not one that reads: the next directory up
    }

    if (dirname(dir) === dir) {
      return undefined;
    }
  }
}

/**
 * Refuses an app whose installed runtime is not one this toolchain was written against.
 *
 * @param app - The app.
 * @param own - What the toolchain declares; read from its own manifest when not given.
 * @throws A `CLIError` naming both versions and what to install, when the runtime is
 *   missing or outside the range. Nothing when the toolchain declares no range it can
 *   read.
 */
export function checkRuntime(
  app: DiscoveredApp,
  own: RuntimeRange | undefined = ownRuntimeRange()
): void {
  refuseRuntime(app, () => runtimeVersion(app), own);
}

/**
 * The judgement `checkRuntime()` makes, over a runtime version that is asked for rather than
 * read from the app, so that the launcher (`launcher.ts`) asks it of the copy the toolchain is about
 * to load -- which is the app's under pnpm and not the nearest `node_modules` to a directory --
 * and says exactly the words the toolchain says (SIG-1152). One function, so the two refusals
 * cannot come to disagree.
 *
 * @param app - The directory the package manager is read from, and the one named when no
 *   runtime is found.
 * @param installed - The runtime's version, or `undefined` when it is not installed. Asked
 *   only after the toolchain's range has been found to be one that can be judged.
 * @param own - What the toolchain declares.
 * @throws A `CLIError`, as `checkRuntime()` does.
 */
export function refuseRuntime(
  app: AppRoot,
  installed: () => string | undefined,
  own: RuntimeRange | undefined
): void {
  if (!own || own.range.trim() === '' || !isRange(own.range)) {
    return;
  }

  const found = installed();
  const toolchain = `${TOOLCHAIN} ${escapeControls(own.version)}`;
  const range = escapeControls(own.range);

  // asked only when something is to be refused, which is the one time it is wanted
  const install = (): string =>
    installCommand(app, escapeControls(word(`${RUNTIME}@${own.range}`)));

  if (found === undefined) {
    // an app installed by Yarn Plug'n'Play has no `node_modules` for the runtime to be in,
    // and "found no installed runtime" would send the author to install what they have installed
    const pnp = pnpFileOf(app);
    if (pnp !== undefined) {
      throw new CLIError(
        `This app is installed with Yarn Plug'n'Play (${escapeControls(displayPath(pnp))}), which sigil does not support: ${toolchain} reads the runtime out of a \`node_modules\`, and Plug'n'Play has none.\n  Install with a node_modules instead: set \`nodeLinker: node-modules\` in .yarnrc.yml and run \`yarn install\`.`
      );
    }

    throw new CLIError(
      `Found no installed ${RUNTIME} with a version to read, in the node_modules of ${escapeControls(displayPath(app.root))} or any directory above it. ${toolchain} builds an app against ${RUNTIME} ${range}.\n  Install it: ${install()}`
    );
  }

  if (!satisfies(found, own.range)) {
    throw new CLIError(
      `${RUNTIME} ${escapeControls(found)} is installed for this app, and ${toolchain} builds against ${RUNTIME} ${range}: the code it writes imports helpers from the runtime, and those are not the same across versions.\n  Install a matching runtime: ${install()}\n  Or install the ${TOOLCHAIN} that matches ${RUNTIME} ${escapeControls(found)}.`
    );
  }
}
