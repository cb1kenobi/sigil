/**
 * Reading what somebody typed after `extensions install`, or declared in a schema's
 * `extensions`: one rule, with the words for each (see {@link SourceContext}).
 *
 * Five kinds, tried in an order that is the whole of the rule. Anything that
 * cannot be a URL or a package name is a path, and the first thing asked is
 * whether it is one **before** any URL is parsed, because `new URL('C:\\x')` is
 * a perfectly good URL whose scheme is `c:`.
 */

import { expand } from '../../paths.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { hasCredentials, redactGitUrl, redactUrl } from './download.js';
import { fileURLToPath } from 'node:url';

/**
 * What a source is being read for, which decides its wording and one rule about its ends.
 *
 * - `install`: what was typed after `extensions install`. A refusal names the value and the
 *   action (`Cannot install ...`), and whitespace at either end is a stray space.
 * - `declaration`: a value of a schema's `extensions`, whose caller names it and says what
 *   it was for. A refusal is the reason alone, with nothing about installing in it, and
 *   whitespace at the end of a path is part of the path.
 *
 * The kind a value is, and which values are refused, are the same in both.
 */
export type SourceContext = 'declaration' | 'install';

/** What a source is, before anything has been fetched or read. */
export type ParsedSource =
  /** An https URL. */
  | { readonly kind: 'url'; readonly url: string }
  /** A package on npm. `spec` is empty when none was typed. */
  | { readonly kind: 'npm'; readonly name: string; readonly spec: string; readonly text: string }
  /** A path, or a `file:` URL already turned into one. Not yet resolved, and not yet looked at. */
  | { readonly kind: 'path'; readonly path: string }
  /** A GitHub repository, fetched as a tarball through GitHub's API: no `git` needed. `shown` is `github:owner/repo`. */
  | {
      /** Whether it was typed as `owner/repo`, which could have meant a directory. */
      readonly bare: boolean;
      readonly kind: 'github';
      readonly owner: string;
      readonly ref?: string;
      readonly repo: string;
      readonly shown: string;
    }
  /**
   * Any other git repository, fetched with `git`. `url` is what git is given and may
   * carry a query that is used and never shown; `shown` is the address as it may
   * be printed and kept.
   */
  | { readonly kind: 'git'; readonly ref?: string; readonly shown: string; readonly url: string };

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

/**
 * `owner/repo` with an optional `#ref`, which npm reads as GitHub. An owner is
 * letters, digits and hyphens, so it cannot start with the `@` of a scope or be
 * a path; `.` and `..` are the two repository names that are not names.
 */
const BARE_GITHUB = /^([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:#([\s\S]*))?$/;

/** `github:owner/repo` with an optional `#ref`: the same two names, so the same rule. */
const PREFIXED_GITHUB =
  /^github:([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:#([\s\S]*))?$/i;

/**
 * A git address that is a URL: `git+https://`, `git+ssh://` and `git+file://`.
 * Group 2 is the transport, absent for `git://`. `git://` and `git+http://` are
 * matched so that they can be refused by name.
 */
const GIT_URL = /^git(\+([A-Za-z][A-Za-z0-9.+-]*))?:\/\//i;

/**
 * An scp-form address, `user@host:path`, which is what a git host's "clone over
 * SSH" button copies. It looks like `name@spec` with a colon in the spec, which is
 * refused as an alias, so what tells them apart is that the user is `git` or the
 * host has a dot in it: every real host, and no `name@github:user/repo`. A user
 * does not start with a `-`, since an address that did would be an option to `ssh`.
 */
const SCP =
  /^([A-Za-z0-9_][A-Za-z0-9._-]*)@([A-Za-z0-9][A-Za-z0-9.-]*):([^#-][^#]*)(?:#([\s\S]*))?$/;

/**
 * What a ref may be: a branch, a tag or a commit, written the way git writes a
 * reference name -- components of letters, digits and `._+-`, none starting with a
 * `.`, a `-` or a `+` (a leading `+` is a forced refspec). Narrower than git on purpose: nothing that could be read as an
 * option, a revision expression (`^`, `~`, `@{`), a path, or a `:` is a ref.
 */
const REF = /^[A-Za-z0-9_][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._+-]*)*$/;

/**
 * A refusal, in the words of what the source is being read for. An install names the value
 * (`lead` and `subject`) and a declaration does not, because its caller has already.
 */
function refuse(
  context: SourceContext,
  lead: string,
  subject: string,
  reason: string,
  declared = reason
): CLIError {
  return new CLIError(context === 'declaration' ? declared : `${lead} ${subject}: ${reason}`);
}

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
 * 3. **A git repository**: `github:owner/repo`, `git+https://`, `git+ssh://`,
 *    `git+file://` or the scp form `git@host:owner/repo.git`, each with an
 *    optional `#ref`; `git://` and `git+http://` are refused; and a bare `owner/repo`, which is GitHub as npm reads it
 *    (after a name ending `.tgz`, so `a/b.tgz` is still a file).
 * 4. **An npm name**, with an optional `@version`, tag or range, and with an
 *    optional `npm:` in front of it: `npm:foo@1` is `foo@1`.
 *
 * Bare `foo` is therefore always an npm name and never a relative directory:
 * `./foo` is how a directory is named, which is npm's own rule. `~user` is
 * neither, and is refused: it is a shell's way to a user's home directory, which
 * nothing here looks up, and reading it as a package called `~user` would
 * install something a person did not mean; `npm:~user` is the registry's
 * package of that name, since the prefix says it is not a path (it is mounted
 * under `--name`, a mount not starting with `~`). An unscoped name ending in
 * `.tgz` is a file and never a package, with or without `npm:` or a version, as
 * npm reads it. An alias, `name@npm:other@1`, is refused too, and so is a source
 * written after a name (`name@github:user/repo`): the mount comes from the
 * package's own name, and `--name` is the way to another.
 *
 * Two things depend on what it is being read for. The words of a refusal: an install says
 * `Cannot install X: ...`, and a declaration says the reason alone, since the caller
 * (`locate()` in `manifest.ts`) names the value and what it was for. And the ends: whitespace
 * at either end of a value is refused for an install, where it is a stray space from a paste,
 * and kept at the end of a path in a declaration, where it is a file name that has one; a
 * control character at either end is refused in both.
 *
 * @param text - What was typed.
 * @param options - `windows` reads a `file:` URL as a Windows platform would,
 *   which is the process's platform unless a test is asking about the other.
 *   `context` is what it is being read for, and is `install` unless a schema's declaration
 *   is the one asking.
 * @returns The source.
 * @throws A `CLIError` for something that is none of the five kinds, naming why.
 */
export function parseSource(
  text: string,
  options: { readonly context?: SourceContext; readonly windows?: boolean } = {}
): ParsedSource {
  const windows = options.windows ?? process.platform === 'win32';
  const context = options.context ?? 'install';

  // a drive letter or a UNC path, which is asked before any URL parse; or a spelling of a
  // path that starts with a character no package name and no URL does
  const drive = DRIVE.test(text) || text.startsWith('\\\\');
  const local = drive || /^[./\\]/.test(text) || text === '~' || /^~[\\/]/.test(text);

  // a control character at either end is read past by a URL parser and is no
  // path anybody meant, so it is refused with the space `trim()` would take --
  // except at the end of a declared path, which is the file it names
  if (
    !text ||
    (context === 'declaration' && local
      ? /\p{Cc}$/u.test(text)
      : /^[\p{Cc}\s]|[\p{Cc}\s]$/u.test(text))
  ) {
    throw new CLIError(
      context === 'declaration'
        ? text
          ? 'it has whitespace or a control character at one end: only a path written with a leading ., /, \\, ~/ or a drive letter may end in whitespace, and none may end in a control character'
          : 'it is empty'
        : `"${escapeControls(redactUrl(text))}" is not something to install: name an npm package, an https URL, a .tgz file or a directory.`
    );
  }

  if (drive) {
    return { kind: 'path', path: text };
  }

  if (local) {
    return { kind: 'path', path: text.startsWith('~') ? expand(text) : text };
  }

  // `~user` and `~user/x` are a shell's spelling of somebody's home, and `~` and
  // `~/x` were taken above; one that starts with `~` and is neither is refused
  // rather than read as a package or a relative path called `~user`
  if (text.startsWith('~')) {
    throw refuse(
      context,
      'Cannot install',
      escapeControls(redactUrl(text)),
      "`~user` is a shell's way to another user's home directory, which is not looked up here. Write ~/name for your own home directory, ./~name for a directory called that, or npm:~name --name word for a package called that.",
      "`~user` is a shell's way to another user's home directory, which is not looked up here. Write ~/name for your own home directory, ./~name for a directory called that, or npm:~name for a package called that"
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
      throw refuse(
        context,
        'Refusing',
        escapeControls(redactUrl(text)),
        "a URL with credentials in it (user:password@ or token@) is not installed from, because the address is kept in the extension's record and printed. Download the file and install that, or use a signed address that carries its token in the query string, which is used and never shown.",
        'a URL with credentials in it (user:password@ or token@) is refused, and a mount reads what is on disk and not a URL'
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
    throw refuse(
      context,
      'Refusing',
      escapeControls(redactUrl(text)),
      'only https URLs are installed from, because what is verified is read over the same connection as what it verifies.',
      'only https URLs are read, and a mount reads what is on disk and not a URL'
    );
  }

  const git = parseGit(text, context);

  if (git) {
    return git;
  }

  if (SCHEME.test(text) && !NPM_PREFIX.test(text)) {
    throw refuse(
      context,
      'Cannot install from',
      escapeControls(redactUrl(text)),
      'that is not a kind of source this reads. Install from an npm package name, an https URL to a tarball, a git repository (github:user/repo, git+https://, git+ssh://), a .tgz file or a directory.',
      'that is not a kind of source this reads'
    );
  }

  // after the schemes, so `https://host/ext.tgz` is the URL it looks like; a
  // name that ends in `.tgz` and has none is a file -- unless it is a scoped
  // package name, which npm reads as a registry package whatever it ends in
  if (/\.tgz$/i.test(text) && !SCHEME.test(text) && !SCOPED.test(text)) {
    return { kind: 'path', path: text };
  }

  // `user/repo`, which is GitHub as npm reads it. After `.tgz`, so a relative
  // `a/b.tgz` is the file it names; before the npm name, which holds a `/` only
  // when it is scoped, and then starts with the `@` an owner cannot
  const shorthand = BARE_GITHUB.exec(text);

  if (shorthand) {
    return github(shorthand[1]!, shorthand[2]!, readRef(shorthand[3], text, context), true);
  }

  // `npm:foo@1` names the registry's `foo`, which is what a bare `foo@1` does
  const bare = text.replace(NPM_PREFIX, '');

  const at = bare.indexOf('@', 1);
  const match = NPM.exec(bare);

  if (!match) {
    throw new CLIError(
      context === 'declaration'
        ? 'it is not an npm package name'
        : `"${escapeControls(redactUrl(text))}" is not an npm package name. A relative directory is written ./name, an https URL begins with https://, and a GitHub repository is user/repo.`
    );
  }

  // an unscoped name ending in `.tgz` is the file it was above, as npm reads it:
  // `npm:foo.tgz` is "aliases only work for registry deps" and `foo.tgz@1` is no
  // tag, so neither is read as a package that happens to be called that
  if (!match[1]!.startsWith('@') && /\.tgz$/i.test(match[1]!)) {
    const file = escapeControls(redactUrl(match[1]!));
    const reason = `${file} is a file, and a file takes no npm: prefix and no version. Write ./${file} for one in this directory.`;

    throw refuse(
      context,
      'Cannot install',
      escapeControls(redactUrl(text)),
      reason,
      reason.slice(0, -1)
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
    const notVersion = `"${escapeControls(redactUrl(spec))}" is not a version, a tag or a range. An alias, \`name@npm:other\`, and a source written after a name, \`name@github:user/repo\`, are not supported`;

    throw refuse(
      context,
      'Cannot install',
      escapeControls(redactUrl(text)),
      `${notVersion}: write the source alone, \`github:user/repo\`, and use --name to mount it as something else.`,
      notVersion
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

/**
 * Reads a git source, or says it is not one.
 *
 * Four spellings: `github:owner/repo`, which goes through GitHub's tarball
 * endpoint and needs no `git`; a URL (`git+https://`, `git+ssh://`,
 * `git+file://`) and the scp form (`git@host:owner/repo.git`), which `git` fetches. Each
 * takes a `#ref` after it. Everything that is wrong with one is refused here,
 * before `git` is run or the network asked, because each of these ends up on a
 * command line or in a URL.
 *
 * @param text - What was typed, which is not a path, a `file:` URL or an https URL.
 * @param context - What it is being read for, which is the words of a refusal.
 * @returns The source; `undefined` when it is none of the four.
 * @throws A `CLIError` for a git source that is refused.
 */
function parseGit(text: string, context: SourceContext): ParsedSource | undefined {
  const prefixed = PREFIXED_GITHUB.exec(text);

  if (prefixed) {
    return github(prefixed[1]!, prefixed[2]!, readRef(prefixed[3], text, context), false);
  }

  if (/^github:/i.test(text)) {
    throw refuse(
      context,
      'Cannot install',
      escapeControls(redactUrl(text)),
      'a GitHub repository is written github:owner/repo, with an optional #ref.',
      'a GitHub repository is written github:owner/repo, with an optional #ref'
    );
  }

  const url = GIT_URL.exec(text);
  const found = url ? null : SCP.exec(text);
  // `name@spec` with a colon in it is an alias, which is refused where npm names are read
  const scp =
    found &&
    (found[1] === 'git' ||
      (/[A-Za-z]/.test(found[2]!) && found[2]!.includes('.')) ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(found[2]!))
      ? found
      : null;

  if (!url && !scp) {
    return undefined;
  }

  // a ref follows a `#`, and what is before it is the address
  const hash = text.indexOf('#');
  const address = hash === -1 ? text : text.slice(0, hash);

  // a git address has no space or control character in it, and where one sits a
  // parser may read a different host than the text shows, so nothing is echoed
  if (/[\p{Cc}\s]/u.test(address)) {
    throw new CLIError(
      'Refusing a git address with a space or a control character in it: write it percent-encoded, with %20 for a space.'
    );
  }

  // the WHATWG parser ends an authority at a `\`, which is where credentials
  // are looked for, and git and curl do not: `https://x\:token@host/` is a login
  // to them and no credentials to that check. A git address has no backslash
  if (address.includes('\\')) {
    throw new CLIError(
      'Refusing a git address with a backslash in it: a git address is written with /, and a \\ may hide a credential.'
    );
  }

  // after both refusals, because a bad ref is refused by naming the address, and
  // an address that has not been checked is one that may hold a credential
  const ref = readRef(hash === -1 ? undefined : text.slice(hash + 1), text, context);

  if (scp) {
    // `git@host:path` has an ssh user and no password to have: nothing in it can be a credential
    return {
      kind: 'git',
      ...(ref === undefined ? {} : { ref }),
      // a `?` in the path is sent to the server as typed and is not shown
      shown: redactGitUrl(address),
      url: address,
    };
  }

  const scheme = (url![2] ?? 'git').toLowerCase();
  const rest = address.slice(url![0].length);
  const shown = (): string => redactGitUrl(address);

  switch (scheme) {
    case 'https':
      // the address is kept and printed, so a token in it is not (SIG-1004's rule)
      if (hasCredentials(`${scheme}://${rest}`)) {
        throw refuse(
          context,
          'Refusing',
          escapeControls(shown()),
          "a git address with credentials in it (user:password@ or token@) is not installed from, because the address is kept in the extension's record and printed. Git reads credentials from its own helpers, which a clone through git+https:// uses.",
          'a git address with credentials in it (user:password@ or token@) is refused'
        );
      }

      break;

    case 'ssh': {
      // an ssh user is a name and not a secret, which is what `git@` is; a
      // password in the address is one. And nothing that ssh could read as an option
      const authority = rest.split(/[/\\?]/)[0]!;
      const at = authority.lastIndexOf('@');
      const user = at === -1 ? '' : authority.slice(0, at);
      const host = authority.slice(at + 1);

      if (user.includes(':')) {
        throw refuse(
          context,
          'Refusing',
          escapeControls(shown()),
          "a git address with a password in it is not installed from, because the address is kept in the extension's record and printed. Use the ssh key or agent the host already knows.",
          'a git address with a password in it is refused'
        );
      }

      if (!host || /^\[?-/.test(host) || user.startsWith('-') || authority.includes('%')) {
        throw refuse(
          context,
          'Cannot install',
          escapeControls(shown()),
          'that is not a host and a user ssh can be given.',
          'that is not a host and a user ssh can be given'
        );
      }

      // `git+ssh://git@github.com:owner/repo.git` is npm's documented spelling, and
      // ssh reads `github.com:owner` as the host: a port is digits
      if (/^[^[\]]*:(?!\d+$)/.test(host)) {
        const reason =
          'after the host, `:` is a port and takes digits. Write git@host:owner/repo.git, or git+ssh://git@host/owner/repo.git';

        throw refuse(
          context,
          'Cannot install',
          escapeControls(shown()),
          `${reason}.`,
          'after the host, `:` is a port and takes digits'
        );
      }

      break;
    }

    case 'file':
      // `file:///path`, and no host: a machine's own repository
      if (!rest.startsWith('/')) {
        throw refuse(
          context,
          'Cannot install',
          escapeControls(shown()),
          'a git+file:// address is absolute, git+file:///path.',
          'a git+file:// address is absolute, git+file:///path'
        );
      }

      break;

    // neither encrypts nor says who answered, so whoever is on the network chooses
    // what is installed (SIG-1409). A pinned commit is refused too: one rule
    case 'git':
    case 'http':
      throw refuse(
        context,
        'Refusing',
        escapeControls(shown()),
        'only https and ssh are installed from a server, because a repository read over plain http or git:// can be rewritten on the way. Use git+https://, or git+ssh://.',
        'only https and ssh are read from a server, because a repository read over plain http or git:// can be rewritten on the way'
      );

    default:
      throw refuse(
        context,
        'Cannot install',
        escapeControls(shown()),
        'a git address is git+https://, git+ssh://, git+file:// or user@host:path.',
        'a git address is git+https://, git+ssh://, git+file:// or user@host:path'
      );
  }

  return {
    kind: 'git',
    ...(ref === undefined ? {} : { ref }),
    shown: shown(),
    // what git is given has no `git+`: that is npm's way of saying the rest is a git address
    // and the scheme in lower case, which is the only case git's transport allow-list knows
    url: address.replace(/^git\+/i, '').replace(/^[A-Za-z][A-Za-z0-9+.-]*/, (s) => s.toLowerCase()),
  };
}

/** A GitHub source, once its two names are known to be names. */
function github(owner: string, repo: string, ref: string | undefined, bare: boolean): ParsedSource {
  // `.` and `..` are in the characters a repository may have and are not names,
  // and in a URL path they are the one before it
  if (repo === '.' || repo === '..') {
    throw new CLIError(`"${repo}" is not the name of a GitHub repository.`);
  }

  return {
    bare,
    kind: 'github',
    owner,
    ...(ref === undefined ? {} : { ref }),
    repo,
    shown: `github:${owner}/${repo}`,
  };
}

/**
 * The ref after a `#`: a branch, a tag or a commit, which is whatever `REF`
 * says. Empty is refused rather than read as none, because it is what a
 * mistyped one looks like. A `semver:` range, which npm reads here, is not
 * resolved: that is a registry's work and a git source has none.
 */
function readRef(
  ref: string | undefined,
  text: string,
  context: SourceContext
): string | undefined {
  // named in the message without the ref, and without a token the address may hold
  const hash = text.indexOf('#');
  const named = redactGitUrl(hash === -1 ? text : text.slice(0, hash));

  if (ref === undefined) {
    return undefined;
  }

  if (!REF.test(ref) || ref.includes('..') || /\.lock(?:\/|$)|\.\/|\.$/.test(ref)) {
    const reason = `"${escapeControls(ref)}" is not a ref this can fetch. A ref is a branch, a tag or a commit hash, written after a #${ref.startsWith('semver:') ? ', and a semver range is not resolved for a git source' : ''}`;

    throw refuse(context, 'Cannot install', escapeControls(named), `${reason}.`, reason);
  }

  return ref;
}
