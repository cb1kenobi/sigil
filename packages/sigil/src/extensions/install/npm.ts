/**
 * Asking the npm registry what to install.
 */

import { packumentURL } from '../../updates/registry.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { parseIntegrity, readBody, redactUrl, timedFetch, type Integrity } from './download.js';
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
 * @returns The version to fetch and what to check it against.
 * @throws A `CLIError` for a package that does not exist, a spec that matches
 *   nothing, or a registry that answers with nothing usable.
 */
export async function resolvePackage(
  name: string,
  spec: string,
  registry: string = DEFAULT_REGISTRY
): Promise<Resolved> {
  const url = packumentURL(name, registry);
  const shown = escapeControls(name);
  // the default's words are the ones a person has seen; any other registry is
  // named, since "the npm registry" would say something false about it. The
  // address is one `registryFor()` has already refused credentials in
  const the =
    registry === DEFAULT_REGISTRY ? 'The npm registry' : `The registry ${escapeControls(registry)}`;

  let response: Response;

  try {
    response = await timedFetch(url, {
      headers: { accept: 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8' },
      redirect: 'follow',
      timeout: PACKUMENT_TIMEOUT,
    });
  } catch (error) {
    throw unreachable(url, error);
  }

  if (response.status === 404) {
    throw new CLIError(`${the} has no package called ${shown}.`);
  }

  if (response.status === 401 || response.status === 403) {
    // credentials are not read from anywhere (SIG-1005), so a registry that wants
    // them cannot be installed from by name, and saying so is the useful part
    throw new CLIError(
      `${the} answered ${response.status} for ${shown}. It wants credentials, and an install does not read them: not from .npmrc and not from the environment. Download the package and install the file instead.`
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
