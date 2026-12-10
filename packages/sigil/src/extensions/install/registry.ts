/**
 * Which npm registry a package is asked of.
 */

import { defaultRegistryURL } from '../../updates/registry.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import type { ExtensionRecord } from '../record.js';
import type { Npmrc } from './npmrc.js';

/** The registry an install asks when nothing says otherwise. */
export const DEFAULT_REGISTRY: string = defaultRegistryURL;

/** The prefix npm gives every setting it passes through the environment, in either case. */
const PREFIX = /^npm_config_/i;

/**
 * A variable's setting name, the way npm spells it after reading it out of the
 * environment: lower case, with an underscore past the first character a dash.
 * Only the **variable** goes through it, as in npm: the package's scope is looked
 * up as written, so `npm_config_@my_scope:registry` is the setting
 * `@my-scope:registry` and applies to `@my-scope/x` and not to `@my_scope/x`.
 */
function settingName(text: string): string {
  return text.replace(/(?!^)_/g, '-').toLowerCase();
}

/** What `name` is read as in the environment, or `undefined` when it holds nothing. */
export function fromEnv(
  env: NodeJS.ProcessEnv,
  setting: string
): { name: string; value: string } | undefined {
  const wanted = setting.toLowerCase();
  let found: { name: string; value: string } | undefined;

  for (const [key, value] of Object.entries(env)) {
    // an empty variable is how one is left blank, so it is read as unset, which
    // is what npm does and what a parser's `PORT=` does
    if (!value || !PREFIX.test(key) || settingName(key.replace(PREFIX, '')) !== wanted) {
      continue;
    }

    // `npm_config_registry` and `NPM_CONFIG_REGISTRY` are one setting and both
    // can be set: the lower case one is the one npm itself writes
    if (found === undefined || key.startsWith('npm_config_')) {
      found = { name: key, value };
    }
  }

  return found;
}

/**
 * The registry a package is installed from.
 *
 * In this order: the `registry` an install was given, which is the caller
 * saying exactly where; the registry of the package's **scope**, from
 * `npm_config_@scope:registry`; the `@scope:registry` of a `.npmrc`; the
 * `npm_config_registry` variable (or `NPM_CONFIG_REGISTRY`); the `registry` of a
 * `.npmrc`; and `https://registry.npmjs.org`. That is npm's own order: a scoped
 * setting from **any** layer outranks the general one, and within each the
 * environment outranks the files (SIG-1019; `readNpmrc()` for which). Nothing
 * that authenticates is read here. `npm run` exports the general `registry`
 * setting to what it runs (measured, npm 11), but not a scoped one, and
 * `pnpm run` exports neither.
 *
 * @param name - The package name, scope included.
 * @param registry - An explicit registry, which applies to every package.
 * @param env - The environment to read.
 * @param npmrc - What the `.npmrc` files said, which is what `readNpmrc()` returns.
 * @returns The registry's URL, absolute, https, with no trailing slash.
 * @throws A `CLIError` for a registry that is not an https URL, which says where
 *   it came from and never what it was.
 */
export function registryFor(
  name: string,
  registry?: string,
  env: NodeJS.ProcessEnv = process.env,
  npmrc?: Npmrc
): string {
  if (registry !== undefined) {
    return check(registry, 'the registry option (--registry)');
  }

  if (name.startsWith('@')) {
    const scope = name.slice(0, name.indexOf('/'));
    const scoped = fromEnv(env, `${scope}:registry`);

    if (scoped) {
      return check(scoped.value, scoped.name);
    }

    const filed = npmrc?.settings.get(`${scope}:registry`);

    if (filed?.value) {
      return check(filed.value, `the "${scope}:registry" setting in ${filed.source}`);
    }
  }

  const general = fromEnv(env, 'registry');

  if (general) {
    return check(general.value, general.name);
  }

  const filed = npmrc?.settings.get('registry');

  return filed?.value
    ? check(filed.value, `the "registry" setting in ${filed.source}`)
    : DEFAULT_REGISTRY;
}

/**
 * The registry a record was installed from, to be resolved against again (SIG-1021).
 *
 * What an upgrade or an outdated check asks the registry of, in place of the
 * configuration of the moment, which may name another one. Pass it as the
 * `registry` of `installExtension()`, or as `registryFor()`'s first
 * parameter: either way the token lookup keys on the address that is fetched, so
 * a recorded registry gets the credential `.npmrc` has for it **today** and the
 * record never held one. It is read through the same check as any registry, since
 * a record is a file somebody may have edited.
 *
 * @param record - A record the store holds.
 * @returns The registry, normalized as `registryFor()` returns it; `undefined` when the
 *   record has none -- anything but an npm install, and an npm install an older
 *   installer made -- which is the caller's to resolve against the current
 *   configuration, as `registryFor()` does.
 * @throws A `CLIError` when the record holds something that is not an acceptable
 *   registry, which does not say what it held.
 */
export function recordedRegistry(record: ExtensionRecord): string | undefined {
  const { source } = record;

  return source.type === 'npm' && source.registry !== undefined
    ? check(source.registry, "this extension's record")
    : undefined;
}

/** The host npm's own packuments name their tarballs on. */
const NPM_HOST = new URL(DEFAULT_REGISTRY).host;

/**
 * Where a tarball is fetched from, given the registry that was asked for it
 * (SIG-1020).
 *
 * npm's `replace-registry-host`, at its default of `npmjs`: a mirror may return
 * a packument whose `dist.tarball` still names `registry.npmjs.org`, and a mirror
 * that exists because npm is unreachable has to be asked for the bytes as well.
 * So when the registry is **not** npm's and the tarball is, the tarball's origin
 * becomes the registry's and its path is kept -- the registry's own path is not
 * prefixed and the query is dropped, which is what npm does
 * (`new URL(pathname, registry)`). Any other host is
 * fetched as given: a registry that serves its tarballs from a CDN said so.
 *
 * Built by concatenation and then checked, never by `new URL(path, origin)`:
 * that reads a path of `//host/x` as a protocol-relative URL, and
 * `https://registry.npmjs.org//evil.test/x.tgz` has exactly that pathname. The
 * integrity is the registry's either way, so this chooses a mirror and cannot
 * choose what the bytes must be.
 *
 * @param tarball - The `dist.tarball` a packument gave, an https URL.
 * @param registry - The registry it was read from, as `registryFor()` settled it.
 * @returns The URL to fetch.
 */
export function mirrorTarball(tarball: string, registry: string): string {
  let from: URL;
  let to: URL;

  try {
    from = new URL(tarball);
    to = new URL(registry);
  } catch {
    return tarball;
  }

  if (from.host !== NPM_HOST || to.host === NPM_HOST) {
    return tarball;
  }

  const rewritten = `${to.origin}${from.pathname}`;

  try {
    return new URL(rewritten).origin === to.origin ? rewritten : tarball;
  } catch {
    return tarball;
  }
}

/** What a registry's path may hold: RFC 3986's unreserved and sub-delims, `:`, `@` and `/`. */
const PATH_CHARS = /^[\w\-.~!$&'()*+,;=:@/]*$/;

/** Why a path is refused for what the URL parser would do to it. */
const PERCENT_ENCODED =
  'has a character in its path that would be percent-encoded, and is spelled differently by different versions of node, which a registry address does not need';

/** What follows the authority in a URL's text, up to a query or a fragment; empty when there is no `scheme://`. */
function pathOf(text: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\/[^/\\?#]*([^?#]*)/i.exec(text)?.[1] ?? '';
}

/**
 * A registry URL, or a refusal that names where it came from.
 *
 * It is https because a registry is what says what a tarball hashes to, so one
 * read in the clear verifies nothing -- the rule `parseSource()` gives an
 * `http://` URL. It carries no userinfo and no query, since the packument's
 * address is built by appending to it; and the **value is never in the
 * message**, because the thing wrong with it may be a credential somebody put in
 * the URL, and an error is printed, logged and pasted.
 */
function check(text: string, source: string): string {
  const refuse = (why: string): never => {
    throw new CLIError(`The npm registry in ${escapeControls(source)} ${why}.`);
  };

  // asked of the text, **before** `new URL()` reads it: the parser removes a tab,
  // a newline and, in a host, a zero-width character or a soft hyphen, and a value
  // that names a different host from the one it appears to is the one thing a
  // check on the result cannot see. The class is `escapeControls()`'s -- what it
  // would have to escape to print the value is what may not be in it -- rather
  // than a second pattern that could drift from it (SIG-1020)
  if (escapeControls(text) !== text) {
    return refuse('is not a URL: it has a control, format or invisible character in it');
  }

  let url: URL;

  try {
    url = new URL(text);
  } catch {
    return refuse('is not a URL');
  }

  if (/\s/u.test(text)) {
    return refuse('is not a URL: it has a space in it');
  }

  // `https://npm.acme%E2%80%8B.test` is `npm.acme.test` once the parser has decoded
  // the host and removed the character, which is the stripping the check above
  // exists for, spelled so that the text holds none of it
  if (text.includes('%')) {
    return refuse('has a percent sign in it, which a registry address does not need');
  }

  // a path of RFC 3986 `pchar`s and `/`, asked of the **text**: how the parser spells
  // anything else depends on the node that runs it -- 22 leaves `^` alone and 24 writes
  // `%5E` -- and a record is read by whichever node runs next, which may not be the one
  // that wrote it, so a registry recorded as `a^b` would pass here and fail the upgrade on
  // the other (SIG-1021). Refused for every version, whatever this one would have done
  if (!PATH_CHARS.test(pathOf(text))) {
    return refuse(PERCENT_ENCODED);
  }

  if (url.username || url.password) {
    return refuse(
      'has a user name or a password in it. Credentials do not belong in a URL, and are not read from one'
    );
  }

  if (url.protocol === 'http:') {
    return refuse(
      'is an http:// URL. Only https registries are installed from, because what a registry says a download hashes to is read over the same connection as the download'
    );
  }

  if (url.protocol !== 'https:' || !url.hostname) {
    return refuse('is not an https:// URL');
  }

  if (url.search || url.hash || text.includes('?') || text.includes('#')) {
    return refuse('has a query or a fragment, which a registry address does not');
  }

  let end = url.href.length;

  // not `replace(/\/+$/)`, which backtracks quadratically on a long run of slashes
  while (end > 0 && url.href[end - 1] === '/') {
    end--;
  }

  const result = url.href.slice(0, end);

  // the input held no `%` (above), so one here is the parser's own encoding of a
  // path character -- `ü`, `^`, `{` -- and the result would be refused by this very
  // function when it is read back from a record. A registry whose address cannot be
  // written without one is refused now, rather than recorded and then failing the
  // upgrade it was recorded for (SIG-1021)
  if (result.includes('%')) {
    return refuse(PERCENT_ENCODED);
  }

  return result;
}
