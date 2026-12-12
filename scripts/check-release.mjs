#!/usr/bin/env node

/**
 * Whether the release being cut would publish the whole set of packages, or
 * only part of it. Run by the `build` job of `.github/workflows/publish.yml`
 * before anything is installed:
 *
 *   RELEASE_PRERELEASE=false node scripts/check-release.mjs
 *
 * `pnpm -r publish` skips a version that is already on the registry without
 * saying so, so a release at versions where `@ttylabs/sigil` is already
 * published and five other packages are not would publish those five, against
 * the older runtime they were never built for. Nothing compared the manifests
 * with the registry; this does. A release is allowed when **none** of the
 * packages exist at their version (a fresh release) or **all** of them do (a
 * re-run, where `publish` skips every one), and refused otherwise, naming the
 * ones that already exist.
 *
 * It also holds the dist-tag to the version: the workflow tags a release
 * `next` or `latest` from the release's `prerelease` flag alone, so a
 * `1.0.0-rc.1` published as `latest`, or a `1.0.0` as `next`, is refused.
 *
 * The package list is read off `packages/*` -- every manifest that is not
 * `private` -- rather than kept here, for the reason `the root build filter`
 * in `packages/cli/test/cli.test.ts` reads the workspace: an eighth package
 * joins the check or there is nothing to say it did not.
 *
 * The registry is asked through `npm view`, and an answer that is not a plain
 * "no such version" is an error rather than "not published", so a network
 * failure cannot read as a fresh release.
 */

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REGISTRY = 'https://registry.npmjs.org/';

/** `MAJOR.MINOR.PATCH`, then an optional `-prerelease` and `+build`, as semver.org writes it. */
const SEMVER = /^\d+\.\d+\.\d+(?:-(?<pre>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Every non-private package under `<repo>/packages`, sorted by directory name. */
export function publishedPackages(repo) {
  const packagesDir = join(repo, 'packages');
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted()
    .flatMap((dir) => {
      const pkg = JSON.parse(readFileSync(join(packagesDir, dir, 'package.json'), 'utf8'));
      return pkg.private === true ? [] : [{ dir, name: pkg.name, version: pkg.version }];
    });
}

/**
 * Whether `name@version` is on the registry, asked of `npm view`.
 *
 * `npm view` exits 0 with the version when it is there, and 1 with an `E404`
 * when the package or the version is not. Anything else -- a timeout, a 5xx, no
 * `npm` at all -- throws, because "could not ask" is not "not published".
 */
export function npmExists(name, version, { spawn = spawnSync, registry = REGISTRY } = {}) {
  const result = spawn(
    'npm',
    ['view', `${name}@${version}`, 'version', '--json', '--registry', registry],
    // `npm` is `npm.cmd` on Windows, which `spawn` only runs through a shell
    { encoding: 'utf8', shell: process.platform === 'win32' }
  );
  if (result.error) throw new Error(`could not run npm: ${result.error.message}`);
  const out = `${result.stdout ?? ''}`.trim();
  if (result.status === 0) return out !== '';
  if (/\bE404\b/.test(`${out}\n${result.stderr ?? ''}`)) return false;
  throw new Error(
    `npm view ${name}@${version} exited ${result.status}: ${(result.stderr ?? '').trim() || out}`
  );
}

/**
 * Judges a release. `exists(name, version)` answers whether the registry holds
 * it, and may throw. Returns the reasons to refuse, empty when it may go ahead,
 * and notes saying what it found.
 */
export function checkRelease({ packages, prerelease, exists }) {
  const errors = [];
  const notes = [];

  const unreadable = [];
  const mismatched = [];
  for (const { name, version } of packages) {
    const match = SEMVER.exec(version ?? '');
    if (match === null) unreadable.push(`${name} (${JSON.stringify(version)})`);
    else if ((match.groups.pre !== undefined) !== prerelease) mismatched.push(`${name}@${version}`);
  }
  if (unreadable.length > 0) {
    errors.push(`not a semver version: ${unreadable.join(', ')}`);
  }
  if (mismatched.length > 0) {
    errors.push(
      prerelease
        ? `the release is marked as a prerelease, so it is tagged next, but ${mismatched.join(', ')} ${mismatched.length === 1 ? 'is' : 'are'} not a prerelease version`
        : `the release is not marked as a prerelease, so it is tagged latest, but ${mismatched.join(', ')} ${mismatched.length === 1 ? 'is' : 'are'} a prerelease version`
    );
  }

  // a version that is not one cannot be asked of the registry: `name@latest` is a
  // dist-tag and answers "exists", and a failed lookup would hide this reason
  if (unreadable.length > 0) return { errors, notes };

  const present = [];
  const absent = [];
  for (const pkg of packages) {
    (exists(pkg.name, pkg.version) ? present : absent).push(`${pkg.name}@${pkg.version}`);
  }

  if (present.length > 0 && absent.length > 0) {
    errors.push(
      `a release would publish only part of the ${packages.length} packages: ` +
        `${present.join(', ')} ${present.length === 1 ? 'is' : 'are'} already on npm, ` +
        `and ${absent.join(', ')} ${absent.length === 1 ? 'is' : 'are'} not. ` +
        'The ones that are not would be published against a runtime older than they were built for. ' +
        'Bump every package to a version none of them has'
    );
  } else if (present.length > 0) {
    notes.push(`all ${packages.length} packages are already on npm; publishing is a no-op`);
  } else {
    notes.push(`none of the ${packages.length} packages is on npm yet; this is a fresh release`);
  }

  return { errors, notes };
}

// `argv[1]` is the path as typed and `import.meta.url` is the real one, so a symlink
// anywhere in the checkout's path made the two differ and the script do nothing
// at all -- which is a pass, in a check whose job is not to pass by accident
if (
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const flag = process.env.RELEASE_PRERELEASE;
  if (flag !== 'true' && flag !== 'false') {
    // the workflow has to say which; guessing `false` would let an rc go out as `latest`
    console.log(`::error::RELEASE_PRERELEASE is ${JSON.stringify(flag)}, not "true" or "false"`);
    process.exit(1);
  }

  let result;
  try {
    result = checkRelease({
      packages: publishedPackages(repo),
      prerelease: flag === 'true',
      exists: (name, version) => npmExists(name, version),
    });
  } catch (error) {
    console.log(`::error::could not check the release against npm: ${error.message}`);
    process.exit(1);
  }
  for (const note of result.notes) console.log(note);
  for (const error of result.errors) console.log(`::error::${error}`);
  process.exit(result.errors.length > 0 ? 1 : 0);
}
