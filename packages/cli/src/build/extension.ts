/**
 * An app that says it can be mounted, and whether the build agrees.
 *
 * A host mounts a sigil app by reading the `sigil` key of its `package.json`,
 * never by importing it -- an app run from source calls `main()` at the top of
 * its entry, so importing it to find out what it is would run it. The key is
 * `"sigil": { "extension": "./dist/extension.mjs" }`, and `sigil build` is what
 * writes the module it names (SIG-994).
 *
 * ## A second form that shares the host's runtime (SIG-1013)
 *
 * `extension.mjs` carries its own copy of the runtime, so a host that mounts it holds two.
 * `"sigil": { "shared": "./dist/extension.shared.mjs" }` names the same schema with
 * `@ttylabs/sigil` left as an import, which `sigil build` writes whenever the key is
 * there and which a host bundling the extension uses when its own runtime satisfies
 * `peerDependencies["@ttylabs/sigil"]`. Every other host reads `extension` as before.
 *
 * ## The build checks the key and never writes it
 *
 * The manifest is the author's: it is published, reviewed and read by other
 * tools, and a build that rewrote it would produce a diff nobody asked for in a
 * file the build is not supposed to own. So a key that names a file the build
 * does not produce is a **warning** that says which file it does produce, and
 * the author fixes it.
 *
 * A warning rather than an error, because the build is right about what it
 * wrote and the author may be about to publish from somewhere it is copied to
 * -- and because a published extension that does not resolve is the host's to
 * report, as a broken extension is reported by `extensions list` and never
 * breaks the host.
 */

import { runtimeVersion } from './bundled-extensions.ts';
import type { Diagnostic } from './diagnostic.ts';
import { RUNTIME, type DiscoveredApp } from './discover.ts';
import { readAppCatalogs } from './i18n.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { isRange } from '@ttylabs/sigil/extensions/install';
import { isAbsolute, relative, resolve, sep } from 'node:path';

/**
 * What the module a host mounts is written as, relative to the output directory.
 *
 * A name rather than a function of `binName`: the `sigil` key in a manifest
 * says where to find it and the build says what it is called, and a name that
 * followed the executable's would make the key depend on `--name`.
 */
export const EXTENSION_FILE = 'extension.mjs';

/** What the shared form is written as, beside {@link EXTENSION_FILE}, for the reason it is a name. */
export const SHARED_EXTENSION_FILE = 'extension.shared.mjs';

/**
 * Whether an app's manifest asks to be mountable.
 *
 * @param app - The app.
 * @returns `true` if the `sigil.extension` key is there, whatever it holds.
 */
export function wantsExtension(app: DiscoveredApp): boolean {
  return app.manifest.extension !== undefined;
}

/**
 * Whether the manifest asks for the shared form as well.
 *
 * @param app - The app.
 * @returns `true` if `sigil.shared` is a path, and `sigil.extension` is there to be
 *   mounted at all. A `shared` that is not a path is `checkExtension()`'s to say.
 */
export function wantsShared(app: DiscoveredApp): boolean {
  const { shared } = app.manifest;
  return wantsExtension(app) && typeof shared === 'string' && shared !== '';
}

/**
 * What is wrong with the `sigil` key, as warnings.
 *
 * @param app - The app.
 * @param out - The directory the build writes into, which is where the module
 *   the key has to name is written.
 * @returns Nothing for an app that does not ask to be mounted.
 */
export function checkExtension(app: DiscoveredApp, out: string): Diagnostic[] {
  const { description, extension, path, shared } = app.manifest;
  if (extension === undefined) {
    // a second form of a module nobody mounts: without the first key a host never
    // reads the manifest as an extension at all, so the second does nothing
    return shared === undefined
      ? []
      : [
          {
            file: path,
            message:
              'the "sigil.shared" key does nothing without "sigil.extension", which is what makes a host read this as an extension. Add "sigil.extension", or drop "sigil.shared"',
            severity: 'warning',
          },
        ];
  }

  const file = (message: string): Diagnostic => ({ file: path, message, severity: 'warning' });

  // a host lists a mounted extension by this, and it cannot import the module to
  // ask for the schema's `desc` -- that is what mounting lazily is for -- so an
  // extension with none is a blank line in its host's help
  const blank =
    typeof description === 'string' && description.trim() !== ''
      ? []
      : [
          file(
            'the "description" in package.json is missing, empty or not a string, and a host lists a mounted extension by it without importing the module, so its help would show none. Say what the app does in "description"'
          ),
        ];

  if (typeof extension !== 'string' || extension === '') {
    return [
      file(
        'the "sigil.extension" key must be the path of the module a host mounts, such as "./dist/extension.mjs"'
      ),
      ...blank,
    ];
  }

  return [
    ...misnamed(app, out, 'extension', extension, EXTENSION_FILE).map(file),
    ...checkShared(app, out).map(file),
    ...blank,
  ];
}

/**
 * What is wrong with `sigil.shared`, as the sentences of warnings.
 *
 * @param app - The app, whose manifest has `sigil.extension`.
 * @param out - The directory the build writes into.
 * @returns Nothing for an app that does not name a shared form.
 */
function checkShared(app: DiscoveredApp, out: string): string[] {
  const { peerRange, runtimeDependency, shared } = app.manifest;
  if (shared === undefined) {
    return [];
  }

  if (typeof shared !== 'string' || shared === '') {
    return [
      'the "sigil.shared" key must be the path of the module a host shares its runtime with, such as "./dist/extension.shared.mjs"',
    ];
  }

  const found = misnamed(app, out, 'shared', shared, SHARED_EXTENSION_FILE);

  // the range is what a host asks of its own runtime, and a manifest without one
  // is a form no host ever picks: the build still writes it, and nothing mounts it
  const unranged =
    typeof peerRange === 'string' && isRange(peerRange)
      ? []
      : [
          `the "sigil.shared" key is declared without a range this can read for the runtime in "peerDependencies" (\`"${RUNTIME}": "^<version>"\`), which is what a host checks its own against before sharing it, so no host would ever use it. ${removedByNpm(app, peerRange, runtimeDependency)}Add the peer range, or drop "sigil.shared"`,
        ];

  // a runtime the two share is one module state, so the host's catalog is the only one
  // there is and `locales` here is never loaded (SIG-1060). Said whether or not a host
  // would share it, because which host mounts this is not known here -- but not beside
  // the sentence above, which says no host ever will
  return [...found, ...unranged, ...(unranged.length ? [] : catalogNeverLoaded(app))];
}

/**
 * The likeliest reason a peer range is missing, and the line that puts it back.
 *
 * `npm install @ttylabs/sigil@<x>` -- an ordinary upgrade -- prints `Removing
 * peerDependencies.@ttylabs/sigil in favor of dependencies.@ttylabs/sigil` and deletes the
 * range from an app that names the runtime in both, which is what `sigil new` writes
 * (SIG-1113). Nothing in the warning said so, and an author left with it has no way to tell
 * a range somebody forgot from one their package manager took. This does not move the range:
 * where it lives is the extensions subsystem's decision, and the scaffold keeps both.
 *
 * Said only when the runtime is in `dependencies` and there is **no** range at all, which is
 * the state npm leaves; a range that is present and unreadable is a different mistake, and
 * the plain sentence names it.
 *
 * @param app - The app.
 * @param peerRange - What `peerDependencies["@ttylabs/sigil"]` holds, if anything.
 * @param runtimeDependency - What `dependencies["@ttylabs/sigil"]` holds, if anything.
 * @returns The sentences, ending in a space, or nothing.
 */
function removedByNpm(app: DiscoveredApp, peerRange: unknown, runtimeDependency: unknown): string {
  if (peerRange !== undefined || typeof runtimeDependency !== 'string') {
    return '';
  }

  const installed = runtimeVersion(app);
  const range = installed === undefined ? '^<version>' : `^${escapeControls(installed)}`;

  return `${RUNTIME} is in "dependencies" and not in "peerDependencies", which is what \`npm install ${RUNTIME}@<version>\` leaves behind: npm prints "Removing peerDependencies.${RUNTIME} in favor of dependencies.${RUNTIME}" and deletes the range. Put it back with \`"peerDependencies": { "${RUNTIME}": "${range}" }\`. `;
}

/**
 * What the shared form does to the schema's `locales`, as the sentence of a warning.
 *
 * A host that shares its runtime with an extension translates the extension's strings by
 * the host's catalog and loads none of the extension's, because loading it would take the
 * host's out of effect for the whole process. The self-contained form is unaffected, so an
 * extension that ships `locales` and a shared form is translated or not depending on the
 * host it is mounted by, and nothing at run time says so.
 *
 * @param app - The app, whose manifest names a shared form.
 * @returns A sentence when the schema spells `locales`, whatever it holds -- a computed or
 *   empty one included, since `readAppCatalogs()` says only that it was declared -- and
 *   nothing when it does not.
 */
function catalogNeverLoaded(app: DiscoveredApp): string[] {
  return readAppCatalogs(app).declared
    ? [
        'the schema declares "locales" and the app has a "sigil.shared" form: a host that shares its runtime with the extension translates it by the host\'s own catalog and never loads this one, so a sentence the host\'s catalog lacks stays in English. Put the translations the extension needs in the host\'s catalog, or drop "sigil.shared" so that the extension keeps its own',
      ]
    : [];
}

/**
 * The sentence for a key that names a file the build does not write, if it does.
 *
 * @param app - The app.
 * @param out - The directory the build writes into.
 * @param key - Which `sigil` key, for the message.
 * @param value - What it holds, a path.
 * @param written - The file the build writes for it, by name.
 * @returns At most one sentence.
 */
function misnamed(
  app: DiscoveredApp,
  out: string,
  key: 'extension' | 'shared',
  value: string,
  written: string
): string[] {
  // by the path it resolves to rather than by its spelling: `./dist/extension.mjs`
  // and `dist/extension.mjs` are one file, and `relative()` is what knows that
  // `c:\app` is `C:\App` where the file system is case-insensitive
  const produced = resolve(out, written);
  if (relative(produced, resolve(app.root, value)) === '') {
    return [];
  }

  const rel = relative(app.root, produced);
  // `./` only where the path is below the app: a hidden directory starts with a
  // dot and is not `./`, and a path on another drive is absolute and has no
  // relative spelling at all
  const where = (isAbsolute(rel) || rel.startsWith(`..${sep}`) ? rel : `.${sep}${rel}`).replaceAll(
    '\\',
    '/'
  );
  const named = isAbsolute(value) ? value : value.replaceAll('\\', '/');

  return [
    `the "sigil.${key}" key names ${escapeControls(named)}, which sigil build does not produce: it writes the ${key === 'shared' ? 'shared form' : 'extension'} to ${escapeControls(where)}. Change the key to name that file`,
  ];
}
