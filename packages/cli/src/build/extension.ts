/**
 * An app that says it can be mounted, and whether the build agrees.
 *
 * A host mounts a sigil app by reading the `sigil` key of its `package.json`,
 * never by importing it -- an app run from source calls `main()` at the top of
 * its entry, so importing it to find out what it is would run it. The key is
 * `"sigil": { "extension": "./dist/extension.mjs" }`, and `sigil build` is what
 * writes the module it names (SIG-994).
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

import type { Diagnostic } from './diagnostic.ts';
import type { DiscoveredApp } from './discover.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { isAbsolute, relative, resolve, sep } from 'node:path';

/**
 * What the module a host mounts is written as, relative to the output directory.
 *
 * A name rather than a function of `binName`: the `sigil` key in a manifest
 * says where to find it and the build says what it is called, and a name that
 * followed the executable's would make the key depend on `--name`.
 */
export const EXTENSION_FILE = 'extension.mjs';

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
 * What is wrong with the `sigil` key, as warnings.
 *
 * @param app - The app.
 * @param out - The directory the build writes into, which is where the module
 *   the key has to name is written.
 * @returns Nothing for an app that does not ask to be mounted.
 */
export function checkExtension(app: DiscoveredApp, out: string): Diagnostic[] {
  const { description, extension, path } = app.manifest;
  if (extension === undefined) {
    return [];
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

  // by the path it resolves to rather than by its spelling: `./dist/extension.mjs`
  // and `dist/extension.mjs` are one file, and `relative()` is what knows that
  // `c:\app` is `C:\App` where the file system is case-insensitive
  const produced = resolve(out, EXTENSION_FILE);
  if (relative(produced, resolve(app.root, extension)) === '') {
    return blank;
  }

  const rel = relative(app.root, produced);
  // `./` only where the path is below the app: a hidden directory starts with a
  // dot and is not `./`, and a path on another drive is absolute and has no
  // relative spelling at all
  const where = (isAbsolute(rel) || rel.startsWith(`..${sep}`) ? rel : `.${sep}${rel}`).replaceAll(
    '\\',
    '/'
  );
  const named = isAbsolute(extension) ? extension : extension.replaceAll('\\', '/');

  return [
    file(
      `the "sigil.extension" key names ${escapeControls(named)}, which sigil build does not produce: it writes the extension to ${escapeControls(where)}. Change the key to name that file`
    ),
    ...blank,
  ];
}
