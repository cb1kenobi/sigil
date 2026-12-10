/**
 * Reading what somebody typed after `extensions install`.
 *
 * Three kinds, tried in an order that is the whole of the rule. Anything that
 * cannot be a URL or a package name is a path, and the first thing asked is
 * whether it is one **before** any URL is parsed, because `new URL('C:\\x')` is
 * a perfectly good URL whose scheme is `c:`.
 */

import { expand } from '../../paths.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { hasCredentials, redactUrl } from './download.js';
import { fileURLToPath } from 'node:url';

/** What a source is, before anything has been fetched or read. */
export type ParsedSource =
  /** An https URL. */
  | { readonly kind: 'url'; readonly url: string }
  /** A package on npm. `spec` is empty when none was typed. */
  | { readonly kind: 'npm'; readonly name: string; readonly spec: string; readonly text: string }
  /** A path, or a `file:` URL already turned into one. Not yet resolved, and not yet looked at. */
  | { readonly kind: 'path'; readonly path: string };

/** A drive letter, which `new URL()` would take for a scheme. */
const DRIVE = /^[A-Za-z]:/;

/**
 * A package name, as npm spells one, with the optional version, tag or range.
 *
 * Case is allowed because old packages have it; what is refused is anything a
 * URL path would rewrite, which is also what makes the name safe to put in one.
 */
const NPM = /^((?:@[a-z0-9~-][a-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*)(?:@(.+))?$/;

/** `@scope/name` and nothing else: no spec, no second slash, no backslash. */
const SCOPED = /^@[^/\\@]+\/[^/\\@]+$/;

/** A scheme, which a package name cannot contain: it has a colon. */
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** `npm:`, which is how npm says "the package called this, on the registry". */
const NPM_PREFIX = /^npm:/i;

/**
 * Reads a source.
 *
 * In order, and the first match decides:
 *
 * 1. **A path.** A drive letter or a UNC path (checked first, as above), or
 *    anything starting with `.`, `/` or `\`, or `~`, `~/` or `~\`, or a `file:` URL, or a name
 *    ending in `.tgz`. A directory is linked and a file extracted, which is
 *    asked of the disk later; this only says it is local.
 * 2. **An `https://` URL.** Plain `http://` is refused: what is verified is read
 *    over the same channel as what it verifies.
 * 3. **An npm name**, with an optional `@version`, tag or range, and with an
 *    optional `npm:` in front of it: `npm:foo@1` is `foo@1`.
 *
 * Bare `foo` is therefore always an npm name and never a relative directory:
 * `./foo` is how a directory is named, which is npm's own rule. `~user` is
 * neither, and is refused: it is a shell's way to a user's home directory, which
 * nothing here looks up, and reading it as a package called `~user` would
 * install something a person did not mean; `npm:~user` is the registry's
 * package of that name, since the prefix says it is not a path (it is mounted
 * under `--name`, a mount not starting with `~`). An unscoped name
 * ending in `.tgz` is a file and never a package, with or without `npm:` or a
 * version, as npm reads it. An alias, `name@npm:other@1`, is
 * refused too: the mount comes from the package's own name, and `--name` is the
 * way to another.
 *
 * @param text - What was typed.
 * @param options - `windows` reads a `file:` URL as a Windows platform would,
 *   which is the process's platform unless a test is asking about the other.
 * @returns The source.
 * @throws A `CLIError` for something that is none of the three, naming why.
 */
export function parseSource(
  text: string,
  options: { readonly windows?: boolean } = {}
): ParsedSource {
  const windows = options.windows ?? process.platform === 'win32';

  // a control character at either end is read past by a URL parser and is no
  // path anybody meant, so it is refused with the space `trim()` would take
  if (!text || /^[\p{Cc}\s]|[\p{Cc}\s]$/u.test(text)) {
    throw new CLIError(
      `"${escapeControls(redactUrl(text))}" is not something to install: name an npm package, an https URL, a .tgz file or a directory.`
    );
  }

  // a drive letter or a UNC path, before any URL parse
  if (DRIVE.test(text) || text.startsWith('\\\\')) {
    return { kind: 'path', path: text };
  }

  if (/^[./\\]/.test(text) || text === '~' || /^~[\\/]/.test(text)) {
    return { kind: 'path', path: text.startsWith('~') ? expand(text) : text };
  }

  // `~user` and `~user/x` are a shell's spelling of somebody's home, and `~` and
  // `~/x` were taken above; one that starts with `~` and is neither is refused
  // rather than read as a package or a relative path called `~user`
  if (text.startsWith('~')) {
    throw new CLIError(
      `Cannot install ${escapeControls(redactUrl(text))}: \`~user\` is a shell's way to another user's home directory, which is not looked up here. Write ~/name for your own home directory, ./~name for a directory called that, or npm:~name --name word for a package called that.`
    );
  }

  if (/^file:/i.test(text)) {
    // `file:./x` is how npm writes a relative path, and fileURLToPath() would
    // read it as `/x`: a different file than the one typed
    if (!/^file:\//i.test(text)) {
      throw new CLIError(
        `Cannot read ${escapeControls(redactUrl(text))} as a file path: a file: URL is absolute, file:///path. A relative path is written ./path.`
      );
    }

    return { kind: 'path', path: fileUrlPath(text, windows) };
  }

  if (/^https:\/\//i.test(text)) {
    // before anything is fetched, recorded or printed: a token in a URL is one
    // that would sit in a file on disk and in the terminal's scrollback
    if (hasCredentials(text)) {
      throw new CLIError(
        `Refusing ${escapeControls(redactUrl(text))}: a URL with credentials in it (user:password@ or token@) is not installed from, because the address is kept in the extension's record and printed. Download the file and install that, or use a signed address that carries its token in the query string, which is used and never shown.`
      );
    }

    // a URL has no space or control character in it, and where one sits a parser
    // may read a different authority than the text shows, so nothing is echoed
    if (/[\p{Cc}\s]/u.test(text)) {
      throw new CLIError(
        'Refusing an https URL with a space or a control character in it: write it percent-encoded, with %20 for a space.'
      );
    }

    return { kind: 'url', url: text };
  }

  if (/^http:\/\//i.test(text)) {
    throw new CLIError(
      `Refusing ${escapeControls(redactUrl(text))}: only https URLs are installed from, because what is verified is read over the same connection as what it verifies.`
    );
  }

  if (SCHEME.test(text) && !NPM_PREFIX.test(text)) {
    throw new CLIError(
      `Cannot install from ${escapeControls(redactUrl(text))}: git sources are not supported yet. Install from an npm package name, an https URL to a tarball, a .tgz file or a directory.`
    );
  }

  // after the schemes, so `https://host/ext.tgz` is the URL it looks like; a
  // name that ends in `.tgz` and has none is a file -- unless it is a scoped
  // package name, which npm reads as a registry package whatever it ends in
  if (/\.tgz$/i.test(text) && !SCHEME.test(text) && !SCOPED.test(text)) {
    return { kind: 'path', path: text };
  }

  // `npm:foo@1` names the registry's `foo`, which is what a bare `foo@1` does
  const bare = text.replace(NPM_PREFIX, '');

  const at = bare.indexOf('@', 1);
  const match = NPM.exec(bare);

  if (!match) {
    throw new CLIError(
      `"${escapeControls(redactUrl(text))}" is not an npm package name. A relative directory is written ./name, and an https URL begins with https://.`
    );
  }

  // an unscoped name ending in `.tgz` is the file it was above, as npm reads it:
  // `npm:foo.tgz` is "aliases only work for registry deps" and `foo.tgz@1` is no
  // tag, so neither is read as a package that happens to be called that
  if (!match[1]!.startsWith('@') && /\.tgz$/i.test(match[1]!)) {
    throw new CLIError(
      `Cannot install ${escapeControls(redactUrl(text))}: ${escapeControls(redactUrl(match[1]!))} is a file, and a file takes no npm: prefix and no version. Write ./${escapeControls(redactUrl(match[1]!))} for one in this directory.`
    );
  }

  // the `@` that separates the name from its spec is the first one past the
  // scope's own, which is what `indexOf('@', 1)` is
  const spec = at === -1 ? '' : bare.slice(at + 1);

  // a version, a tag and a range have no colon, so a spec with one is something
  // else spelled after a name: an alias (`name@npm:other@1`) or a source of
  // another kind (`name@github:user/repo`); one ending in `.tgz` is a file, which
  // npm refuses beside a name for the same reason
  if (spec.includes(':') || /\.tgz$/i.test(spec)) {
    throw new CLIError(
      `Cannot install ${escapeControls(redactUrl(text))}: "${escapeControls(redactUrl(spec))}" is not a version, a tag or a range. An alias, \`name@npm:other\`, and a git or URL source after a name are not supported. Install the package by its own name, and use --name to mount it as something else.`
    );
  }

  return { kind: 'npm', name: match[1]!, spec, text: bare };
}

/**
 * A `file:` URL as a path, and only through `fileURLToPath()`.
 *
 * Never by slicing off the scheme: `file:///C:/x` is `/C:/x` that way, and
 * `file://server/share` is nothing. A host is refused where the platform has no
 * use for one, which is what `fileURLToPath()` says.
 */
function fileUrlPath(text: string, windows: boolean): string {
  try {
    return fileURLToPath(text, { windows });
  } catch (error) {
    throw new CLIError(
      `Cannot read ${escapeControls(redactUrl(text))} as a file path: ${escapeControls(redactUrl((error as Error).message))}`
    );
  }
}
