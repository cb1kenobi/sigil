/**
 * The features a build settled, as the built runtime reads them back (SIG-1367).
 *
 * `sigil build` writes `"features": { "newDeploy": false }` of `sigil.json`, merged with
 * `--features`, into the bundle as a `define`, for the reason the update check's configuration is:
 * the runtime has no file of the app's to read, and a `define` is the one thing that reaches a
 * module the bundle inlined. It is the source of truth for a settled name -- the list variable,
 * the config and the app's function are not asked, and `setFeature()` refuses -- so a read the
 * build did not recognise still gets the settled value, which is what makes recognising one an
 * optimisation and never a change in behaviour.
 *
 * Unbuilt, nothing replaces the identifier, `typeof` is the one operator that is legal on a name
 * nothing declared, and no feature is settled: an app run from source never is.
 */

/** The identifier the build replaces, which the toolchain writes and the runtime reads. */
export const FEATURES_DEFINE = '__SIGIL_FEATURES__';

declare const __SIGIL_FEATURES__: string | undefined;

/**
 * What the build settled, by name, or nothing when this app was not built with any.
 *
 * Read on every call rather than kept: it is a handful of names, read once per `main()`, and a
 * test replaces the global between runs.
 *
 * @returns Each settled name and whether it is on.
 */
export function settledFeatures(): ReadonlyMap<string, boolean> {
  const settled = new Map<string, boolean>();
  if (typeof __SIGIL_FEATURES__ !== 'string') {
    return settled;
  }

  try {
    const parsed: unknown = JSON.parse(__SIGIL_FEATURES__);
    if (parsed !== null && typeof parsed === 'object') {
      for (const [name, value] of Object.entries(parsed)) {
        if (typeof value === 'boolean') {
          settled.set(name, value);
        }
      }
    }
  } catch {
    // a value that will not parse is this build's own bug and not the app's: the answer is the one
    // an unbuilt app gets, rather than a throw out of every `main()`
  }

  return settled;
}

/**
 * Whether this app was built with a feature settled, one way or the other.
 *
 * A name settled off is in no byte of the build, so what a built app knows of it is that it is not
 * declared -- and a gate that names it, in a module the build did not rewrite, reads that as
 * closed (SIG-1368). `settledFeatures()` cannot say, since a build that settled only names off
 * writes `{}`.
 *
 * @returns Whether the build wrote the define.
 */
export function builtWithSettled(): boolean {
  return typeof __SIGIL_FEATURES__ === 'string';
}
