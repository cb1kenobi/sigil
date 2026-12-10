/**
 * Asking the npm registry what to install.
 */

import { packumentURL } from '../../updates/registry.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { parseIntegrity, readBody, redactUrl, timedFetch, type Integrity } from './download.js';
import { bearerFor, credentialFor, tokenKey, unsetCredentialFor, type Npmrc } from './npmrc.js';
import { isExactVersion, isRange, maxSatisfying } from './range.js';
import { DEFAULT_REGISTRY, mirrorTarball } from './registry.js';

/** How long the registry has to answer with a package's versions. */
const PACKUMENT_TIMEOUT = 30_000;

/** The most of a packument that is read. The abbreviated form of a long-lived package is a few megabytes. */
const PACKUMENT_MAX = 64 * 1024 * 1024;

/** What an install needs to know about one version. */
export interface Resolved {
  /** What the registry says the tarball hashes to. */
  readonly integrity: Integrity;
  /** The version chosen. */
  readonly version: string;
  /** Where its tarball is. */
  readonly tarball: string;
}

interface Packument {
  readonly 'dist-tags'?: Record<string, unknown>;
  readonly versions?: Record<string, { dist?: { integrity?: unknown; tarball?: unknown } }>;
}

/**
 * Resolves `name@spec` against the registry.
 *
 * `spec` is, in the order it is tried, empty (the `latest` tag), a complete
 * version the package has, a dist-tag, or a range, and the **newest** version a
 * range allows wins. A version that does not publish a `dist.integrity` is
 * refused: older packages carry only a `sha1`, and an install that is always
 * verified cannot verify against that.
 *
 * @param name - The package name, scope included.
 * @param spec - What followed the `@`, or `''`.
 * @param registry - The registry to ask, as `registryFor()` settled it.
 * @param npmrc - What the `.npmrc` files said, which is where a token for the
 *   registry comes from (SIG-1019). The packument is asked with the token for its
 *   own address, and nothing here ever shows one.
 * @returns The version to fetch and what to check it against.
 * @throws A `CLIError` for a package that does not exist, a spec that matches
 *   nothing, or a registry that answers with nothing usable.
 */
export async function resolvePackage(
  name: string,
  spec: string,
  registry: string = DEFAULT_REGISTRY,
  npmrc?: Npmrc
): Promise<Resolved> {
  const url = packumentURL(name, registry);
  const shown = escapeControls(name);
  // the default's words are the ones a person has seen; any other registry is
  // named, since "the npm registry" would say something false about it. The
  // address is one `registryFor()` has already refused credentials in
  const bearer = bearerFor(npmrc);
  const the =
    registry === DEFAULT_REGISTRY ? 'The npm registry' : `The registry ${escapeControls(registry)}`;

  let response: Response;

  try {
    response = await timedFetch(url, {
      headers: { accept: 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8' },
      redirect: 'follow',
      timeout: PACKUMENT_TIMEOUT,
      ...(bearer ? { bearer } : {}),
    });
  } catch (error) {
    throw unreachable(url, error);
  }

  if (response.status === 404) {
    throw new CLIError(`${the} has no package called ${shown}.`);
  }

  if (response.status === 401 || response.status === 403) {
    throw new CLIError(
      `${the} answered ${response.status} for ${shown}. ${wantsToken(registry, url, npmrc)}`
    );
  }

  if (!response.ok) {
    throw new CLIError(`${the} answered ${response.status} for ${shown}.`);
  }

  let packument: Packument;

  try {
    packument = JSON.parse((await readBody(response, PACKUMENT_MAX, url)).toString('utf-8'));
  } catch (error) {
    throw error instanceof CLIError
      ? error
      : new CLIError(`${the}'s answer for ${shown} is not JSON.`, { cause: error });
  }

  const versions = packument.versions ?? {};
  const tags = packument['dist-tags'] ?? {};
  const chosen = choose(packument, spec);

  if (chosen === undefined) {
    const known = Object.keys(tags).sort().map(escapeControls);

    throw new CLIError(
      `No version of ${shown} matches ${spec ? `"${escapeControls(redactUrl(spec))}"` : 'its latest tag'}. ` +
        `It has ${Object.keys(versions).length} version${Object.keys(versions).length === 1 ? '' : 's'}` +
        `${known.length ? ` and the tags ${known.join(', ')}` : ''}.`
    );
  }

  const dist = versions[chosen]?.dist;
  const integrity =
    typeof dist?.integrity === 'string' ? parseIntegrity(dist.integrity) : undefined;
  const tarball = dist?.tarball;

  if (!integrity) {
    throw new CLIError(
      `${shown}@${escapeControls(chosen)} publishes no sha512, sha384 or sha256 integrity, so there is nothing to verify the download against, and an npm install is never unverified.`
    );
  }

  if (typeof tarball !== 'string' || !/^https:\/\//i.test(tarball)) {
    throw new CLIError(
      `${shown}@${escapeControls(chosen)} has no https tarball: the registry says ${escapeControls(JSON.stringify(typeof tarball === 'string' ? redactUrl(tarball) : tarball))}.`
    );
  }

  return { integrity, tarball: mirrorTarball(tarball, registry), version: chosen };
}

/**
 * What to say about a registry that answered `401` or `403`: which `.npmrc` key
 * would supply a token when none was sent, or that the one that was sent was not
 * enough. The key is named and the token never is.
 *
 * @param registry - The registry, as `registryFor()` settled it.
 * @param url - What was asked, which decides which token was sent.
 * @param npmrc - What the files said.
 * @returns A sentence.
 */
export function wantsToken(registry: string, url: string, npmrc: Npmrc | undefined): string {
  let sent: ReturnType<typeof credentialFor>;

  try {
    sent = credentialFor(npmrc, url);
  } catch {
    sent = undefined;
  }

  if (sent) {
    return `It was sent the token under ${escapeControls(sent.key)}:_authToken and did not accept it, so the token may be wrong, expired or not allowed to read this package.`;
  }

  const unset = unsetCredentialFor(npmrc, url);

  if (unset) {
    return `${escapeControls(unset.key)}:_authToken in ${escapeControls(unset.source)} is set, but ${unset.variable === undefined ? 'it is empty' : `it names the environment variable ${escapeControls(unset.variable)}, which is not set`}, so no token was sent.`;
  }

  // the key for the host that refused, which is the registry's unless a tarball is elsewhere
  const key =
    new URL(url).host === new URL(registry).host
      ? tokenKey(registry)
      : tokenKey(new URL('/', url).href);

  return `It wants a token, and none is configured for it. Set ${escapeControls(key)}=<token> in this project's .npmrc, in ~/.npmrc, or in the file NPM_CONFIG_USERCONFIG names (the value may be written \${NPM_TOKEN} to read an environment variable). Or download the package and install the file instead.`;
}

/** The version a spec names, or `undefined`. */
function choose(packument: Packument, spec: string): string | undefined {
  const versions = packument.versions ?? {};
  const tags = packument['dist-tags'] ?? {};
  const tagged = (tag: string): string | undefined => {
    const version = tags[tag];

    return typeof version === 'string' && version in versions ? version : undefined;
  };

  if (spec === '') {
    return tagged('latest');
  }

  if (isExactVersion(spec) && spec in versions) {
    return spec;
  }

  // a tag before a range: `next` is not a range, and is the more common thing
  // to type
  const byTag = tagged(spec);

  if (byTag !== undefined) {
    return byTag;
  }

  if (isRange(spec)) {
    return maxSatisfying(Object.keys(versions), spec);
  }

  return undefined;
}

/** What a request that never got an answer says, with the network's own reason. */
export function unreachable(url: string, error: unknown): CLIError {
  if (error instanceof CLIError) {
    return error;
  }

  const cause = (error as { cause?: { message?: unknown; code?: unknown } }).cause;
  // an engine's message often quotes the address it was given
  const reason = escapeControls(
    String(cause?.message || cause?.code || (error as Error).message || error)
      .split(url)
      .join(redactUrl(url))
  );

  return new CLIError(
    `Could not reach ${escapeControls(redactUrl(url))} (${reason}). Installing from a registry or a URL needs the network.`,
    { cause: error }
  );
}
