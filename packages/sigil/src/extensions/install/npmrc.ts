/**
 * `.npmrc` files, and the credential one of them may hold for a request (SIG-1019).
 *
 * Read here and not by a package manager, because an install of the extension's
 * own package has to work with none installed. Only what a registry fetch uses
 * is read -- `registry`, `@scope:registry` and `//host/path/:_authToken` -- and
 * everything else in a file is skipped without being looked at.
 *
 * Nothing in this file ever puts a file's **content** in an error: a parse that
 * cannot make sense of a line skips it, and a read that fails says which file
 * and which errno. A token is a credential, and where one may end up is
 * `AGENTS.md`'s question to answer: the header of one request, and nowhere else.
 */

import { expand } from '../../paths.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { fromEnv } from './registry.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** One setting out of a file, and the file it came from. */
export interface NpmrcSetting {
  /** Where it was read, as it may be printed. */
  readonly source: string;
  /** The value, after `${VAR}` expansion. */
  readonly value: string;
}

/** What the `.npmrc` files said, merged in npm's order. */
export interface Npmrc {
  /** Every setting by name, the highest precedence file's where several name one. */
  readonly settings: ReadonlyMap<string, NpmrcSetting>;
}

/** What {@link readNpmrc} is told, each a seam for a test and a default for a program. */
export interface NpmrcOptions {
  /** Where the project's `.npmrc` is looked for from. Defaults to the working directory. */
  readonly cwd?: string;
  /** The environment: `NPM_CONFIG_USERCONFIG`, `NPM_CONFIG_GLOBALCONFIG` and `${VAR}`. */
  readonly env?: NodeJS.ProcessEnv;
  /** The home directory `~/.npmrc` is under. Defaults to the platform's. */
  readonly home?: string;
}

/** The most of a file that is read. A real `.npmrc` is a few lines. */
const NPMRC_MAX = 1024 * 1024;

/** What a credential is sent as, with the key that supplied it. */
export interface Credential {
  /** The `//host/path/` key the token is under, which is what is safe to print. */
  readonly key: string;
  /** The token. Goes in one request header and nowhere else. */
  readonly token: string;
}

/**
 * Reads the `.npmrc` files an install is subject to, in npm's order.
 *
 * Highest first: the **project's** (the nearest directory at or above `cwd` that
 * has a `package.json`, and `cwd` itself when none does -- which is not npm's local
 * prefix, that also stopping at a `node_modules` and using a workspace root), the
 * **user's** (`NPM_CONFIG_USERCONFIG`, else `~/.npmrc`), and the **global** file
 * **only** when `NPM_CONFIG_GLOBALCONFIG` names one -- where npm's own default
 * lives depends on how npm was installed, which is not something to guess at.
 * A file that is not there is skipped. The environment outranks all of them,
 * and that is for the caller to apply: this is the files.
 *
 * @param options - The seams.
 * @returns The merged settings.
 * @throws A `CLIError` for a file that is there and cannot be read, naming it and
 *   the errno and nothing it held.
 */
export function readNpmrc(options: NpmrcOptions = {}): Npmrc {
  const env = options.env ?? process.env;
  const cwd = resolve(options.cwd ?? process.cwd());
  const user =
    fileAt(fromEnv(env, 'userconfig')?.value, cwd) ?? join(options.home ?? homedir(), '.npmrc');
  const global = fileAt(fromEnv(env, 'globalconfig')?.value, cwd);
  const project = join(projectDir(cwd), '.npmrc');
  // lowest first, so that a later file overwrites an earlier one. A project that is
  // somebody's home directory reads one file twice, which is the same answer twice
  const files = [global, user, project];
  const settings = new Map<string, NpmrcSetting>();

  for (const file of files) {
    const text = file === undefined ? undefined : read(file);

    if (file === undefined || text === undefined) {
      continue;
    }

    for (const [key, value] of parseNpmrc(text, env)) {
      settings.set(key, { source: file, value });
    }
  }

  return { settings };
}

/** An `NPM_CONFIG_*` file setting as a path: `~` expanded, and relative to the working directory. */
function fileAt(value: string | undefined, cwd: string): string | undefined {
  if (!value) {
    return undefined;
  }

  return resolve(cwd, expand(value));
}

/** The nearest directory at or above `from` with a `package.json`, else `from`. */
function projectDir(from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) {
      return dir;
    }

    if (dirname(dir) === dir) {
      return from;
    }
  }
}

/** A file's text, `undefined` for one that is not there, a refusal for one that cannot be read. */
function read(file: string): string | undefined {
  try {
    if (statSync(file).size > NPMRC_MAX) {
      throw new CLIError(
        `${escapeControls(file)} is larger than ${NPMRC_MAX / (1024 * 1024)} MiB, which is more than a .npmrc is.`
      );
    }

    return readFileSync(file, 'utf-8');
  } catch (error) {
    const code = (error as { code?: unknown }).code;

    if (error instanceof CLIError) {
      throw error;
    }

    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }

    throw new CLIError(
      `Cannot read ${escapeControls(file)} (${typeof code === 'string' ? code : 'unreadable'}), which holds the npm settings an install reads.`
    );
  }
}

/** npm's own pattern: `${NAME}`, with a backslash escaping it. */
const ENV_EXPRESSION = /(?<!\\)(\\*)\$\{([^${}?]+)(\?)?\}/g;

/**
 * Replaces `${NAME}` with the variable, the way npm's `env-replace` does.
 *
 * A variable that is not set leaves the expression in place, as npm does; a
 * token that is still an expression is then **not sent** (see
 * {@link credentialFor}), where npm would send the text.
 */
function expandEnv(text: string, env: NodeJS.ProcessEnv): string {
  return text.replace(ENV_EXPRESSION, (whole, escapes: string, name: string, optional?: string) => {
    // `${NAME?}` is npm's spelling of "empty when it is not set"
    const value = env[name] ?? (optional ? '' : `\${${name}${optional ?? ''}}`);

    // an odd run of backslashes escapes the expression, and the escaping ones are consumed
    return escapes.length % 2 === 1
      ? whole.slice((escapes.length + 1) / 2)
      : escapes.slice(escapes.length / 2) + value;
  });
}

/** What `ini` does to one side of a line: trim, unquote, and end an unquoted value at a comment. */
function unsafe(text: string): string {
  const value = text.trim();
  const quote = value[0];

  if ((quote === '"' || quote === "'") && value.length > 1 && value.endsWith(quote)) {
    if (quote === '"') {
      try {
        const parsed: unknown = JSON.parse(value);

        return typeof parsed === 'string' ? parsed : value.slice(1, -1);
      } catch {
        return value.slice(1, -1);
      }
    }

    return value.slice(1, -1);
  }

  let result = '';
  let escaped = false;

  for (const char of value) {
    if (escaped) {
      result += '\\;#'.includes(char) ? char : `\\${char}`;
      escaped = false;
    } else if (char === ';' || char === '#') {
      break;
    } else if (char === '\\') {
      escaped = true;
    } else {
      result += char;
    }
  }

  return (escaped ? `${result}\\` : result).trim();
}

/**
 * The settings in a `.npmrc`'s text: `ini`'s dialect as npm reads it, for the lines
 * this reads -- `key=value`, `;` and `#` comments, quoted values, and a `[section]`
 * whose lines are skipped, because npm has no setting in one.
 *
 * Environment expansion is applied to the key **and** the value, as npm does, which is
 * what makes `//registry.npmjs.org/:_authToken=${NPM_TOKEN}` work. An empty value is
 * an unset one for whatever reads it, as it is for an environment variable, and
 * still replaces what a lower file said. Only a setting with a name an
 * install reads is kept.
 */
function parseNpmrc(text: string, env: NodeJS.ProcessEnv): Map<string, string> {
  const found = new Map<string, string>();
  let section = false;

  for (const line of text.replace(/^\uFEFF/, '').split(/[\r\n]+/)) {
    if (!line.trim() || /^\s*[;#]/.test(line)) {
      continue;
    }

    if (/^\s*\[[^\]]*\]\s*$/.test(line)) {
      section = true;
      continue;
    }

    const equals = line.indexOf('=');

    if (section || equals === -1) {
      continue;
    }

    const key = expandEnv(unsafe(line.slice(0, equals)), env);
    const value = expandEnv(unsafe(line.slice(equals + 1)), env);

    if (key === 'registry' || /^@[^/:]+:registry$/.test(key) || isCredentialKey(key)) {
      // an empty value is kept: a file that blanks a setting blanks what a lower one
      // said, as in npm. What reads it takes an empty value as unset
      found.set(key, value);
    }
  }

  return found;
}

/** The only credential read: a registry key and `:_authToken`. */
function isCredentialKey(key: string): boolean {
  return key.startsWith('//') && key.endsWith(':_authToken');
}

/**
 * The `//host/path/` keys a request to `url` is under, most specific first.
 *
 * npm's nerf-dart match: the URL's host and path with the scheme taken off, and
 * then each trailing segment taken off in turn -- `//host/a/b.tgz`, `//host/a/`,
 * `//host/a`, `//host/`, `//host` -- so a token written for a registry's path
 * covers what is under it and never a sibling, and one written for a host
 * covers every path on that host and never another host.
 */
function keysFor(url: URL): string[] {
  const keys: string[] = [];
  let key = `//${url.host}${url.pathname}`;

  while (key.length > '//'.length) {
    keys.push(key);
    key = key.replace(/([^/]+|\/)$/, '');
  }

  return keys;
}

/** A value that is still an expression: the variable it names was not set. */
const ENV_PLACEHOLDER = /\$\{[^${}]+\}/;

/** What a header value may be: visible ASCII, which is what a bearer token is. */
const TOKEN = /^[\x21-\x7e]+$/;

/**
 * The credential for a request, or `undefined` for one with none.
 *
 * Asked of **the URL that is about to be fetched** and nothing else, so a token
 * configured for one host cannot go to another: not the packument's address when
 * the tarball is somewhere else, not the registry's when a mirror serves the
 * tarball, and not the address a redirect named, which is asked again.
 *
 * @param npmrc - What the files said.
 * @param url - The address of the request.
 * @returns The token and its key, or `undefined`: no key matches, or the value
 *   is an expression `${VAR}` that nothing set.
 * @throws A `CLIError` when the token is not something a header can carry, naming
 *   its key and not its value.
 */
export function credentialFor(npmrc: Npmrc | undefined, url: string): Credential | undefined {
  if (!npmrc) {
    return undefined;
  }

  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== 'https:') {
    return undefined;
  }

  for (const key of keysFor(parsed)) {
    const setting = npmrc.settings.get(`${key}:_authToken`);

    if (setting === undefined) {
      continue;
    }

    if (setting.value === '') {
      // npm reads an empty token as none and goes on to a broader key, so
      // `//host/npm/:_authToken=${NPM_TOKEN?}` with the variable unset leaves the
      // host's own token to be sent
      continue;
    }

    if (ENV_PLACEHOLDER.test(setting.value)) {
      // the variable it names is not set. npm would send the text; a credential
      // that is a placeholder is not one, and sending it tells the registry nothing
      return undefined;
    }

    if (!TOKEN.test(setting.value)) {
      throw new CLIError(
        `The _authToken for ${escapeControls(key)} in ${escapeControls(setting.source)} is not a token: it has a space or a control character in it.`
      );
    }

    return { key, token: setting.value };
  }

  return undefined;
}

/**
 * The key a token for `registry` goes under, for a message that says what to write.
 *
 * @param registry - A registry URL as `registryFor()` settled it.
 * @returns `//host/path/:_authToken`.
 */
export function tokenKey(registry: string): string {
  const url = new URL(registry);

  return `//${url.host}${url.pathname.replace(/\/*$/, '/')}:_authToken`;
}

/**
 * What {@link timedFetch}'s `bearer` is given, or `undefined` when no file holds a
 * token at all -- so an install with none asks exactly as it did before there was
 * a `.npmrc` to read, `fetch` following its own redirects, rather than having its
 * redirects followed one at a time for a credential there is none of.
 *
 * @param npmrc - What the files said.
 * @returns A function from the address of a request to the token for it.
 */
export function bearerFor(
  npmrc: Npmrc | undefined
): ((url: string) => string | undefined) | undefined {
  if (!npmrc || ![...npmrc.settings.keys()].some(isCredentialKey)) {
    return undefined;
  }

  return (url) => credentialFor(npmrc, url)?.token;
}

/**
 * The token setting a request is under, when it exists and sends nothing: its value
 * is still `${VAR}` because the variable is not set, or it is empty.
 *
 * @param npmrc - What the files said.
 * @param url - The address of the request.
 * @returns Where it is, or `undefined`.
 */
export function unsetCredentialFor(
  npmrc: Npmrc | undefined,
  url: string
): { readonly key: string; readonly source: string; readonly variable?: string } | undefined {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }

  let empty: { readonly key: string; readonly source: string } | undefined;

  for (const key of keysFor(parsed)) {
    const setting = npmrc?.settings.get(`${key}:_authToken`);

    if (setting === undefined) {
      continue;
    }

    // an empty one is passed over, as {@link credentialFor} passes it over, and is
    // the answer only when nothing broader is set
    if (setting.value === '') {
      empty ??= { key, source: setting.source };
      continue;
    }

    const variable = /\$\{([^${}]+)\}/.exec(setting.value)?.[1];

    return variable === undefined ? undefined : { key, source: setting.source, variable };
  }

  return empty;
}

/**
 * The key to name for a request that wanted a token and was sent none: the registry's when
 * the request is under the registry's path, since that is the key a registry's token is
 * usually written under, and otherwise its host's, which is the one key certain to cover it.
 * A tarball at `https://acme.example/blobs/` is not covered by `//acme.example/npm/`.
 *
 * @param registry - The registry, as `registryFor()` settled it.
 * @param url - The address that was refused.
 * @returns `//host/path/:_authToken`.
 */
export function tokenKeyFor(registry: string, url: string): string {
  const key = tokenKey(registry);

  return keysFor(new URL(url)).includes(key.slice(0, -':_authToken'.length))
    ? key
    : tokenKey(new URL('/', url).href);
}
