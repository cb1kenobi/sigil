#!/usr/bin/env node
/**
 * What the `sigil` bin runs first: the runtime's range is asked of the copy the toolchain is
 * about to load, and only then is the toolchain loaded (SIG-1152).
 *
 * The toolchain imports `@ttylabs/sigil` -- its root, `./error-handler`, `./output` and more
 * -- from the first line of its entry, and which copy that is depends on the package manager:
 * npm gives it a nested copy of the exact version it was written against, and pnpm gives it
 * **the app's own**, even when that copy is outside the toolchain's range. An older runtime
 * lacks the subpaths this one imports, so Node failed with `ERR_PACKAGE_PATH_NOT_EXPORTED`
 * before the refusal `sigil check` prints could be reached. Code in front of the import is the
 * only thing that can answer, and this is that code.
 *
 * It imports **nothing from the runtime**, and so does everything it bundles: the build
 * (`scripts/build-launcher.mjs`) inlines the one range check (`refuseRuntime()`), the semver
 * reader and the error handler from the copy of the runtime the toolchain was *built* against,
 * and fails when any import is left that is not a `node:` builtin. What it reads is the
 * toolchain's own manifest for the range, and the runtime's manifest for the version.
 *
 * Only the `sigil` bin runs it: `node src/sigil.ts` (the `dev` script) goes straight to the
 * toolchain, where `inspect()` makes the same check for an app, and a built app has no launcher of this kind
 * because `sigil build` has already checked its range. (A built app with `"compileCache"` on has
 * a different one, which is `build/launcher.ts`.)
 */

import { ownRuntimeRange, refuseRuntime } from './build/runtime-range.ts';
import { RUNTIME } from './build/runtime.ts';
import { errorHandler } from '@ttylabs/sigil';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The version of the runtime the toolchain would import, resolved the way its own `import` does.
 *
 * `import.meta.resolve()` is the ESM resolution the toolchain's imports use, from a file beside
 * the toolchain's entry -- not `require.resolve()`, which reads `NODE_PATH` too, and not a walk
 * for the nearest `node_modules` to the directory the user is standing in. The root entry is what
 * is resolved because every runtime has one and `./package.json` is exported by only the newer
 * ones; its manifest is the nearest `package.json` above it that names the runtime.
 *
 * @returns The version, or `undefined` when it cannot be found or read: the launcher refuses
 *   only what it can judge, and the toolchain's own import says what is wrong with the rest.
 */
function resolvedRuntimeVersion(): string | undefined {
  try {
    for (let dir = dirname(fileURLToPath(import.meta.resolve(RUNTIME))); ; dir = dirname(dir)) {
      try {
        const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
          name?: unknown;
          version?: unknown;
        };

        if (json.name === RUNTIME) {
          return typeof json.version === 'string' ? json.version : undefined;
        }
      } catch {
        // no manifest here: the next directory up
      }

      if (dirname(dir) === dir) {
        return undefined;
      }
    }
  } catch {
    // not resolvable, which the toolchain's import reports
    return undefined;
  }
}

let refused = false;

try {
  const version = resolvedRuntimeVersion();

  // the directory the user is in stands for the app, since no command has been read yet and
  // `sigil build ./other` names one only after the toolchain has loaded: it is where the package
  // manager is read from, for the line that says what to install
  if (version !== undefined) {
    refuseRuntime({ root: process.cwd() }, () => version, ownRuntimeRange());
  }
} catch (error) {
  errorHandler(error);
  refused = true;
}

// the toolchain, which is what the build wrote as `sigil.mjs` before the launcher took the name
// (`scripts/build-launcher.mjs`). Not a literal in the `import()`, which the bundler would try to
// find and a type check would try to resolve in a tree where it does not exist yet; and not a static
// import, which is read before anything above runs
const TOOLCHAIN_ENTRY = './toolchain.mjs';

if (!refused) {
  await import(TOOLCHAIN_ENTRY);
}
