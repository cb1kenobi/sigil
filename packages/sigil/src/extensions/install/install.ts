/**
 * Installing, linking and uninstalling: the part of this directory that fetches,
 * reads a tar and writes to disk.
 *
 * Loaded by `index.ts` the first time one of the three is called and never
 * before, so a program that mounts the commands and never runs one has not read
 * a byte of any of it.
 */

import { unscoped } from '../../parser/command/routes.js';
import { expand, isInside } from '../../paths.js';
import type { ExtensionKind } from '../../types.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import type { ExtensionRecord, ExtensionSource } from '../record.js';
import { installDependencies } from './dependencies.js';
import {
  digestOf,
  DOWNLOAD_MAX,
  formatIntegrity,
  matchesIntegrity,
  parseIntegrity,
  readBody,
  hasCredentials,
  redactUrl,
  timedFetch,
  type Integrity,
} from './download.js';
import { extractTo } from './extract.js';
import { fetchGit, fetchGitHub, resolveGit, resolveGitHub, UNBUILT } from './git.js';
import { withMountLock } from './lock.js';
import { resolvePackage, unreachable, wantsToken } from './npm.js';
import { bearerFor, readNpmrc, type Npmrc } from './npmrc.js';
import { kindOf, readManifest, type Manifest } from './package.js';
import { recordedRegistry, registryFor } from './registry.js';
import { removeScratch } from './remove-scratch.js';
import { parseSource, type ParsedSource } from './source.js';
import {
  assertMount,
  freeName,
  hideScratch,
  isDirectoryVersion,
  makeScratch,
  mountDir,
  moveInto,
  readRecord,
  RECORD_FILE,
  recordDir,
  sweepMount,
  sweepPartials,
  writeRecord,
} from './store.js';
import { readTar } from './tar.js';
import type {
  InstallOptions,
  InstalledExtension,
  UpgradedExtension,
  UpgradeOptions,
} from './types.js';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, type Stats } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** How long a tarball has to arrive. Long, because the alternative to waiting is failing an install that was going to work. */
const DOWNLOAD_TIMEOUT = 120_000;

/** The `version` a link records when its package has none, so the field is always one. */
const UNKNOWN = 'unknown';

/**
 * Installs an extension.
 *
 * What `source` is decides what happens, in the order `parseSource()` reads it:
 * a directory is **linked** in place and a file is extracted as a tarball; an
 * https URL is downloaded and extracted, verified when `integrity` is given;
 * a git repository (`github:owner/repo`, `git+https://`, `git+ssh://`, `owner/repo`)
 * is fetched at one commit and extracted, and the commit is its version;
 * anything else is an npm package name, resolved against the registry and
 * **always** verified against what the registry says it hashes to.
 *
 * Nothing in the package is run. Its `dependencies`, when they are not already
 * inside it, are installed by a package manager found on `PATH`, in the package's
 * own directory and with install scripts off: see `installDependencies()`.
 *
 * @param source - What to install.
 * @param options - Where, and under what name.
 * @returns What is installed.
 * @throws A `CLIError` for anything that is the caller's to fix.
 */
export async function installExtension(
  source: string,
  options: InstallOptions
): Promise<InstalledExtension> {
  // with nothing held there is nothing to be current with, so it is always an install
  return (await fetchAndInstall(parseSource(source), options, undefined))!;
}

/**
 * Fetches what a source names and installs it, or -- for an upgrade, which is told the record
 * it is upgrading -- answers `undefined` when what it fetched is the version already installed.
 *
 * One body for both, because an upgrade **is** an install of the recorded source under the
 * recorded mount: the same pipeline, the same checks, the same lock for the move and the
 * record, and the same rule that nothing is written until the end.
 */
async function fetchAndInstall(
  parsed: ParsedSource,
  options: InstallOptions,
  held: ExtensionRecord | undefined
): Promise<InstalledExtension | undefined> {
  const dir = resolve(options.dir);
  const given = options.integrity === undefined ? undefined : readGiven(options.integrity);

  if (parsed.kind === 'path') {
    const at = resolve(parsed.path);
    const stat = statOrRefuse(at);

    if (!stat.isDirectory() && !stat.isFile()) {
      throw neitherFileNorDirectory(at);
    }

    if (stat.isDirectory()) {
      if (held) {
        throw directoryNow(at);
      }

      if (given) {
        throw new CLIError(
          `--integrity checks a download, and ${escapeControls(at)} is a directory, which is used where it is.`
        );
      }

      return link(at, { dir, force: options.force, name: options.name });
    }

    return fromTarball(
      readFileSync(at),
      { path: at, type: 'file' },
      { given, held, options: { ...options, dir } }
    );
  }

  if (parsed.kind === 'url') {
    const bytes = await download(parsed.url);

    return fromTarball(
      bytes,
      // recorded as it is printed: what fetched it is not kept
      { type: 'url', url: redactUrl(parsed.url) },
      { given, held, options: { ...options, dir } }
    );
  }

  if (parsed.kind === 'github' || parsed.kind === 'git') {
    // a digest of an archive git or GitHub built says nothing about the commit,
    // and the same commit is not the same bytes twice: the pin is a full hash
    if (given) {
      throw new CLIError(
        '--integrity checks a download, and a git source is pinned by its commit instead: write the full commit hash after a #, as github:user/repo#<hash>.'
      );
    }

    const fetched =
      parsed.kind === 'github' ? await fetchGitHub(parsed) : await fetchGit(parsed, dir);

    return fromTarball(
      fetched.bytes,
      { type: 'git', url: parsed.shown, ...(parsed.ref === undefined ? {} : { ref: parsed.ref }) },
      { given: undefined, held, options: { ...options, dir }, version: fetched.commit }
    );
  }

  // read only for an npm package: a path, a URL or a git address asks no registry,
  // so a `.npmrc` that cannot be read is no reason to refuse one (SIG-1019)
  const npmrc = readNpmrc(options.cwd === undefined ? {} : { cwd: options.cwd });
  const registry = registryFor(parsed.name, options.registry, process.env, npmrc);
  const resolved = await resolvePackage(parsed.name, parsed.spec, registry, npmrc);

  // what the registry would give now is what is installed: nothing is downloaded
  if (held && resolved.version === held.version) {
    return undefined;
  }

  // a caller who passed an integrity and gets a package the registry says is
  // something else has been told something worth stopping for
  const different = (): CLIError =>
    new CLIError(
      `${escapeControls(parsed.name)}@${resolved.version} does not have the integrity you gave: the registry says ${formatIntegrity(resolved.integrity)}. Nothing was installed.`
    );

  // the same algorithm compares without a download; a digest by another one
  // can only be asked of the bytes, which the registry's is checked against too
  if (
    given &&
    given.algorithm === resolved.integrity.algorithm &&
    given.hex !== resolved.integrity.hex
  ) {
    throw different();
  }

  const bytes = await download(resolved.tarball, { npmrc, registry });

  if (
    given &&
    given.algorithm !== resolved.integrity.algorithm &&
    !matchesIntegrity(bytes, given)
  ) {
    throw different();
  }

  return fromTarball(
    bytes,
    {
      integrity: formatIntegrity(resolved.integrity),
      // the registry the package was asked of, which is what a later resolution
      // of it is asked of again (SIG-1021)
      registry,
      spec: parsed.text,
      type: 'npm',
    },
    { asked: parsed.name, given: resolved.integrity, held, options: { ...options, dir } }
  );
}

/**
 * Fetches the source a record names again, and installs what it finds in the same mount.
 *
 * What `upgrade` does depends on what the record kept, because a record keeps less than it
 * was given (SIG-1004: no credentials, no query):
 *
 * - **npm**: the recorded spec is resolved again, so `foo@^1` finds the newest 1.x and `foo`
 *   the newest `latest`. Which registry it asks is {@link upgradeRegistry}'s.
 * - **url**, **file**, **git**: fetched again from what the record holds, provided it holds the
 *   whole of it. A URL or git address whose query was redacted cannot be, and is skipped with
 *   the instruction to install it from the address again, which is the only place the query is.
 *   A source installed with `--integrity` names exact bytes, so there is nothing newer for it
 *   to find; and a git ref that is a full commit is already that commit.
 * - **link**: a directory used where it is, which is always its own latest.
 *
 * A skip is an answer and not an error. A failure -- an unreachable registry, a package that no
 * longer installs -- throws, and leaves what is installed exactly as it was: nothing is written
 * until the new version is whole, and then under the mount's lock, which is also where the
 * record is checked to be the one the upgrade started from.
 *
 * With `dryRun` it stops where the answer is known and the package is not: the record's source is
 * asked which version it names now (a registry's packument, GitHub's commit, a shallow `git fetch`
 * into a scratch directory) and that is compared with the one installed. A file and a URL cannot
 * say what version they hold unread, so the file is read and the URL's archive is downloaded into
 * memory and unpacked, and what {@link archiveVersion} finds in it is asked the way the real upgrade
 * asks: its kind, its name and its version, so a package that has renamed itself or no longer
 * mounts is a failure here as it is there (SIG-1073). Nothing is installed: no package is put in
 * the store, no lock is taken and no record is written, and the one thing written at all is a
 * scratch directory under `dir` that is removed. A store that cannot be written is a `CLIError`
 * naming it, for a git address as well as a file or a URL.
 *
 * @param mount - The name it is mounted under.
 * @param options - The extensions directory, and `dryRun`.
 * @returns What happened to it, or what would.
 * @throws A `CLIError` when nothing is installed under the name, or the new version cannot be installed.
 */
export async function upgradeExtension(
  mount: string,
  options: UpgradeOptions
): Promise<UpgradedExtension> {
  const dir = resolve(options.dir);
  const held = readRecord(dir, mount);

  if (held === undefined) {
    throw notInstalled(mount);
  }

  if (typeof held === 'string') {
    throw new CLIError(
      `"${escapeControls(mount)}" cannot be upgraded: its ${RECORD_FILE} is unusable (${held}). Remove it and install it again.`
    );
  }

  const skipped = (reason: string): UpgradedExtension => ({ mount, reason, status: 'skipped' });
  const current: UpgradedExtension = { mount, status: 'current', version: held.version };
  const { source } = held;

  // nothing is installed to be current with: a skip, so a named upgrade says what `list` does
  if (source.type !== 'link' && !existsSync(recordDir(dir, mount, held))) {
    return skipped(
      `its files ${escapeControls(recordDir(dir, mount, held))} are missing. Remove it and install it again.`
    );
  }

  let parsed: ParsedSource;

  // a git address is read as an install reads one before anything can answer for it: a record an
  // older installer wrote may name `git://`, which a full commit or a query would otherwise
  // report as current or skipped (SIG-1409)
  if (source.type === 'git') {
    parseSource(
      String(source.url)
        .replace(/[?#].*$/s, '')
        .trim()
    );
  }

  switch (source.type) {
    case 'link':
      return skipped(
        `it is linked to ${escapeControls(source.path)}, which is used where it is, so there is nothing to upgrade.`
      );

    case 'file':
    case 'url':
    case 'git':
      if ('integrity' in source && source.integrity) {
        return skipped(
          `it was installed with --integrity, which names exact bytes, so there is no newer version to find. Install it again with the digest of the one you want.`
        );
      }

      if (source.type === 'file') {
        parsed = { kind: 'path', path: source.path };
        break;
      }

      // a record keeps a query as `?…` and a fragment as `#…`, and an address with either is
      // not the one that was fetched. The only place the whole of it is is where it was typed
      if (/[?#\u2026]/.test(source.url) || (source.type === 'url' && hasCredentials(source.url))) {
        return skipped(
          `its address had a query, a fragment or credentials, which a record does not keep, so it cannot be fetched again. Install it again from the address: \`extensions install <address>\`.`
        );
      }

      if (source.type === 'git') {
        // a full commit is a version and not a place that moves
        if (source.ref !== undefined && source.ref === held.version) {
          return current;
        }

        parsed = parseSource(`${source.url}${source.ref === undefined ? '' : `#${source.ref}`}`);

        if (parsed.kind !== 'github' && parsed.kind !== 'git') {
          throw new CLIError(
            `The record of "${escapeControls(mount)}" names a git source that is not one.`
          );
        }
      } else {
        parsed = parseSource(source.url);

        if (parsed.kind !== 'url') {
          throw new CLIError(
            `The record of "${escapeControls(mount)}" names a URL that is not one.`
          );
        }
      }

      break;

    case 'npm': {
      // `npm:` is always legal for an npm record, and keeps `~tilde` from being read as a path
      parsed = parseSource(`npm:${source.spec}`);

      if (parsed.kind !== 'npm') {
        throw new CLIError(
          `The record of "${escapeControls(mount)}" names ${escapeControls(redactUrl(source.spec))} as an npm package, and it is not one.`
        );
      }

      break;
    }
  }

  const registry = source.type === 'npm' ? upgradeRegistry(held) : undefined;

  if (options.dryRun) {
    const to = await nextVersion(parsed, dir, registry, held, mount);

    return to === held.version
      ? current
      : { from: held.version, mount, status: 'would-upgrade', to };
  }

  const installed = await fetchAndInstall(
    parsed,
    { dir, name: mount, ...(registry === undefined ? {} : { registry }) },
    held
  );

  return installed === undefined
    ? current
    : { from: held.version, installed, mount, status: 'upgraded' };
}

/**
 * The version a source names now, without installing it: the answer {@link upgradeExtension}
 * gives under `dryRun`, and the same resolution the real upgrade makes first.
 *
 * A registry, GitHub and a git address say it without their package. A file and a URL cannot, so
 * they are read -- the file where it is, the URL downloaded into memory -- and the version is
 * what {@link archiveVersion} finds in it (SIG-1068).
 */
async function nextVersion(
  parsed: ParsedSource,
  dir: string,
  registry: string | undefined,
  held: ExtensionRecord,
  mount: string
): Promise<string> {
  switch (parsed.kind) {
    case 'path': {
      const at = resolve(parsed.path);
      const stat = statOrRefuse(at);

      if (stat.isDirectory()) {
        throw directoryNow(at);
      }

      if (!stat.isFile()) {
        throw neitherFileNorDirectory(at);
      }

      return archiveVersion(readFileSync(at), dir, held, mount);
    }
    case 'url':
      return archiveVersion(await download(parsed.url), dir, held, mount);
    case 'github':
      return resolveGitHub(parsed);
    case 'git':
      return resolveGit(parsed, dir);
    case 'npm': {
      // the .npmrc files as the real upgrade reads them, for the registry a record without one
      // is asked of and for the token it is sent: a different reading is a different answer
      const npmrc = readNpmrc();

      return (
        await resolvePackage(
          parsed.name,
          parsed.spec,
          registryFor(parsed.name, registry, process.env, npmrc),
          npmrc
        )
      ).version;
    }
  }
}

/**
 * The registry an npm record is upgraded from: the one place that chooses.
 *
 * The one the record names (SIG-1021), through {@link recordedRegistry}, which checks it as
 * any registry is checked, since a record is a file somebody may have edited. A record an
 * older installer wrote names none, and `undefined` is "ask the configuration of today's
 * environment", which is what `installExtension()` does with no `registry`.
 */
function upgradeRegistry(record: ExtensionRecord): string | undefined {
  return recordedRegistry(record);
}

/**
 * Uses a directory as an extension, where it is.
 *
 * No copy and no symbolic link: the record holds the directory's absolute path
 * and the mount reads it from there, so an edit in the directory is live, and
 * removing the extension removes the record and nothing else. For the extension
 * somebody is writing.
 *
 * @param path - The package directory.
 * @param options - The extensions directory, and a name when the package's is not wanted.
 * @returns What is linked.
 * @throws A `CLIError` when the path is not a package directory, or the name is taken.
 */
export async function linkExtension(
  path: string,
  options: { dir: string; name?: string }
): Promise<InstalledExtension> {
  return link(resolve(expand(path)), { dir: resolve(options.dir), name: options.name });
}

/**
 * Removes an extension: its record, and then what it installed.
 *
 * A linked extension's directory is **never** touched, only the record that
 * names it. The record goes first, so that the extension is gone as far as
 * anything that mounts it can tell, and what cannot be removed after that -- on
 * Windows, a file a running program holds -- is left for the next install under
 * the name to sweep rather than failing an uninstall that has already done what
 * was asked.
 *
 * @param mount - The name it is mounted under.
 * @param options - The extensions directory.
 * @throws A `CLIError` when nothing is installed under the name.
 */
export async function uninstallExtension(mount: string, options: { dir: string }): Promise<void> {
  const dir = resolve(options.dir);
  const at = mountDir(dir, mount);

  // a record that is unusable is still a thing somebody installed and can
  // remove: the file is what says this directory is the installer's. Asked
  // before the lock, which needs the directory to exist, and again inside it
  if (readRecord(dir, mount) === undefined) {
    throw notInstalled(mount);
  }

  await withMountLock(dir, mount, () => {
    if (readRecord(dir, mount) === undefined) {
      throw notInstalled(mount);
    }

    // the record goes first and a failure to remove it is the caller's to hear
    // about: until it is gone the extension is still installed. What is left
    // after that is only files
    try {
      rmSync(join(at, RECORD_FILE), { force: true });
    } catch (error) {
      throw new CLIError(
        `Could not remove "${escapeControls(mount)}": ${escapeControls((error as Error).message)}`
      );
    }

    try {
      rmSync(at, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
    } catch {
      // swept by the next install under this name
    }
  });
}

function notInstalled(mount: string): CLIError {
  return new CLIError(`No extension is installed as "${escapeControls(mount)}".`);
}

/** Reads an `--integrity` the caller gave, refusing one this cannot check. */
function readGiven(text: string): Integrity {
  const integrity = parseIntegrity(text);

  if (!integrity) {
    throw new CLIError(
      `"${escapeControls(text)}" is not an integrity this can check. Give it as sha512-<base64>, sha384-<base64> or sha256-<base64>.`
    );
  }

  return integrity;
}

function neitherFileNorDirectory(at: string): CLIError {
  return new CLIError(`${escapeControls(at)} is neither a file nor a directory.`);
}

/** What an upgrade says of a file record whose path is a directory now: one answer, for the upgrade and for its dry run. */
function directoryNow(at: string): CLIError {
  return new CLIError(
    `${escapeControls(at)} is a directory now, and it was installed as a file. Link it with \`extensions link\`, or install it again.`
  );
}

/** `stat`, or a `CLIError` that says what was asked for. */
function statOrRefuse(at: string): Stats {
  try {
    return statSync(at);
  } catch (error) {
    throw new CLIError(
      `Cannot install ${escapeControls(at)}: ${(error as { code?: string }).code === 'ENOENT' ? 'there is no such file or directory' : escapeControls((error as Error).message)}.`
    );
  }
}

/**
 * Downloads a file, following redirects, which a release URL always has.
 *
 * @param url - What to fetch.
 * @param registry - Given for an npm tarball, and then a token from the `.npmrc`
 *   files is sent to the address that is **fetched** -- which a mirror may have
 *   made another host from the one the packument named -- and to a redirect's
 *   address only if that one has a token of its own. A URL source is given none.
 */
async function download(
  url: string,
  registry?: { readonly npmrc: Npmrc; readonly registry: string }
): Promise<Buffer> {
  const bearer = bearerFor(registry?.npmrc);

  try {
    const response = await timedFetch(url, {
      redirect: 'follow',
      timeout: DOWNLOAD_TIMEOUT,
      ...(bearer ? { bearer } : {}),
    });

    if (!response.ok) {
      throw new CLIError(
        `${escapeControls(redactUrl(url))} answered ${response.status}.${
          registry && (response.status === 401 || response.status === 403)
            ? ` ${wantsToken(registry.registry, response.url || url, registry.npmrc)}`
            : ''
        }`
      );
    }

    return await readBody(response, DOWNLOAD_MAX, redactUrl(url));
  } catch (error) {
    throw unreachable(url, error);
  }
}

/** What a tarball install is given. */
interface Context {
  /** The npm package that was asked for, which is what the archive's `package.json` has to name. */
  readonly asked?: string;
  /** What the bytes have to hash to, when something said. */
  readonly given: Integrity | undefined;
  /** The record being upgraded, when this is an upgrade: what the install has to still find unchanged. */
  readonly held?: ExtensionRecord | undefined;
  readonly options: InstallOptions & { readonly dir: string };
  /** The version the record keeps, when it is not the package's own: a git source's commit. */
  readonly version?: string;
}

/**
 * Verifies, extracts, checks and commits a tarball.
 *
 * In that order and with nothing written to the store until the end: the bytes
 * are checked before they are parsed, the parse refuses what it refuses before
 * a file is made, the files go into a scratch directory of their own, and only a
 * directory that has passed every check is moved under its mount. The record is
 * the last write, because it is what makes the new version the mounted one.
 */
async function fromTarball(
  bytes: Buffer,
  origin: Origin,
  { asked, given, held, options, version: pinned }: Context
): Promise<InstalledExtension | undefined> {
  const { dir } = options;

  if (given && !matchesIntegrity(bytes, given)) {
    throw new CLIError(
      `Refusing the download: it does not match the ${given.algorithm} digest it was given.\n  expected ${formatIntegrity(given)}\n  got      ${given.algorithm}-${Buffer.from(digestOf(bytes, given.algorithm), 'hex').toString('base64')}\n  Nothing was extracted, and nothing was installed.`
    );
  }

  const entries = readTar(bytes);

  sweepPartials(dir);

  const staging = makeScratch(dir);

  try {
    extractTo(entries, staging);

    // what is refused about the name comes before what takes minutes
    const { kind, manifest, mount, name, version } = inspectUnpacked(staging, bytes, {
      asked,
      held,
      // a repository that needs a build step has not got the file the kind finds missing
      hint: origin.type === 'git' ? UNBUILT : '',
      name: options.name,
      version: pinned,
    });

    // the same version is nothing to upgrade to. Checked after the manifest is read, which is
    // what a URL or a file has no cheaper way to say, and before the dependencies are installed
    if (held && version === held.version) {
      return undefined;
    }

    const record: ExtensionRecord = {
      ...describe(manifest),
      format: 1,
      kind,
      linked: false,
      name,
      path: '',
      source: sourceRecord(origin, given),
      version,
    };

    // an install asks whether the name is another package's; an upgrade asks whether the record is
    // the one it started from, which is what keeps one that was removed meanwhile removed
    const check = async (next: ExtensionRecord): Promise<void> =>
      held ? assertUnchanged(dir, mount, held) : assertFree(dir, mount, next, options.force);

    // the mount is asked about once before the minutes are spent, and again under the
    // lock, which is the answer that counts: a name held by another extension is refused
    // here rather than after the package manager has run
    await check(record);

    // the dependencies are installed here: in the package's own scratch directory,
    // where nothing is shared, and **before** the mount's lock is taken, so that a
    // waiter is never waiting on somebody else's package manager (SIG-1007's lock
    // is for the rename and the record, which are bounded). A failure leaves
    // nothing but the scratch directory, which the `finally` removes
    const warnings = await installDependencies(staging, manifest, {
      ...(options.allowScripts && { allowScripts: true }),
      ...(options.onScripts && { onScripts: options.onScripts }),
      ...(options.progress && { progress: process.stderr }),
      registry: options.registry,
    }).catch((error: unknown) => {
      throw hideStaging(error, staging);
    });

    // everything above is the package's own and shared with nobody; from here
    // on the mount's directory is read and written, so it is taken in turn
    return await withMountLock(dir, mount, async () => {
      await check(record);

      // read under the lock, so it is what this write replaces and nothing else
      const replaced = held ? undefined : replacedRecord(dir, mount);
      const mountPath = mountDir(dir, mount);
      const path = freeName(mountPath, version);

      try {
        moveInto(staging, join(mountPath, path));
      } catch (error) {
        throw new CLIError(
          `Cannot write to ${escapeControls(mountPath)} (${escapeControls(String((error as { code?: unknown }).code ?? (error as Error).message))}), where "${escapeControls(mount)}" is kept. Make it writable, or run this as a user who can write there. What is installed is as it was.`,
          { cause: error }
        );
      }

      const committed: ExtensionRecord = { ...record, path };

      try {
        await writeRecord(dir, mount, committed);
      } catch (error) {
        // the version directory is not named by anything, so it would be swept
        // eventually; removed now, because the failure is what the caller is told. A removal
        // that fails is the sweep's to do, and never replaces the failure (SIG-1124)
        try {
          rmSync(join(mountPath, path), { force: true, recursive: true });
        } catch {
          // swept by the next install under this name
        }

        throw error;
      }

      sweepMount(dir, mount, committed);

      return {
        dir: recordDir(dir, mount, committed),
        mount,
        record: committed,
        ...(replaced && { replaced }),
        ...(warnings.length > 0 && { warnings }),
      };
    });
  } finally {
    // a directory that will not go never fails the install, and is the sweep's (SIG-1124)
    removeScratch(staging);
  }
}

/**
 * What an unpacked archive says it is, and whether an install of it would be refused: the checks an
 * install and a dry run share (SIG-1073), so that the two cannot come to disagree about one package.
 *
 * In the order an install asks them -- the manifest, for an npm package whether it calls itself
 * what was asked for, the kind, the name and the mount it makes, the
 * version, and for an upgrade whether it is still the package that was installed -- and with the
 * scratch directory taken out of what any of them says. The first that refuses is the answer.
 *
 * @param staging - Where the archive was extracted.
 * @param bytes - The archive, which a package with no version is named by.
 * @param what - `asked` the npm package the registry was asked for, `held` the record being upgraded, `name` the mount it was asked for, `version` one
 *   the source supplies (a git commit), and `hint` what to add to a refusal about the kind.
 */
function inspectUnpacked(
  staging: string,
  bytes: Buffer,
  what: {
    readonly asked?: string | undefined;
    readonly held: ExtensionRecord | undefined;
    readonly hint: string;
    readonly name: string | undefined;
    readonly version: string | undefined;
  }
): { kind: ExtensionKind; manifest: Manifest; mount: string; name: string; version: string } {
  const { held } = what;
  const manifest = inArchive(staging, () => readManifest(staging));

  // the name is what decides which installed extension this is an upgrade of, and a registry
  // does not hold an archive's `package.json` to the name it was published under (SIG-1408)
  if (what.asked !== undefined && manifest.name !== what.asked) {
    const says =
      typeof manifest.name === 'string' && manifest.name
        ? escapeControls(manifest.name)
        : 'nothing';

    throw new CLIError(
      `The registry was asked for ${escapeControls(what.asked)}, and the package it sent says it is ${says} in its package.json. A package is installed from npm only under its own name, or it could replace another extension. Nothing was installed.`
    );
  }

  const kind = inArchive(staging, () => kindOf(staging), what.hint);
  const name = packageName(manifest, what.name);
  const mount = assertMount(what.name ?? unscoped(name));
  const version = what.version ?? versionOf(manifest, bytes);

  if (held && name !== held.name) {
    throw new CLIError(
      `"${escapeControls(mount)}" is ${escapeControls(held.name)}, and what its source holds now is called ${escapeControls(name)}. That is a different extension: remove this one and install the new one.`
    );
  }

  return { kind, manifest, mount, name, version };
}

/**
 * What a read of an unpacked package throws, with the scratch directory it was unpacked in
 * taken out of the message: the directory is an implementation detail, and a refusal about the
 * package is not the place to name it.
 */
function inArchive<T>(staging: string, read: () => T, hint = ''): T {
  try {
    return read();
  } catch (error) {
    const hidden = hideStaging(error, staging);

    if (hidden instanceof CLIError) {
      hidden.message += hint;
    }

    throw hidden;
  }
}

/**
 * The version an archive holds, asked the way an upgrade asks it and without installing it
 * (SIG-1068, SIG-1073).
 *
 * The steps `fromTarball()` takes before it decides anything, by the same functions: the tar is
 * read, the entries are extracted into a scratch directory under `dir`, and {@link inspectUnpacked}
 * asks the manifest, the kind, the name and the version of what is in it -- so a package an upgrade
 * would refuse for what it is, renamed or no longer mountable or with a version that cannot name a
 * directory, is refused here in the same words, and the dry run's `current` and `would-upgrade`
 * are only said of one it would install. The scratch directory is removed in a `finally` and is
 * all that is written. What is not asked is the dependencies, which an install fetches and this
 * does not.
 *
 * @param bytes - The archive.
 * @param dir - The extensions directory.
 * @param held - The record it would replace.
 * @param mount - The name it is mounted under.
 */
function archiveVersion(bytes: Buffer, dir: string, held: ExtensionRecord, mount: string): string {
  const entries = readTar(bytes);
  const staging = makeScratch(dir);

  try {
    extractTo(entries, staging);

    return inspectUnpacked(staging, bytes, { held, hint: '', name: mount, version: undefined })
      .version;
  } finally {
    removeScratch(staging);
  }
}

/** An error about a package with the scratch directory it was unpacked in taken out of its message. */
function hideStaging(error: unknown, staging: string): unknown {
  return hideScratch(error, staging, 'the package');
}

/** Where a tarball came from, which is what its record keeps of it. */
type Origin =
  | {
      readonly integrity: string;
      readonly registry: string;
      readonly spec: string;
      readonly type: 'npm';
    }
  | { readonly path: string; readonly type: 'file' }
  | { readonly ref?: string; readonly type: 'git'; readonly url: string }
  | { readonly type: 'url'; readonly url: string };

/** The source a record keeps: the origin, and the digest the bytes were held to when one was. */
function sourceRecord(origin: Origin, given: Integrity | undefined): ExtensionSource {
  // an npm origin carries its own, the registry's
  return origin.type === 'npm'
    ? origin
    : { ...origin, ...(given && { integrity: formatIntegrity(given) }) };
}

/** The package's name, or the one it was given for a manifest that has none. */
function packageName(manifest: Manifest, given: string | undefined): string {
  if (typeof manifest.name === 'string' && manifest.name) {
    return manifest.name;
  }

  if (given) {
    return given;
  }

  throw new CLIError(
    'The package has no "name" in its package.json, and none was given. Say what to call it with --name.'
  );
}

/**
 * The version a directory is called, and a record says.
 *
 * `package.json`'s, when it is one that can name a directory; and a short hash of
 * the bytes when the package has none -- a tarball somebody packed by hand --
 * which is the same name for the same bytes, so installing it twice is
 * recognizably the same install. A version that is there and cannot be a
 * directory name -- `../x` -- is refused and not repaired.
 */
function versionOf(manifest: Manifest, bytes: Buffer): string {
  const { version } = manifest;

  if (version === undefined) {
    return `sha256-${digestOf(bytes, 'sha256').slice(0, 12)}`;
  }

  if (typeof version !== 'string' || !isDirectoryVersion(version)) {
    throw new CLIError(
      `The package's version ${escapeControls(JSON.stringify(version))} cannot be used to name a directory. A version is letters, numbers and ". _ + -".`
    );
  }

  return version;
}

/** `desc`, when the package has a description. */
function describe(manifest: Manifest): { desc?: string } {
  const { description } = manifest;

  return typeof description === 'string' && description.trim() ? { desc: description.trim() } : {};
}

/**
 * Refuses to put a different package where one is installed.
 *
 * The same package is an upgrade and needs no `force`. What a mount name is
 * taken **by** is the record's `name`, because that is what the installer
 * wrote, and a directory with no record is not taken: nothing says it is anybody's.
 */
async function assertFree(
  dir: string,
  mount: string,
  next: ExtensionRecord,
  force: boolean | undefined
): Promise<void> {
  const held = readRecord(dir, mount);

  if (held === undefined || force) {
    return;
  }

  // an unusable record is the installer's own file, so it may be replaced
  if (typeof held === 'string' || held.name === next.name) {
    return;
  }

  throw new CLIError(
    `"${escapeControls(mount)}" is already installed, as ${escapeControls(held.name)}. Remove it first, pass --force to replace it, or give this one another name with --name.`
  );
}

/** The record a write under a mount is about to replace, when there is one that can be read. */
function replacedRecord(dir: string, mount: string): ExtensionRecord | undefined {
  const held = readRecord(dir, mount);

  return typeof held === 'object' ? held : undefined;
}

/** Refuses to upgrade over a record that is not the one the upgrade read. */
function assertUnchanged(dir: string, mount: string, expected: ExtensionRecord): void {
  if (JSON.stringify(readRecord(dir, mount)) !== JSON.stringify(expected)) {
    throw new CLIError(
      `"${escapeControls(mount)}" was removed or changed while it was being upgraded, so it is left as it is. Run the upgrade again if it is still wanted.`
    );
  }
}

/** Links a directory, which `installExtension()` and `linkExtension()` share. */
async function link(
  path: string,
  options: { dir: string; force?: boolean | undefined; name?: string | undefined }
): Promise<InstalledExtension> {
  const stat = statOrRefuse(path);

  if (!stat.isDirectory()) {
    throw new CLIError(
      `${escapeControls(path)} is a file, and a link is a directory: a package, with a package.json.`
    );
  }

  const manifest = readManifest(path);
  const kind = kindOf(path);
  const name = packageName(manifest, options.name);
  const mount = assertMount(options.name ?? unscoped(name));

  // an install's own directory is swept and replaced, and a link is never to
  // be touched: a directory inside the mount it would be linked as is both
  const stored = mountDir(options.dir, mount);

  if (relative(resolve(stored), resolve(path)) === '' || isInside(stored, path)) {
    throw new CLIError(
      `${escapeControls(path)} is inside the directory "${escapeControls(mount)}" is stored in, which is cleaned out when an extension is installed or removed. Link a directory somewhere else.`
    );
  }

  const record: ExtensionRecord = {
    ...describe(manifest),
    format: 1,
    kind,
    linked: true,
    name,
    path,
    source: { path, type: 'link' },
    version: typeof manifest.version === 'string' && manifest.version ? manifest.version : UNKNOWN,
  };

  mkdirSync(options.dir, { recursive: true });

  return withMountLock(options.dir, mount, async () => {
    await assertFree(options.dir, mount, record, options.force);

    const replaced = replacedRecord(options.dir, mount);

    mkdirSync(mountDir(options.dir, mount), { recursive: true });
    await writeRecord(options.dir, mount, record);
    sweepMount(options.dir, mount, record);

    return { dir: path, mount, record, ...(replaced && { replaced }) };
  });
}
