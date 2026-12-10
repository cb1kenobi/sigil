/**
 * Which npm registry a package is asked of.
 */

import { defaultRegistryURL } from '../../updates/registry.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';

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
function fromEnv(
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
 * `npm_config_@scope:registry`; the `npm_config_registry` variable (or
 * `NPM_CONFIG_REGISTRY`); and `https://registry.npmjs.org`. `.npmrc` files are
 * not read, and neither is anything that authenticates (SIG-1005). Only the
 * environment is: `npm run` exports the general `registry` setting to what it
 * runs (measured, npm 11), but not a scoped one, and `pnpm run` exports neither.
 *
 * @param name - The package name, scope included.
 * @param registry - An explicit registry, which applies to every package.
 * @param env - The environment to read.
 * @returns The registry's URL, absolute, https, with no trailing slash.
 * @throws A `CLIError` for a registry that is not an https URL, which says where
 *   it came from and never what it was.
 */
export function registryFor(
  name: string,
  registry?: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (registry !== undefined) {
    return check(registry, 'the registry option (--registry)');
  }

  if (name.startsWith('@')) {
    const scoped = fromEnv(env, `${name.slice(0, name.indexOf('/'))}:registry`);

    if (scoped) {
      return check(scoped.value, scoped.name);
    }
  }

  const general = fromEnv(env, 'registry');

  return general ? check(general.value, general.name) : DEFAULT_REGISTRY;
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

  let url: URL;

  try {
    url = new URL(text);
  } catch {
    return refuse('is not a URL');
  }

  if (/[\p{Cc}\s]/u.test(text)) {
    return refuse('is not a URL: it has a space or a control character in it');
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

  return url.href.slice(0, end);
}
