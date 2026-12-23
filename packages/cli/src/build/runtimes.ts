/**
 * Finding, listing and fetching the runtime a binary will embed.
 *
 * `sigil package` embeds a runtime, and which **version** it embeds is the app's
 * to choose for the same reason the runtime itself is: the end user has nothing
 * installed, so the version is a decision about what the app may use and what it
 * is reproducible against rather than about anybody's machine.
 *
 * ## Node: run the target's own `--build-sea`
 *
 * The obvious design is the wrong one, and it was measured before this was
 * written. Node's SEA config has an `executable` field that names a base binary,
 * so the host's `--build-sea` can inject into some other `node` -- and it
 * **silently produces a broken binary** across a version boundary: a v25.5.0
 * base built by v26.10.0 answers nothing at all, `--version` included, and exits
 * **0**. The blob format moved between those two releases and the loader in the
 * base could not read what the host wrote.
 *
 * So the target's own `--build-sea` runs instead. Producer and consumer are then
 * the same binary, there is no cross-version blob question to get wrong, and a
 * Node released after this code was written works without it being taught
 * anything.
 *
 * What that costs is a floor. `--build-sea` arrived in **25.5**, and the two LTS
 * lines below it -- 24 and 22 -- can generate a blob and have no way to inject
 * it, which is what `postject` exists for: an npm package from the nodejs org,
 * abandoned at `1.0.0-alpha.6` since 2023, whose one known bug is in the
 * `process.dlopen()` path that embedded native bindings need. Taking it was
 * considered and declined; the floor is refused with a message that says so.
 *
 * ## Bun: the compiler and the runtime must be the same version
 *
 * `bun build --compile --target=bun-<platform>-<arch>-v<version>` downloads the
 * requested runtime, which looks like all that is needed and is not: the
 * **bundler** is still the `bun` on `PATH`, and a 1.4.4 bundler writing into a
 * 1.3.0 runtime produces a binary that prints Bun's usage text instead of the
 * app -- exit 0 at compile time and exit 0 at run time, with no warning at
 * either end.
 *
 * So a requested version is resolved to a `bun` **executable** of that version,
 * and that executable does the bundling. Bun keeps the runtimes it downloads at
 * `~/.bun/install/cache/bun-<platform>-<arch>-v<version>`, and a host-platform
 * one of those is an ordinary runnable `bun` -- so the cache Bun already fills
 * is the first place to look before fetching anything.
 *
 * That is the bundler. The runtime **inside** a binary for another platform is
 * not Bun's to fetch: `bun build --compile --target=bun-<other>` downloads and
 * embeds one itself, unchecked, so `bunTargetRuntime()` fetches and verifies it
 * and `compileBun()` hands it over through `Bun.build()`'s
 * `compile.executablePath` -- see "Bun cross-targets" in AGENTS.md.
 */

import { windowsWord, word } from '../shell.ts';
import {
  BUN_AOT_FROM,
  BUN_AUTOLOAD_OFF_FROM,
  BUN_BYTECODE_FROM,
  canBuildSea,
  NODE_BUILD_SEA,
  RUNTIMES,
  said,
  type Runtime,
  type Target,
} from './compile.ts';
import { CLIError } from '@ttylabs/sigil';
import { renameWithRetrySync } from '@ttylabs/sigil/config';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import {
  digestOf,
  parseIntegrity,
  redactUrl,
  removeScratch,
  timedFetch,
} from '@ttylabs/sigil/extensions/install';
import { sleepSync } from '@ttylabs/sigil/internal/toolchain';
import { cache, isInside } from '@ttylabs/sigil/paths';
import { isFreshStamp } from '@ttylabs/sigil/updates';
import { system32, whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

/** Where a fetched runtime is kept, under the XDG cache. */
const CACHE = 'sigil/runtimes';

/**
 * What a cached runtime's executable is called on this platform.
 *
 * The `.exe` matters and was missing: a fetched `node.exe` was renamed to
 * `node`, which on Windows is not an executable at all -- so the download
 * succeeded and nothing could be spawned from it. One function so the write and
 * the lookup cannot disagree, which is how the two would have drifted.
 *
 * @param runtime - Which runtime.
 * @param platform - The platform the file is for, which is the host's unless a
 *   cross target's runtime is being named: `bun.exe` is what a Windows target's
 *   archive holds wherever it was fetched.
 * @returns The file name.
 */
function executable(runtime: Runtime, platform: Target['platform'] = hostOs()): string {
  return platform === 'windows' ? `${runtime}.exe` : runtime;
}

/**
 * What a runtime version looks like, anchored at **both** ends.
 *
 * The version is not only compared: it names the directory a downloaded
 * runtime is renamed into and made executable in, `<cache>/<runtime>/<version>`.
 * This was written `/^\d+\.\d+\.\d+/` with no `$`, so a version had only to
 * *start* like one -- `node@26.12.1/../../../tmp/pwn` passed, and `join()`
 * normalises, so the binary landed wherever the tail pointed. The one string
 * reached that path from three places, `--runtime`, `package.runtime` in
 * `sigil.json`, and a registry's release listing, and only the first two were
 * checked at all.
 */
const VERSION_RE = /^\d+\.\d+\.\d+$/;

/**
 * Whether a string is a `<major>.<minor>.<patch>` version and nothing else.
 *
 * The one test every source of a version goes through, so that what is typed
 * and what a registry lists cannot come to mean two different things.
 *
 * @param version - The candidate, without a leading `v`.
 * @returns Whether it is one.
 */
export function isVersion(version: unknown): version is string {
  return typeof version === 'string' && VERSION_RE.test(version);
}

/**
 * The directory a downloaded runtime of this version goes in.
 *
 * Both checks, and the second is not redundant with the first so much as the
 * guard that does not depend on it: the version is refused unless it is exactly
 * a version, and the directory it names is refused unless it is inside the
 * cache. A pattern is a claim about what a path can say; asking where the path
 * actually went is the claim about where the write lands, and it is the one
 * that survives the pattern being loosened by somebody who did not know what it
 * was for.
 *
 * Exported for the reason `undo()` is: reaching it through `resolve()` means a
 * download, and a test of a download is a test of the network.
 *
 * @param root - The runtime's cache directory.
 * @param runtime - Which runtime, for the message.
 * @param version - The version.
 * @returns The directory.
 * @throws If the version is not one, or names somewhere outside the cache.
 */
export function cacheDir(root: string, runtime: Runtime, version: string): string {
  if (!isVersion(version)) {
    throw new CLIError(
      `"${escapeControls(version)}" is not a ${runtime} version, so there is nothing to download. Name one as <major>.<minor>.<patch>, for example ${example(runtime)}.`
    );
  }

  const into = join(root, version);

  if (!isInside(root, into)) {
    throw new CLIError(
      `Refusing to install ${runtime} ${version} at ${escapeControls(into)}, which is outside the runtime cache ${escapeControls(root)}.`
    );
  }

  return into;
}

/** A spec somebody could type, for a message. */
function example(runtime: Runtime): string {
  return runtime === 'bun' ? 'bun@1.3.14' : 'node@26.12.1';
}

/** Where Bun keeps the target runtimes it downloads for `--compile`. */
const BUN_CACHE = '.bun/install/cache';

/**
 * Where sigil keeps the Bun runtimes it fetched for a **target** that is not the
 * host: `<cache>/bun-targets/<triple>/<version>/bun`.
 *
 * Beside `bun/` rather than inside it, because everything in `bun/` is offered
 * as a bundler this machine can run -- `local()` lists it -- and a Linux
 * runtime on a Mac is not one.
 */
const TARGETS = 'bun-targets';

/**
 * How long to wait for a **listing**, which blocks the picker.
 *
 * Short on purpose, and the number came from measuring the bad case rather than
 * from taste: with the registries black-holed this answers in **5015ms**, where
 * the OS connect timeout alone was 10.5s and a connection that established and
 * then stalled would have waited the download's two minutes. Somebody at a
 * terminal waiting ten seconds for a prompt assumes it has hung.
 *
 * The first measurement of that was **wrong** and is worth recording, because
 * the mistake is easy: timing the *process* said 10.5s both before and after,
 * which read as the timeout having no effect. The abort was working the whole
 * time -- an isolated probe threw at 2002ms for a 2000ms signal -- and what
 * takes 10.5s is the process *exiting*, because the dead socket keeps the event
 * loop alive after the promise has settled. Time the answer, not the exit.
 *
 * That lingering socket is a real if minor wart: offline, a run that consulted
 * a registry can sit for a few seconds after printing its summary. It is
 * bounded by this timeout, `fetch` gives no handle to close, and the window is
 * narrow -- nothing consults a registry unless the picker ran or a runtime had
 * to be resolved from one.
 *
 * Giving up is cheap here, which is what lets it be short: `latest()` answers
 * with an empty list and the picker falls back to what is local, which is
 * verified rather than assumed -- with both registries unreachable it still
 * offers every installed and cached version plus the two custom rows.
 */
const LIST_TIMEOUT = 5_000;

/**
 * How long to wait for a **download**, which is tens of megabytes.
 *
 * Long, because the alternative to waiting is failing a package that was going
 * to work. Nothing is blocked on it that the user did not ask for: a fetch only
 * happens once a runtime has been chosen, and it says so while it runs.
 */
const TIMEOUT = 120_000;

/**
 * How many version lines back the picker offers.
 *
 * Both registries list every line they ever published, and for Bun that reaches
 * `0.0.12`. A picker offering it would be offering a runtime from before Bun
 * could do any of this -- so the listing is capped, and a version older than the
 * cap is still reachable by typing it, where the failure is at least specific.
 *
 * Four, because that is what covers Bun's useful span: 1.4, 1.3 and 1.2 are
 * node-compat 26, 24 and 22, which is the range somebody choosing a runtime for
 * its Node behaviour is choosing between.
 */
const LINES = 4;

/** A runtime version that can be embedded, and where it was found. */
export interface Found {
  /** How it was found, which is what the picker shows. */
  readonly how: 'cache' | 'download' | 'path';
  /** The executable, when there is one locally. */
  readonly path?: string;
  /** The version, without a leading `v`. */
  readonly version: string;
}

/**
 * The version of the runtime on `PATH`, if there is one.
 *
 * Asked by spawning rather than read off `process.versions`, because the
 * question is about the executable a compile would use and for Bun that is
 * never this process. Node is spawned too, for one answer rather than two.
 *
 * @param runtime - Which runtime.
 * @returns What is installed, or `undefined`.
 */
export function installed(runtime: Runtime): Found | undefined {
  const at = whichSync(runtime, { excludeCwd: true });

  if (!at) {
    return undefined;
  }

  const run = spawnSync(at, ['--version'], { encoding: 'utf-8', timeout: TIMEOUT });

  if (run.status !== 0 || !run.stdout) {
    return undefined;
  }

  // node prints `v26.10.0` and bun prints `1.4.4`, so the `v` is stripped
  // rather than assumed either way
  const version = run.stdout.trim().replace(/^v/, '');

  return version ? { how: 'path', path: at, version } : undefined;
}

/**
 * Every version already on this machine, newest first.
 *
 * Three places, and the Bun one is the reason this is not just a directory
 * listing: Bun fills its own cache with the runtimes it downloads for
 * `--compile`, and a host-platform entry there is an ordinary runnable `bun`.
 * Finding it means a second request for the same version costs nothing.
 *
 * Only a release version is sorted and listed as one, and that holds for every
 * source: a cache directory whose name is not `<major>.<minor>.<patch>` is left
 * out, since nothing legitimate is named otherwise and the name is offered as a
 * version. The one exception is the runtime on `PATH`, which is answered whatever
 * it printed -- a canary is what `--runtime bun` resolves to -- but it is last,
 * after every release, because it has no place in an order.
 *
 * @param runtime - Which runtime.
 * @param target - What is being built, which decides which Bun cache entries
 *   are runnable here.
 * @returns What is available locally, newest first, then a `PATH` runtime that is
 *   not a release.
 */
export function local(runtime: Runtime, target: Target): Found[] {
  const found = new Map<string, Found>();
  const here = installed(runtime);

  // a runtime on `PATH` that is not a release -- a canary, or something printing
  // what is not a version at all -- is kept apart. It is not a version to sort or
  // to offer as `<runtime>@<version>`, which `parseSpec()` would refuse; it is
  // offered by `choices()` as the runtime on `PATH`, and goes last here
  const unreleased = here && !isVersion(here.version) ? here : undefined;

  if (here && !unreleased) {
    found.set(here.version, here);
  }

  const own = cache(CACHE, runtime);
  if (own && existsSync(own)) {
    for (const entry of readdirSync(own)) {
      const at = join(own, entry, executable(runtime));

      // a directory name is a string somebody else chose, and it is offered as a
      // version, so it goes through the same test every other version does
      if (isVersion(entry) && !found.has(entry) && existsSync(at)) {
        found.set(entry, { how: 'cache', path: at, version: entry });
      }
    }
  }

  if (runtime === 'bun') {
    for (const entry of bunCached(target)) {
      if (!found.has(entry.version)) {
        found.set(entry.version, entry);
      }
    }
  }

  const releases = [...found.values()].sort((one, other) => compare(other.version, one.version));

  return unreleased ? [...releases, unreleased] : releases;
}

/**
 * The host-runnable Bun runtimes in Bun's own download cache.
 *
 * Only the ones whose platform is the host's: a `bun-linux-x64-v1.3.0` sitting
 * there is a Linux binary this machine cannot run, so it is a runtime Bun will
 * use and not a bundler this can.
 *
 * @param target - What is being built, for its platform naming.
 * @returns What Bun has already fetched that runs here.
 */
function bunCached(target: Target): Found[] {
  const dir = join(homedir(), BUN_CACHE);

  if (!existsSync(dir)) {
    return [];
  }

  // the host's triple, which is not the target's: a bundler has to run here
  const host = bunTriple({ arch: process.arch === 'x64' ? 'x64' : 'arm64', platform: hostOs() });
  void target;

  const found: Found[] = [];
  for (const entry of readdirSync(dir)) {
    const at = join(dir, entry);
    const version = entry.startsWith(`${host}-v`) ? entry.slice(`${host}-v`.length) : undefined;

    if (isVersion(version) && existsSync(at)) {
      found.push({ how: 'cache', path: at, version });
    }
  }

  return found;
}

/** The host's platform in this module's own vocabulary. */
function hostOs(): Target['platform'] {
  return process.platform === 'win32'
    ? 'windows'
    : process.platform === 'darwin'
      ? 'darwin'
      : 'linux';
}

/**
 * Bun's own name for a platform and architecture.
 *
 * Bun says `aarch64` where everything else in this package says `arm64`, and
 * its cache entries and `--target` both use Bun's spelling -- so the
 * translation lives here rather than at each call.
 *
 * @param target - The target.
 * @returns Bun's triple, without a version.
 */
export function bunTriple(target: Target): string {
  const arch = target.arch === 'arm64' ? 'aarch64' : 'x64';

  return `bun-${target.platform}-${arch}`;
}

/**
 * Compares two dotted versions.
 *
 * Numerically per component rather than as strings, because `1.10.0` sorts
 * before `1.9.0` lexically and a picker that offered them in that order would
 * be offering the wrong latest.
 *
 * @param one - A version.
 * @param other - Another.
 * @returns Negative when `one` is older.
 */
export function compare(one: string, other: string): number {
  const a = one.split('.').map(Number);
  const b = other.split('.').map(Number);

  for (let at = 0; at < Math.max(a.length, b.length); at++) {
    const diff = (a[at] ?? 0) - (b[at] ?? 0);

    if (diff !== 0) {
      return diff;
    }
  }

  return 0;
}

/**
 * Whether a Node version can package itself.
 *
 * The floor is `--build-sea`, which arrived in 25.5. Below it a Node can write
 * the blob and has nothing to inject it with -- see this module's own comment
 * for why `postject` is not that thing.
 *
 * @param version - The version, without a leading `v`.
 * @returns Whether it can.
 */
export function canEmbed(version: string): boolean {
  const [major, minor] = NODE_BUILD_SEA;

  return compare(version, `${major}.${minor}.0`) >= 0;
}

/**
 * The newest release of each major line, newest first.
 *
 * Read from the registry each runtime actually publishes to rather than
 * hard-coded: a list written here is a list that is wrong by the next release,
 * and the picker's whole job is to say what is available now.
 *
 * Node's own `dist/index.json` carries the LTS codename, which is worth
 * surfacing -- "24.22.1 (Krypton)" answers a question somebody choosing a
 * runtime is usually asking. Bun has no such concept, so it has none.
 *
 * Bun's versions come from **npm** rather than from GitHub's releases API,
 * which is rate-limited unauthenticated and would fail in CI for no reason.
 * The `bun` package on npm mirrors the real release list exactly -- checked
 * against it -- and npm is a registry this toolchain already talks to.
 *
 * @param runtime - Which runtime.
 * @returns The newest of each line, newest first, or an empty list when the
 *   network could not be reached.
 */
export async function latest(runtime: Runtime): Promise<Release[]> {
  const fresh = cached(runtime, LISTING_TTL);

  if (fresh) {
    return fresh;
  }

  try {
    const releases = runtime === 'node' ? await latestNode() : await latestBun();

    remember(runtime, releases);

    return releases;
  } catch {
    // a listing nobody could fetch is not an error: a **stale** cache beats
    // nothing, because last week's version list is still mostly right and the
    // picker's job is to offer something. Falling all the way back to what is
    // local is the last resort, and an explicit `runtime@version` resolves
    // whatever happens. That includes a listing stamped in the future: its
    // clock was wrong, not its versions
    return cached(runtime) ?? [];
  }
}

/**
 * How long a version listing is reused before it is fetched again.
 *
 * A day, which is `src/updates/`'s own interval for its npm check and is
 * chosen for the same reason: a new release is interesting within a day and
 * never within a minute. Without it the picker hit **both** registries on
 * every interactive run, which is a request per prompt for a list that moves
 * every few weeks.
 *
 * It is deliberately not configurable. The thing a caller wants when it wants
 * a different answer is a *specific version*, which `runtime@version` gives
 * without consulting a listing at all.
 */
const LISTING_TTL = 86_400_000;

/** Where a runtime's cached listing lives. */
function listingFile(runtime: Runtime): string | undefined {
  const root = cache(CACHE);

  return root ? join(root, `${runtime}-versions.json`) : undefined;
}

/**
 * A listing from the cache, if it is fresh enough.
 *
 * `within` is a parameter rather than the constant so that the failure path can
 * leave it out and ask for one however old or far ahead its stamp is: a stale
 * listing is worth more than no listing when the network is gone, and that is
 * the same file read with a different question. Fresh is `isFreshStamp()`'s
 * rule, which is the update check's: a stamp more than a minute ahead of this
 * clock, or one that is not a finite number, is stale (SIG-420).
 *
 * @param runtime - Which runtime.
 * @param within - The oldest acceptable age in milliseconds, or `undefined`
 *   for a listing of any age. A `ts` that is not a finite number is refused
 *   either way, as a file this did not write.
 * @returns The releases, or `undefined`.
 */
function cached(runtime: Runtime, within?: number): Release[] | undefined {
  const at = listingFile(runtime);

  if (!at) {
    return undefined;
  }

  try {
    const held = JSON.parse(readFileSync(at, 'utf-8')) as {
      releases?: (Release | null)[];
      ts?: unknown;
    };

    // a stamp that is not a finite number is a file this did not write, which
    // is the same answer as an unreadable one, on either path
    if (!Number.isFinite(held.ts) || !Array.isArray(held.releases)) {
      return undefined;
    }

    // only "too old" used to be asked, so a listing stamped while the clock was
    // ahead stayed fresh until real time caught up with it, and a `ts` that is
    // a string of digits was concatenated rather than added to
    if (within !== undefined && !isFreshStamp(held.ts, within)) {
      return undefined;
    }

    // a file on disk is one more place a version comes from, so it is held to
    // the same rule as the registry it was copied out of
    return held.releases.filter((one): one is Release => isVersion(one?.version));
  } catch {
    // unreadable, absent, or not the shape this wrote: all the same answer,
    // which is to go and ask. A cache that throws is worse than no cache
    return undefined;
  }
}

/**
 * Writes a listing to the cache, and never fails over it.
 *
 * A listing that could not be saved costs a request next time and nothing
 * else, so it must not fail a package -- which is the rule the removals in
 * `compileAll()` and `signed()` already follow for the same reason.
 *
 * @param runtime - Which runtime.
 * @param releases - What the registry said.
 */
function remember(runtime: Runtime, releases: readonly Release[]): void {
  const at = listingFile(runtime);

  if (!at) {
    return;
  }

  try {
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, `${JSON.stringify({ releases, ts: Date.now() })}\n`, 'utf-8');
  } catch {
    // see above
  }
}

/** One release a picker can offer. */
export interface Release {
  /** The LTS codename, where the runtime has such a thing. */
  readonly lts?: string;
  /** The major line, for grouping. */
  readonly major: number;
  /** The version, without a leading `v`. */
  readonly version: string;
}

/** The newest Node of each major line. */
async function latestNode(): Promise<Release[]> {
  const all = (await fetchJson('https://nodejs.org/dist/index.json')) as {
    lts: false | string;
    version: string;
  }[];

  const lines = new Map<number, Release>();
  for (const one of all) {
    const version = typeof one.version === 'string' ? one.version.replace(/^v/, '') : undefined;

    // a listing is a registry's data, and its version becomes a cache path the
    // moment somebody picks it -- so a row that is not a version is not offered,
    // and the line falls through to the next row that is
    if (!isVersion(version)) {
      continue;
    }

    const major = Number(version.split('.')[0]);

    // the list is newest first, so the first of each line is that line's newest
    if (!lines.has(major)) {
      lines.set(major, { major, version, ...(one.lts ? { lts: one.lts } : {}) });
    }
  }

  return [...lines.values()].sort((one, other) => other.major - one.major);
}

/** The newest Bun of each minor line, which is how Bun versions move. */
async function latestBun(): Promise<Release[]> {
  const meta = (await fetchJson('https://registry.npmjs.org/bun')) as {
    versions: Record<string, unknown>;
  };

  // Bun's major has been 1 throughout, so a per-major listing would be one
  // entry. The line that moves is the minor, which is what is grouped on --
  // and prereleases are dropped, because a picker should not offer one
  const lines = new Map<string, Release>();
  for (const version of Object.keys(meta.versions)) {
    // a prerelease has a `-` and is not a version by this rule, and neither is
    // anything else a registry might list that would make a path of itself
    if (!isVersion(version)) {
      continue;
    }

    const line = version.split('.').slice(0, 2).join('.');
    const held = lines.get(line);

    if (!held || compare(version, held.version) > 0) {
      lines.set(line, { major: Number(version.split('.')[0]), version });
    }
  }

  return [...lines.values()].sort((one, other) => compare(other.version, one.version));
}

/**
 * Reads JSON from a URL, with a deadline.
 *
 * `fetch` rather than `node:https`, which is what `src/updates/` uses: that one
 * is a string piped into a runtime with no module resolution, and this is the
 * toolchain, where the global is simply the shorter correct thing.
 *
 * @param url - What to read.
 * @returns The parsed body.
 * @throws If it could not be read in time.
 */
async function fetchJson(url: string): Promise<unknown> {
  const response = await timedFetch(url, { redirect: 'follow', timeout: LIST_TIMEOUT });

  if (!response.ok) {
    throw new CLIError(`${redactUrl(url)} answered ${response.status}`);
  }

  return response.json();
}

/**
 * Resolves a requested version to an executable, fetching it if need be.
 *
 * Local first, always: a version already on `PATH` or in either cache is the
 * one to use, because downloading a runtime somebody has is a slow way to get
 * the same answer. The exception is a runtime in **sigil's own** cache, which is
 * used only while it still matches the digest recorded when it was verified
 * (see `distrust()`); one that does not is discarded and fetched again.
 *
 * @param runtime - Which runtime.
 * @param version - The version, without a leading `v`.
 * @param target - What is being built.
 * @param onFetch - Called before a download starts, so the caller can say so.
 *   `discarded` is why a cached copy was not used, when one was, and `left` is
 *   whether it could not be removed, or `'replaced'` when another build changed it while it was
 *   checked, which is not the entry that was judged: what is there is checked once more
 *   (SIG-1157) and the cached copy is used when it passes, so this is said only when a download follows.
 * @returns The executable to use.
 * @throws If it is not available and could not be fetched.
 */
export async function resolve(
  runtime: Runtime,
  version: string,
  target: Target,
  onFetch?: (version: string, discarded?: string, left?: boolean | 'replaced') => void
): Promise<string> {
  const here = local(runtime, target).find((one) => one.version === version);

  let discarded: Distrusted | undefined;

  if (here?.path) {
    const own = isOwn(runtime, here.path);

    // marked **before** it is hashed: the check reads the whole executable, and an entry last used
    // thirty days ago would look stale to another build's sweep for all of that time
    if (own) {
      markUsed(dirname(here.path));
    }

    discarded = own ? distrustOnce(runtime, version, here.path) : undefined;

    if (discarded === undefined) {
      return here.path;
    }
  }

  onFetch?.(version, discarded?.why, discarded?.left);

  // a removal of this entry that was refused is the download's to know about (SIG-1161)
  return download(runtime, version, undefined, discarded?.left === true);
}

/**
 * The release version a `bun` executable is, asked of the executable itself.
 *
 * Asked rather than assumed from where it was found, because the bundler's
 * version is what decides which runtime `bun build --compile` would embed for a
 * target (see `compileBun()`), and a `bun` on `PATH` has no version in its path.
 *
 * `--revision` and not `--version`: a canary prints its release number for the
 * second -- `1.4.5` -- and only the first says `1.4.5-canary.1+237bba51e`, so
 * reading `--version` made the canary refusal unreachable. A stable release
 * prints `1.4.4+38afee6c8`; the `+` is a build id and is dropped. A canary is
 * refused, because there is no published digest to check its runtime against --
 * unless the run has no use for one (`canary`), where it is read for the floor alone.
 * A prerelease is then held to a version past the floor rather than to it, since a
 * canary of 1.3.4 is older than the release.
 *
 * @param exec - The `bun` executable.
 * @param options - `canary`: a prerelease is accepted.
 * @returns Its version.
 * @throws If it cannot be run, is a prerelease, does not report a version, or is
 *   older than one that keeps a binary out of its working directory (SIG-1387).
 */
export function bunVersion(exec: string, options: { readonly canary?: boolean } = {}): string {
  const run = spawnSync(exec, ['--revision'], { encoding: 'utf-8', timeout: 30_000 });

  if (run.error) {
    throw new CLIError(
      `Failed to run bun at ${escapeControls(exec)}: ${escapeControls(run.error.message)}`
    );
  }

  const said = run.stdout.trim();
  const version = said.split('+')[0] ?? '';

  const core = version.replace(/-.*$/, '');
  const accepted = options.canary === true ? isVersion(core) : isVersion(version);

  if (run.status !== 0 || !accepted) {
    throw new CLIError(
      `${escapeControls(exec)} did not report a release version (it said "${escapeControls(said.slice(0, 80))}"), so there is no telling whether it can keep a binary from reading its working directory, nor a published digest to check the runtime it would embed for another platform against.\n  Use a release of Bun, with --runtime bun@<version>.`
    );
  }

  // before anything is fetched: a Bun that cannot embed a runtime it was handed
  // would only be found out after the download, by `assertEmbedded()`. And the same
  // floor is what makes the binary's own flags mean anything (SIG-1387): a Bun below it
  // takes `--no-compile-autoload-dotenv` and the rest, ignores them, and writes a binary
  // that reads `.env` and runs `bunfig.toml`'s `preload` from wherever it is run
  if (
    compare(core, BUN_AUTOLOAD_OFF_FROM) < 0 ||
    (core !== version && core === BUN_AUTOLOAD_OFF_FROM)
  ) {
    throw new CLIError(
      `${escapeControls(exec)} is Bun ${escapeControls(version)}, which takes the flags that keep a compiled binary from reading a .env, a bunfig.toml (whose preload runs code), a tsconfig.json and a package.json from the directory it is run in, and ignores them, so every binary it wrote would read them.\n  Use ${BUN_AUTOLOAD_OFF_FROM} or newer.`
    );
  }

  return version;
}

/**
 * Whether a Bun release can compile a bundle to bytecode, which `sigil package` asks of
 * every Bun binary it writes (SIG-1388).
 *
 * A prerelease is held to a version past the floor rather than to it, as `bunVersion()` holds
 * one to its own: a canary of 1.4.1 is older than the release.
 *
 * @param version - The bundler's release, which a canary spells with a suffix.
 * @returns Whether it is `BUN_BYTECODE_FROM` or newer.
 */
export function canBytecode(version: string | undefined): boolean {
  if (version === undefined) {
    return false;
  }

  const core = version.replace(/-.*$/, '');
  const diff = compare(core, BUN_BYTECODE_FROM);

  return diff > 0 || (diff === 0 && core === version);
}

/**
 * Refuses a Bun that cannot compile ahead of time (SIG-1389).
 *
 * Asked of a version rather than of a `bun`, so that it can be asked twice: of a **pinned** version
 * before anything is downloaded -- `--runtime bun@1.4.4 --aot` should not fetch 90 MB to say no --
 * and of the executable that was resolved, whose version is the only thing that says what an unpinned
 * `bun` on `PATH` is. A Bun below `BUN_AOT_FROM` is refused and not left to fail, because it does
 * not: 1.4.5 accepts `--aot`, ignores it, and writes a JIT binary with exit 0.
 *
 * A version nobody could read is refused too, with a message rather than the `TypeError` reading
 * it would raise: `bunVersion()` throws before it can return one, so `sigil package` never gets
 * here without a version, but the type says it can and the refusal costs nothing.
 *
 * @param version - A Bun release, or undefined when it is not known.
 * @param what - What is being refused, for the message: the executable, or the pinned version.
 * @throws If `version` predates AOT, or is not known.
 */
export function assertAotVersion(version: string | undefined, what = `Bun ${version}`): void {
  if (version === undefined) {
    throw new CLIError(
      `"aot" needs Bun ${BUN_AOT_FROM} or newer, and the version of ${escapeControls(what)} could not be read, so there is no telling whether it compiles ahead of time or ignores --aot and writes an ordinary binary.\n  Use --runtime bun@${BUN_AOT_FROM} or newer, or drop "aot".`
    );
  }

  // a prerelease is held to a version past the floor rather than to it, as `canBytecode()` holds
  // one: a canary of 1.5.0 is older than the release
  const core = version.replace(/-.*$/, '');
  const diff = compare(core, BUN_AOT_FROM);

  if (diff < 0 || (diff === 0 && core !== version)) {
    throw new CLIError(
      `"aot" needs Bun ${BUN_AOT_FROM} or newer, and ${escapeControls(what)} is older: an older Bun accepts --aot, ignores it and writes an ordinary binary that runs on the JIT, with nothing said.\n  Use --runtime bun@${BUN_AOT_FROM} or newer, or drop "aot".`
    );
  }
}

/**
 * The runtime to embed for a Bun target that is not this machine's, verified.
 *
 * `bun build --compile --target=bun-<other>` fetches that target's runtime
 * itself and embeds it, by rules sigil does not control and cannot see -- so a
 * cross target is compiled through `Bun.build()`'s `compile.executablePath`
 * instead (see `compileBun()`), which embeds the file it is given and fetches
 * nothing. This is what produces that file: the same `@oven/bun-<triple>`
 * package at the **bundler's** version, checked against npm's `dist.integrity`
 * for it by `download()`, kept in sigil's cache beside a record that is
 * re-checked on every use (`distrust()`), and refused on a mismatch.
 *
 * The version is the bundler's own because a bundler writing into a runtime of
 * another version produces a binary that prints Bun's usage text instead of the
 * app, exit 0 -- the reason `resolve()` exists at all.
 *
 * @param version - The bundler's version, from `bunVersion()`, read once by
 *   the caller for every target rather than once per target.
 * @param target - The platform and architecture being built for.
 * @param onFetch - Called before a download starts, so the caller can say so.
 *   `discarded` is why a cached copy was not used, when one was, and `left` is
 *   whether it could not be removed, or `'replaced'` when another build changed it while it was
 *   checked, which is not the entry that was judged: what is there is checked once more
 *   (SIG-1157) and the cached copy is used when it passes, so this is said only when a download follows.
 * @returns The runtime's executable.
 * @throws If the runtime could not be fetched or did not match what npm
 *   publishes for it.
 */
export async function bunTargetRuntime(
  version: string,
  target: Target,
  onFetch?: (version: string, discarded?: string, left?: boolean | 'replaced') => void
): Promise<string> {
  const root = cache(CACHE, TARGETS, bunTriple(target));

  let discarded: Distrusted | undefined;

  if (root) {
    const at = join(cacheDir(root, 'bun', version), executable('bun', target.platform));

    if (existsSync(at)) {
      // before the check, for the reason `resolve()` marks before it
      markUsed(dirname(at));
      discarded = distrustOnce('bun', version, at, target);

      if (discarded === undefined) {
        return at;
      }
    }
  }

  onFetch?.(version, discarded?.why, discarded?.left);

  return download('bun', version, target, discarded?.left === true);
}

/**
 * A runtime a build holds, and how to get it again (SIG-1156).
 *
 * `resolve()` and `bunTargetRuntime()` answer with a path that was checked at that moment, and a
 * build uses it later -- after the bundle, which is seconds. Another build can remove a cache
 * entry in between, so the path is held with what resolves it once more.
 */
export interface Lease {
  /** Resolves the runtime once more, as the build first resolved it. */
  readonly again: () => Promise<string>;
  /** The runtime as a sentence names it: `node 25.6.0`, `bun 1.4.5 for linux-x64`. */
  readonly name: string;
  /** The executable. Replaced when the runtime was fetched again. */
  path: string;
}

/**
 * Whether a path is a runtime in sigil's cache that is no longer there.
 *
 * A runtime from `PATH` or Bun's own cache is not sigil's to speak for, so it is never "gone"
 * here: whatever happens to it is the error its user already got.
 */
function lost(path: string): boolean {
  const root = cache(CACHE);

  return root !== undefined && isInside(root, path) && !existsSync(path);
}

/** The error for a runtime that went again after it was fetched again. */
function removed(lease: Lease): CLIError {
  return new CLIError(
    `The ${escapeControls(lease.name)} runtime was removed from sigil's runtime cache while it was in use: ${escapeControls(lease.path)}.\n  Another build probably removed it, or something cleared the cache. Run this again.`
  );
}

/**
 * Runs a use of cached runtimes, resolving a runtime again once if it is no longer there.
 *
 * The checks `resolve()` made are of the moment it answered; this is for the moment of use. Every
 * lease is looked at before `run`, and a cached one that has gone is resolved again -- which
 * downloads it if nothing is there -- rather than handed to whatever opens the path and fails with
 * a bare `ENOENT`. A runtime that goes **during** `run` is the same case found later: if `run`
 * throws and a lease's path is gone, it is resolved again and `run` is called once more. Once, in
 * total **for one call**, which is one use -- a compile of one target -- and not a build: the budget
 * is shared by every lease the call holds, so a lease that goes after another was fetched again is
 * reported as removed without having been fetched again itself. A second loss is a `CLIError` naming the runtime and saying the entry was removed while in
 * use, because a build that cannot hold on to its runtime across two fetches is losing it to
 * something that will do it again, and a loop would only make that slower.
 *
 * `run` is synchronous, as the compile is, and must read `lease.path` when it runs, since that is
 * what is replaced.
 *
 * @param leases - The runtimes `run` uses.
 * @param run - The use. Any throw that is not a lost runtime is rethrown as it was.
 * @returns What `run` returned.
 * @throws A `CLIError` when a runtime was lost twice, or whatever `run` threw.
 */
export async function holding<T>(leases: readonly Lease[], run: () => T): Promise<T> {
  let spare = true;

  // every look that finds a lease gone spends the call's one refetch, the look after a failed use
  // as much as the one before the first: counting only the second let a run that failed with its
  // entry gone, and found it back before the next look, be run again with no limit
  const refetch = async (gone: readonly Lease[]): Promise<void> => {
    if (!spare) {
      throw removed(gone[0] as Lease);
    }

    spare = false;

    for (const lease of gone) {
      lease.path = await lease.again();

      // the answer was verified when it was given, and is checked once more here: a second loss
      // before the next use is the one this error is for
      if (lost(lease.path)) {
        throw removed(lease);
      }
    }
  };

  const before = leases.filter((lease) => lost(lease.path));

  if (before.length > 0) {
    await refetch(before);
  }

  for (;;) {
    try {
      return run();
    } catch (error) {
      const gone = leases.filter((lease) => lost(lease.path));

      // not this: a failure of the use itself, which is the caller's to report as it always was
      if (gone.length === 0) {
        throw error;
      }

      await refetch(gone);
    }
  }
}

/**
 * Fetches a runtime into sigil's own cache and returns its executable.
 *
 * Extracted with `tar`, which is not a dependency on any platform this
 * supports: macOS and Linux ship it, and Windows 10 and newer ship bsdtar as
 * `tar.exe`. What it must **not** be handed is a `.zip` on Linux, where `tar`
 * is GNU tar and cannot read one -- which is why Bun comes from npm as a
 * `.tgz` rather than from GitHub as a `.zip`. Node's Windows archive is a zip,
 * and that is the one platform whose `tar` is bsdtar and reads it.
 *
 * The extraction goes to a sibling directory of its own, and what is verified
 * is **moved into place** -- the record, then the executable, as two renames --
 * so a download that dies half way leaves no directory that looks like a cached
 * runtime. Two builds fetching the same version race on those renames: each
 * rename is atomic, and the loser's record and executable are byte-identical to
 * the winner's -- both hashed the same verified archive -- and replace them. Where
 * a rename over a running executable is refused (Windows, while another build is
 * running that very file), the entry already there is used if `distrustOnce()`
 * accepts it, including on the second look a `'replaced'` gets (SIG-1185).
 *
 * A directory an interrupted run left behind is removed once it is an hour old
 * (`sweep()`), because Ctrl-C ends the process without running a `finally`. A
 * live download touches its directory far more often than that, so only one
 * suspended for an hour or more can lose its directory -- and it then fails
 * having cached nothing. The same sweep removes a runtime no build has used for thirty days, by the
 * marker each use touches (`USED`).
 *
 * Nothing is extracted until the archive has hashed to the digest its own origin
 * publishes (`originDigest()`), and what lands in the cache carries a record of
 * what it was verified as, which `distrust()` re-checks on every later use.
 *
 * @param runtime - Which runtime.
 * @param version - The version, without a leading `v`.
 * @param target - The platform the runtime is for, when it is not the host's:
 *   a Bun cross target's runtime is fetched, checked and cached by exactly the
 *   same steps, under a directory of its own so that it is never offered as a
 *   bundler this machine could run.
 * @param held - Whether this build was just refused the removal of this entry (SIG-1161), so
 *   that the removal in the rename `catch` is tried once and not retried: what refused it a
 *   moment ago is, by the look of it, still there.
 * @returns The executable.
 * @throws If the download, the verification or the extraction failed.
 */
async function download(
  runtime: Runtime,
  version: string,
  target?: Target,
  held = false
): Promise<string> {
  const root = target ? cache(CACHE, TARGETS, bunTriple(target)) : cache(CACHE, runtime);

  if (!root) {
    throw new CLIError(
      target
        ? `Cannot work out where to cache the ${runtime} ${version} runtime for ${bunTriple(target)}: there is no XDG cache directory.`
        : `Cannot work out where to cache a runtime: no XDG cache directory, and ${runtime} ${version} is not installed.`
    );
  }

  const into = cacheDir(root, runtime, version);
  const binary = join(into, executable(runtime, target?.platform));

  // a directory nothing else has ever used. It was `.partial-<pid>`, which a
  // process killed mid-extraction leaves behind and a later one with the same
  // pid -- ordinary in a container over a persisted cache -- reuses without
  // emptying: `findBinary()` then picked a stale executable over the one from
  // the verified archive, and it was hashed into the record as verified. It
  // also had two `resolve()` calls in one process sharing one directory
  sweep(root);
  sweepTargets(root);
  sweepHosts(root);
  const partial = scratch(runtime, version, root, `${into}.partial-`);

  try {
    const url = downloadUrl(runtime, version, target);

    // the origin's own digest first, so a version it does not list costs a few
    // hundred bytes rather than an archive
    const expected = await originDigest(runtime, version, url);
    const archive = join(partial, runtime === 'node' ? 'node.tar.gz' : 'bun.tgz');
    const bytes = await get(runtime, version, url, 'bytes');

    // before the bytes are written, let alone extracted: `tar` parses what it is
    // handed, and nothing here has decided yet that it should
    const actual = digestOf(bytes, expected.algorithm);
    if (actual !== expected.hex) {
      throw new CLIError(
        `Refusing ${runtime} ${version}: ${basename(redactUrl(url))} does not match the ${expected.algorithm} digest ${redactUrl(expected.source)} publishes for it.\n  expected ${expected.algorithm}:${expected.hex}\n  got      ${expected.algorithm}:${actual}\n  Nothing was extracted or run, and nothing was cached. Try again; if this repeats, something between here and the origin is serving a different file.`
      );
    }

    writeFileSync(archive, bytes);

    // by its path, so that a `tar` in the project being packaged is not the one run
    const program =
      process.platform === 'win32'
        ? system32('tar.exe')
        : (whichSync('tar', { excludeCwd: true }) ?? '/usr/bin/tar');
    const tar = spawnSync(program, ['-xf', archive, '-C', partial], {
      encoding: 'utf-8',
      timeout: TIMEOUT,
    });

    if (tar.status !== 0) {
      throw new CLIError(
        `Could not extract ${runtime} ${version}:\n${said({ stderr: (tar.stderr || tar.error?.message || `tar exited ${tar.status}`).trim() })}`
      );
    }

    const candidates = findBinaries(partial, executable(runtime, target?.platform));
    if (candidates.length === 0) {
      throw new CLIError(
        `Downloaded ${runtime} ${version} but found no ${basename(binary)} in it.`
      );
    }

    // one, because the one that is hashed into the record is the one that runs,
    // and choosing among several is a choice nobody verified. Every real
    // archive has exactly one: node's `bin/node` or `node.exe`, bun's
    // `package/bin/bun`
    if (candidates.length > 1) {
      throw new CLIError(
        `Downloaded ${runtime} ${version} but its archive holds ${candidates.length} files named ${basename(binary)}, so there is no telling which is the runtime. Nothing was cached.`
      );
    }

    const found = candidates[0]!;

    // the record goes down **before** the binary, because the binary's presence
    // is what makes a cache entry visible to `local()`: a binary with no record
    // is an entry `distrust()` discards, so a second build looking at the
    // directory between the two writes would throw away a download in progress.
    // The order's one cost is the window the other way, and the whole timeline
    // is under "A download writes the record before the executable" in AGENTS.md
    const record: Record<string, string> = {
      archive: `${expected.algorithm}:${expected.hex}`,
      binary: `sha256:${hashFile(found)}`,
      file: basename(url),
      runtime,
      source: expected.source,
      version,
      // what a cross target's entry is for, so an entry copied into another
      // triple's directory is not taken for that one's
      ...(target ? { target: bunTriple(target) } : {}),
    };

    // written beside and renamed in rather than written in place: a write in
    // place truncates first, and a build reading the record in that window
    // would take a good entry for a bad one and remove it. Both renames retry
    // what Windows refuses as busy (SIG-723): a scanner holding the target for
    // a moment must not throw away a download that has already been verified.
    // A function because it is run again (SIG-1133): the directory is made
    // here, and the record is written from the scratch directory each time
    const text = `${JSON.stringify(record, null, 2)}\n`;
    const lay = (): void => {
      mkdirSync(into, { recursive: true });
      markUsed(into);
      writeFileSync(join(partial, RECORD), text);
      renameWithRetrySync(join(partial, RECORD), join(into, RECORD));
    };

    // executable before it is visible, so nothing that finds it can find it
    // short of its mode. The rename keeps the mode
    chmodSync(found, 0o755);

    let again = false;

    // the record and then the executable, as one step that is run again once if the entry
    // was removed under it (SIG-1133, SIG-1159): another build found the leftover executable
    // under this record, took it for a tampered one, or a sweep took the directory, and removed
    // it, record and all. `found` is still ours, so put the record down again and the
    // executable after it, once -- whichever of the two met the removal, since the first
    // `lay()` can lose the directory between its `mkdir` and its rename just as the executable's
    // rename can. Not when it is `found` that is gone, which is a swept scratch directory and
    // ends as it did
    const place = (): void => {
      try {
        lay();
        renameWithRetrySync(found, binary);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || !existsSync(found)) {
          throw error;
        }

        again = true;
        lay();
        renameWithRetrySync(found, binary);
      }
    };

    try {
      place();
    } catch (error) {
      // Windows refuses to replace an executable another build is running. That
      // build put the same verified bytes there, so what is there is used if it
      // still answers to the record. A `'replaced'` is looked at once more
      // (SIG-1185, the same second look `resolve()` gets): the entry that was
      // judged is gone, and what is there now is used when that look passes.
      // Otherwise its removal is attempted (unless another build changed it
      // meanwhile, SIG-1148), and this fails with the rename's own error, whether
      // or not the removal worked (SIG-1129)
      if (
        existsSync(binary) &&
        distrustOnce(runtime, version, binary, target, !held) === undefined
      ) {
        return binary;
      }

      const code = (error as NodeJS.ErrnoException).code;

      // two `ENOENT`s are a removal twice only if what is at the entry path is what a removal
      // leaves: nothing, or a directory a third build made. A link there is not (SIG-1184). A file
      // or a link to a file makes `mkdir` answer `EEXIST`, a link to itself answers `ELOOP`, and a
      // link whose target runs through a file answers `ENOTDIR`, before a second `ENOENT` can be
      // asked about, and those are the same situation (SIG-1191)
      if (
        code === 'EEXIST' ||
        code === 'ELOOP' ||
        code === 'ENOTDIR' ||
        (again && code === 'ENOENT')
      ) {
        const left = leftBy(into);

        if (left) {
          throw new CLIError(
            `Could not cache ${runtime} ${version}: ${escapeControls(into)} is ${left}, and the cache entry has to be a directory there.\n  Nothing unverified was used and nothing was cached. Remove it (${removeHint(into)}) and run it again.`
          );
        }
      }

      if (again && code === 'ENOENT') {
        throw new CLIError(
          `Could not cache ${runtime} ${version}: another build removed its cache entry twice while this one was filling it.\n  Nothing unverified was used. Run it again.`
        );
      }

      throw error;
    }

    return binary;
  } finally {
    // never over the error the download is failing with, nor over a runtime that was verified and
    // cached (SIG-1125): what is left is a `.partial-*` directory, which `sweep()` removes once it is
    // an hour old, at the next download into this cache
    removeScratch(partial);
  }
}

/**
 * What is at a cache entry's path that no removal leaves behind, as the words that finish
 * "<path> is ...", or `undefined` when it is what a removal leaves (SIG-1184, SIG-1191).
 *
 * Asked when `mkdir` failed in a way that is not another build's removal: a second `ENOENT`
 * (a dangling link makes `mkdir` answer that every time, SIG-1184), an `EEXIST` (a file, or a
 * link `mkdir` followed to a file), an `ELOOP` (a link to itself) or an `ENOTDIR` (a link `mkdir`
 * followed through a file, SIG-1191). `lstat`, so a link is seen and not followed. A removal leaves
 * nothing, or a directory a third build made since, so those are the answers it is not. The read is
 * itself racy against a third build, and that is accepted: the answer is a message, and nothing
 * unverified is used either way.
 *
 * @param path - The entry's directory.
 * @returns A description of what is there, escaped, or `undefined`.
 */
function leftBy(path: string): string | undefined {
  try {
    const found = lstatSync(path);

    if (found.isSymbolicLink()) {
      let target = '';

      try {
        target = ` to ${escapeControls(readlinkSync(path))}`;
      } catch {
        // a link that cannot be read is still a link
      }

      return `a link${target}`;
    }

    // a directory is what a removal leaves. anything else `mkdir` refused is in the way
    if (!found.isDirectory()) {
      return 'a file';
    }

    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * How to remove what `leftBy()` found, as a command the shell reads back as this path (SIG-1192).
 *
 * On POSIX the path goes through `word()`, so `$`, a backtick and `"` stay part of the path, and a
 * path that is one plain word stays bare. On Windows it goes through `windowsWord()`: double quotes,
 * which `cmd.exe` and PowerShell both read, unless the path holds `$`, a backtick or a
 * typographic double quote (U+201C, U+201D, U+201E). That path is a PowerShell single-quoted
 * string, and `cmd.exe` reads the quotes as characters of the name. A double-quoted path
 * holding `%NAME%` for a variable that is set is right in PowerShell only: `cmd.exe` expands
 * `%NAME%` inside the quotes.
 * `escapeControls()` runs after either quoter, so a control character in the path is still not a
 * sequence on the terminal. The Windows commands are `rmdir` and `del`, which PowerShell runs as
 * `Remove-Item`.
 *
 * Exported so a test can hand it a `C:\` path. Reaching the hint through `resolve()` means a
 * download, and on POSIX that path is not one the cache can hold.
 *
 * @param path - The cache entry's path.
 * @returns The command, or on Windows the two commands, with the path quoted for that shell.
 */
export function removeHint(path: string): string {
  const quoted = escapeControls(process.platform === 'win32' ? windowsWord(path) : word(path));

  return process.platform === 'win32'
    ? `rmdir ${quoted}, or del ${quoted} for a file`
    : `rm ${quoted}`;
}

/**
 * Makes the directory a download works in, beside where the entry will go, and makes the cache
 * directory that holds it if it is not there (SIG-1183).
 *
 * The cache directory is made here rather than earlier because a `bun-targets/<triple>` that has
 * been empty for thirty days is removed by `sweepTargets()` -- by any build's, not only the one
 * downloading into it -- and a build that made it first could find it gone again by the time it
 * made what goes inside, with an `ENOENT` for a directory it had just made. So the directory is
 * made as late as it can be, after both sweeps, and when the make inside it still finds it gone
 * the directory is made again and the make is retried **once**. The directory just made is new, so
 * a sweep that reads it afresh would not take it for dormant; a second loss is a third build that
 * had read the old directory's age before the first removal, and is an error that says so rather
 * than a loop. Nothing unverified is used either way: what is retried is the
 * creation of an empty directory. A make that answers `EPERM` on Windows while the other build's
 * removal is still in progress is waited out first, by `whileBeingRemoved()` (SIG-1197). The make
 * of the cache directory is inside the same retry as the make inside it: a recursive `mkdir` is
 * not atomic, so it can answer `ENOENT` for a directory removed while it was looking at it, which
 * is the same loss and gets the same one retry (SIG-1197).
 *
 * @param runtime - Which runtime, for the message.
 * @param version - The version, for the message.
 * @param root - The cache directory the entry goes into.
 * @param prefix - The scratch directory's name, without the random part.
 * @returns The scratch directory, which exists.
 * @throws If the cache directory was removed twice while it was being filled.
 */
function scratch(runtime: Runtime, version: string, root: string, prefix: string): string {
  const make = (): string => {
    whileBeingRemoved(() => mkdirSync(root, { recursive: true }));

    return whileBeingRemoved(() => mkdtempSync(prefix));
  };

  try {
    return make();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }

  try {
    return make();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }

    throw new CLIError(
      `Could not cache ${runtime} ${version}: another build removed its cache directory twice while this one was making it.\n  Nothing was downloaded. Run it again.`
    );
  }
}

/**
 * How long `whileBeingRemoved()` waits before each retry, in milliseconds. Its length is the
 * number of retries and its sum, 310, is the bound.
 */
const REMOVAL_BACKOFF_MS: readonly number[] = [10, 20, 40, 80, 160];

/**
 * Makes something inside a directory another build may be removing, and tries again for as long as
 * Windows says the removal is in progress (SIG-1197).
 *
 * A directory whose removal has finished answers `ENOENT` to a make inside it, which `scratch()`
 * handles by making the directory again. While the removal is **in progress** -- the remover has
 * asked for it and not yet closed its handle -- Windows answers `EPERM` to the make instead, to
 * the make of the directory itself as well, and the answer is gone once the handle is closed. Two
 * processes in a tight loop, one making and removing a directory and the other making inside it,
 * got it on 0.4 to 3.7 percent of the makes on node 22, 24 and 26; see `packages/cli/AGENTS.md`. Only `EPERM`
 * and only on `win32`, read per call so the half that runs there can be tested elsewhere: on
 * every other platform `EPERM` is a permission the user lacks, which waiting does not change. On
 * Windows it can be that too, and then it costs the 310 ms before the same error is thrown.
 *
 * @param make - The make, which may be called again.
 * @returns What `make` returned.
 * @throws What `make` raised on its last attempt, as Node said it.
 */
function whileBeingRemoved<T>(make: () => T): T {
  for (let attempt = 0; ; attempt++) {
    try {
      return make();
    } catch (error) {
      const wait = REMOVAL_BACKOFF_MS[attempt];

      if (
        wait === undefined ||
        process.platform !== 'win32' ||
        (error as NodeJS.ErrnoException).code !== 'EPERM'
      ) {
        throw error;
      }

      sleepSync(wait);
    }
  }
}

/** What a download is checked against, and who said so. */
interface Digest {
  /** The hash function the origin publishes the digest in. */
  readonly algorithm: 'sha256' | 'sha512';
  /** The digest, as lower case hex whatever the origin spelled it as. */
  readonly hex: string;
  /** The origin's document it came from, for the message. */
  readonly source: string;
}

/** The file beside a cached executable that says what it was verified as. */
const RECORD = 'sigil-verified.json';

/**
 * Fetches a URL a runtime is verified through, and refuses to follow a redirect.
 *
 * `redirect: 'error'` because neither host redirects for any of these URLs --
 * probed with `curl -sI` for Node's archive and `SHASUMS256.txt` and for npm's
 * tarball and version document, all `200` with no `Location` -- so a redirect
 * is not a thing that happens, and the place it would be an event is the place
 * that would hand the digest or the bytes to a host nobody named. A host that
 * starts redirecting fails loudly here, which is the right response to finding
 * out.
 *
 * @param runtime - Which runtime, for the message.
 * @param version - The version, for the message.
 * @param url - What to read.
 * @param as - How to return the body: `bytes` as a `Buffer`, `text` as a string,
 *   or `json` as the parsed value.
 * @returns The body, read in full, in the form `as` asked for.
 * @throws If it could not be fetched or read in time, did not answer `200`, or
 *   was asked for as `json` and is not.
 */
async function get(runtime: Runtime, version: string, url: string, as: 'bytes'): Promise<Buffer>;
async function get(runtime: Runtime, version: string, url: string, as: 'text'): Promise<string>;
async function get(runtime: Runtime, version: string, url: string, as: 'json'): Promise<unknown>;
async function get(
  runtime: Runtime,
  version: string,
  url: string,
  as: 'bytes' | 'json' | 'text'
): Promise<Buffer | string | unknown> {
  let response: Response;

  try {
    response = await timedFetch(url, { redirect: 'error', timeout: TIMEOUT });
  } catch (error) {
    throw failed(runtime, version, url, error, 'could not be fetched');
  }

  if (!response.ok) {
    throw new CLIError(
      `Could not download ${runtime} ${version}: ${redactUrl(url)} answered ${response.status}.\n  Check the version exists, and pin one that does with --runtime ${runtime}@<version>. "sigil package" at a terminal, with neither --runtime nor "package.runtime" in sigil.json, offers the newest of each line.`
    );
  }

  // read here, inside the same translation: the archive is tens of megabytes
  // and so the read most likely to fail, and a reset mid-body is a bare
  // `terminated` and a timeout one is `The operation was aborted`
  let body: Buffer | string;

  try {
    body = as === 'bytes' ? Buffer.from(await response.arrayBuffer()) : await response.text();
  } catch (error) {
    throw failed(runtime, version, url, error, 'was cut off while it was being read');
  }

  if (as !== 'json') {
    return body;
  }

  try {
    return JSON.parse(body as string) as unknown;
  } catch {
    throw new CLIError(
      `Could not download ${runtime} ${version}: ${redactUrl(url)} did not answer with JSON, so there is nothing to check the download against. Something between here and the origin may be answering in its place, such as a sign-in page.\n  Nothing was downloaded, extracted or run.`
    );
  }
}

/**
 * The error for a request or a read that failed, saying why.
 *
 * undici reports every failure as `fetch failed` and keeps the reason in
 * `cause`, which nothing downstream renders. The reason is not always a
 * message: a refused connection on a host with both an IPv4 and an IPv6 address
 * is an `AggregateError` whose message is empty, with the answer in `code` and
 * `errors`. And it is text from the network, so it is escaped.
 *
 * @param runtime - Which runtime.
 * @param version - The version.
 * @param url - What was being read.
 * @param error - What was thrown.
 * @param what - What happened to the URL, as a clause for the sentence.
 * @returns The error to throw.
 */
function failed(
  runtime: Runtime,
  version: string,
  url: string,
  error: unknown,
  what: string
): Error {
  const why = (error instanceof Error && error.cause instanceof Error ? error.cause : error) as {
    code?: unknown;
    errors?: unknown;
    message?: unknown;
  };
  const inner = Array.isArray(why?.errors)
    ? why.errors
        .map((one: { message?: unknown }) => String(one?.message ?? one))
        .filter(Boolean)
        .join('; ')
    : '';
  const reason = escapeControls(
    String(
      (typeof why?.message === 'string' && why.message) ||
        (typeof why?.code === 'string' && why.code) ||
        inner ||
        String(why)
    )
  );

  // undici's own text, the same on node 22, 24 and 26; a host name that happens
  // to contain the word is not a redirect
  if (why?.message === 'unexpected redirect') {
    return new CLIError(
      `Refusing ${runtime} ${version}: ${redactUrl(url)} answered with a redirect, which is not followed -- these origins serve these files directly, so a redirect means something between here and them is answering instead.\n  Nothing was downloaded, extracted or run.`,
      { cause: error }
    );
  }

  return new CLIError(
    `Could not download ${runtime} ${version}: ${redactUrl(url)} ${what} (${reason}).\n  A runtime is verified against its origin when it is fetched, so a fetch needs the network; one already cached and verified does not. Check the connection and try again.`,
    { cause: error }
  );
}

/**
 * The digest the runtime's own origin publishes for the archive at `url`.
 *
 * Same origin as the archive, and that is the whole of what this can promise: a
 * CDN, a mirror or a proxy that serves a modified archive is caught, and a
 * compromise of the origin itself -- nodejs.org, or the npm registry -- is not,
 * because it can change the digest along with the file. No signature is
 * checked and no table of digests is shipped, so that any `--runtime
 * node@x.y.z` that exists keeps working.
 *
 * - **Node** publishes `SHASUMS256.txt` beside the release, one `sha256  name`
 *   line per file.
 * - **Bun** is downloaded as npm's `@oven/bun-<triple>` tarball (see
 *   `downloadUrl()`), so the digest is the `dist.integrity` of that version of
 *   that package -- sha512 in SRI form -- read from the registry's per-version
 *   document rather than the full packument, which is megabytes.
 *
 * @param runtime - Which runtime.
 * @param version - The version.
 * @param url - The archive's URL.
 * @returns What the archive has to hash to.
 * @throws If the document could not be read or says nothing usable about the file.
 */
async function originDigest(runtime: Runtime, version: string, url: string): Promise<Digest> {
  const file = basename(url);
  // what the messages say, which is `file` unless the address carries a query
  const shown = basename(redactUrl(url));

  if (runtime === 'node') {
    const sums = `${url.slice(0, url.lastIndexOf('/'))}/SHASUMS256.txt`;
    const text = await get(runtime, version, sums, 'text');
    const found = new Set<string>();

    for (const line of text.split('\n')) {
      const match = /^([0-9a-fA-F]{64}) [ *](.+?)\s*$/.exec(line);

      if (match?.[2] === file) {
        found.add(match[1]!.toLowerCase());
      }
    }

    if (found.size !== 1) {
      throw new CLIError(
        `Refusing ${runtime} ${version}: ${redactUrl(sums)} ${found.size ? `lists ${shown} with ${found.size} different digests` : `has no line for ${shown}`}, so there is nothing to check the download against.\n  Nothing was downloaded, extracted or run.`
      );
    }

    return { algorithm: 'sha256', hex: [...found][0]!, source: sums };
  }

  const triple = url.slice(url.indexOf('/@oven/') + 7).split('/')[0]!;
  const doc = `https://registry.npmjs.org/@oven%2f${triple}/${version}`;
  const meta = (await get(runtime, version, doc, 'json')) as {
    dist?: { integrity?: unknown };
  } | null;
  const integrity = typeof meta?.dist?.integrity === 'string' ? meta.dist.integrity : '';
  // sha512 only, which is all npm has ever published for this and all this has
  // ever accepted: the shared reader would take a weaker one if it were offered
  const digest = parseIntegrity(integrity, ['sha512']);

  if (!digest) {
    throw new CLIError(
      `Refusing ${runtime} ${version}: ${redactUrl(doc)} publishes no sha512 integrity for ${shown}, so there is nothing to check the download against.\n  Nothing was downloaded, extracted or run.`
    );
  }

  return { algorithm: 'sha512', hex: digest.hex, source: doc };
}

/** The sha256 of a file, as hex. */
function hashFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Whether an executable is under sigil's own runtime cache, as opposed to `PATH` or Bun's. */
function isOwn(runtime: Runtime, path: string): boolean {
  const root = cache(CACHE, runtime);

  return root !== undefined && isInside(root, path);
}

/** Why a cached runtime failed its check, and whether removing its entry threw. */
interface Distrusted {
  /**
   * Whether this removal threw -- or `'replaced'`, when another build changed the entry while it
   * was being checked (SIG-1148), which is not the entry that failed. Nothing was removed on that
   * account; what `distrustOnce()` does with what is there afterwards is its own. A removal that
   * threw leaves the entry on disk and unused. One that did not is not reported as left behind
   * when another build has already put the path back (SIG-1195).
   */
  readonly left: boolean | 'replaced';
  /** What was wrong with it, as a clause for a sentence. */
  readonly why: string;
}

/**
 * Whether a runtime in sigil's cache is still the one that was verified, and if
 * it is not, why -- having tried to remove it.
 *
 * A cached runtime is the thing every binary built afterwards embeds, so it is
 * not trusted for being there. It is re-hashed on every use against the sha256
 * of the executable that was written beside it when the archive passed
 * `originDigest()`. A missing or unreadable record, or a digest that does not
 * match, discards the whole entry, and the caller fetches again -- which is also
 * what happens, once, to an entry written before this existed.
 *
 * The limit, stated rather than implied: the record is not signed, and it lives
 * in the directory it protects. It catches a binary that changed under it -- a
 * corrupted write, another tool, a swap that did not know to touch the record --
 * and **not** anyone who can write that directory, who can write the record
 * too. That is the same trust the user's own cache directory already carries.
 *
 * **A removal that fails changes nothing about the answer (SIG-1129).** The entry failed its
 * check, so it is not usable whether or not it could be taken away, and that is what is
 * returned, with `left` saying which. It never throws: two callers have an error of their
 * own to deliver (`download()`'s rename `catch` is one), and a removal's own `EBUSY` over a
 * path would replace it. Nothing can use what is left, because every use of a cached runtime
 * -- `resolve()`, `bunTargetRuntime()` and the rename `catch` -- asks here first and is
 * told the same again, and a download renames over the entry, record first, so what is left
 * is checked against the new record and is used only if it is the verified bytes.
 *
 * **An entry another build changed while it was hashed is left alone (SIG-1148).** The record and
 * the executable are observed before the hash and again before a removal, and an entry that is
 * not what was judged -- a record or an executable renamed in, or the whole entry gone -- is
 * not removed on that judgment and not judged again by it: another build owns it now, so what was read describes
 * nothing that is there (`distrustOnce()` looks at what is there, once). The answer is still "not usable", with `left` of `'replaced'`, and the
 * caller downloads, or finds the new one verified by the next check. This narrows the window
 * to the time between that second observation and the removal; it does not close it.
 *
 * @param runtime - Which runtime.
 * @param version - The version.
 * @param path - The cached executable.
 * @param target - The platform it is for, when it is a cross target's.
 * @param retry - `false` to try the removal once and not retry it (SIG-1161).
 * @returns `undefined` when it may be used; otherwise what was wrong with it, and whether
 *   removing it threw.
 */
function distrust(
  runtime: Runtime,
  version: string,
  path: string,
  target?: Target,
  retry = true
): Distrusted | undefined {
  let why = 'has no verification record';
  const before = observe(path);

  try {
    let text: string | undefined;

    try {
      text = readFileSync(join(dirname(path), RECORD), 'utf-8');
    } catch (error) {
      // absent is `has no record`; present and unreadable is a different thing
      // to be told
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        why = 'has no readable verification record';
      }
    }

    if (text !== undefined) {
      why = 'has no readable verification record';

      const record = JSON.parse(text) as {
        binary?: unknown;
        runtime?: unknown;
        target?: unknown;
        version?: unknown;
      } | null;

      if (record !== null && typeof record === 'object') {
        why = 'no longer matches its verification record';

        if (
          record.runtime === runtime &&
          record.version === version &&
          record.target === (target ? bunTriple(target) : undefined) &&
          record.binary === `sha256:${hashFile(path)}`
        ) {
          return undefined;
        }
      }
    }
  } catch {
    // a record that does not parse, or an executable that cannot be read: `why`
    // says which of them it was as far as it can be known
  }

  if (observe(path) !== before) {
    return { left: 'replaced', why: 'was changed by another build while it was being checked' };
  }

  const entry = dirname(path);

  // the removal's own answer, not a look afterwards: another build can recreate the entry
  // between the two, and that path is not one this removal failed to take (SIG-1195)
  return { left: removeScratch(entry, { retry }), why };
}

/**
 * `distrust()`, and one more look at an entry another build replaced while it was being checked
 * (SIG-1157).
 *
 * `'replaced'` says the entry that was judged is gone, not that what is there now is bad: another
 * build put it there, and it is very likely the runtime that build has just verified. So it is
 * checked against its own record by the same `distrust()` -- the same record, the same hash, and a
 * removal if it fails -- and used if it passes, which saves the download the first answer would
 * have started. **Once**: a second `'replaced'` is another build at work again, and chasing it is
 * a loop with no end, so the caller downloads as it did before. The rename `catch` in `download()`
 * asks too (SIG-1185): it uses only whether the answer is `undefined`, and fails with the rename's
 * own error where the other two callers download.
 *
 * What the caller is told when it does download is the **first** answer, which is the true one:
 * the entry it judged was changed by another build. The second check is only a reason it did not
 * download, and it has nothing to say when it did -- **except one thing (SIG-1187)**: when the
 * second look's own removal was refused (`left: true`, SIG-1129), its answer is returned instead,
 * so the note says the entry "could not be removed, so it was not used" with the second look's
 * `why`. A second look that removed the entry, or found it replaced again, says nothing more
 * than the first answer did. Nothing unverified is used either way: every use checks again.
 *
 * @param runtime - Which runtime.
 * @param version - The version.
 * @param path - The cached executable.
 * @param target - The platform it is for, when it is a cross target's.
 * @param retry - `false` to try each removal once and not retry it (SIG-1161).
 * @returns `undefined` when it may be used, whether at once or on the second look; otherwise
 *   what `distrust()` first said, or what the second look said when it could not remove the entry.
 */
function distrustOnce(
  runtime: Runtime,
  version: string,
  path: string,
  target?: Target,
  retry = true
): Distrusted | undefined {
  const first = distrust(runtime, version, path, target, retry);

  if (first?.left !== 'replaced') {
    return first;
  }

  const second = distrust(runtime, version, path, target, retry);

  if (second === undefined) {
    return undefined;
  }

  // a refused removal is the one thing the second look knows that the first answer cannot say: the
  // entry it judged is on disk, unused, and the note must not claim a state the build did not
  // reach (SIG-1187). Its own answer is the one told, with its own `why`
  return second.left === true ? second : first;
}

/**
 * What a cache entry's record and executable are right now, as one string to compare with another.
 *
 * Their identity and not only their content, because two builds that fetch one version write
 * byte-identical records and executables: a rename puts a new file there with the same text, which
 * a comparison of text cannot see and a file's identity can: its id and change time, because `tar`
 * restores an executable's modification time and the same archive gives the same size. A file that is
 * not there is the empty string, so appearing and vanishing are changes too. The use marker is not
 * observed -- touching it is not another build's work on the entry, and `resolve()` does it first.
 *
 * @param path - The cached executable, whose entry holds the record.
 * @returns The observation.
 */
function observe(path: string): string {
  const at = (file: string): string => {
    try {
      // bigint: a Windows file id is 64 bits and a double keeps 53, so two files in neighbouring
      // records would compare equal. The change time is what tells two extractions of one archive
      // apart, since `tar` restores the archive's modification time and so does the size
      const { ctimeNs, ino, mtimeNs, size } = statSync(file, { bigint: true });

      return `${ino}:${size}:${mtimeNs}:${ctimeNs}`;
    } catch {
      return '';
    }
  };

  const record = join(dirname(path), RECORD);

  return `${at(record)}|${at(path)}`;
}

/**
 * What `sigil package` says before it fetches a runtime.
 *
 * Where the fetch follows removing a cached copy that failed its check, it says
 * that rather than "not on this machine", which is untrue of it and leaves the
 * next question -- where did it go -- unanswered.
 *
 * @param runtime - Which runtime.
 * @param version - The version.
 * @param discarded - Why a cached copy was not used, when one was.
 * @param target - The platform, when it is a cross target's runtime being
 *   fetched, so the line says which of several it is.
 * @param left - Whether the cached copy could not be removed, which the line says
 *   rather than claiming it was (SIG-1129), or `'replaced'` when another build changed it
 *   while it was checked, which is the answer to the entry it judged (SIG-1148, SIG-1157).
 * @returns The line.
 */
export function fetchNote(
  runtime: Runtime,
  version: string,
  discarded?: string,
  target?: Target,
  left?: boolean | 'replaced'
): string {
  const what = target
    ? `${runtime} ${version} runtime for ${bunTriple(target)}`
    : `${runtime} ${version}`;

  if (discarded && left === 'replaced') {
    return `The cached ${what} ${discarded}, so it was not used. Fetching it again...`;
  }

  if (discarded && left) {
    return `The cached ${what} ${discarded} and could not be removed, so it was not used. Fetching it again...`;
  }

  return discarded
    ? `The cached ${what} ${discarded}, so it was removed. Fetching it again...`
    : `Fetching ${what}, which is not on this machine...`;
}

/** How old a `.partial-*` directory must be before it is taken for an interrupted run's. */
const STALE_PARTIAL = 60 * 60 * 1000;

/**
 * How long a cached runtime may go unused before `sweep()` removes it: thirty days.
 *
 * A rule a user can predict, and long enough that nobody who builds once a month loses a
 * runtime to it. What it costs is a re-download of one version, the next time it is asked for.
 */
const STALE_ENTRY = 30 * 24 * 60 * 60 * 1000;

/**
 * The file in a cache entry whose modification time is when a build last used it (SIG-1134).
 *
 * Recorded by the entry rather than read off the executable's access time, which a `noatime`
 * mount never moves. It is not the verification record: that is renamed into place and read as
 * evidence of what was verified, and a use is not a thing to rewrite it for.
 */
const USED = '.sigil-used';

/**
 * The entries this process tried to mark as used and could not (SIG-1196), which its sweeps leave
 * alone.
 *
 * In a cache shared between users, `utimes` with an explicit time is the file's owner's to do, so
 * a build by another user cannot make its use count: the entry looks as old as its owner's last
 * use. A sweep that then removed it would remove a runtime this very process resolved a moment
 * earlier -- `sigil package` resolves the `bun` it bundles with, then downloads a cross target's
 * runtime, which sweeps `bun/`. What a build is using is what it has just marked, so a mark that
 * failed is the one thing that says "in use" here and the sweep honors it. Per process, since the
 * claim is about this build and the entry's own marker can say nothing more.
 */
const unmarked = new Set<string>();

/**
 * Records that a build is using a cache entry now: one `utimes` of `USED` inside it. A mark that
 * fails is remembered in `unmarked` (SIG-1196), which also takes an entry `sweepUnused()` could not
 * start a clock for: harmless, since the sweep keeps a markerless entry anyway.
 *
 * Best effort and silent, like every step of a sweep: an entry that cannot be marked is only one
 * whose clock does not restart, and a failed mark must never fail the build that is using it. A
 * marker that is not there yet is made, which is how an entry from before this existed starts its
 * thirty days rather than being removed on the first sweep that finds it.
 *
 * @param entry - The cache entry's directory.
 */
function markUsed(entry: string): void {
  const marker = join(entry, USED);

  try {
    const now = new Date();

    // a marker that is a link is not followed (SIG-1182): `utimes` would touch what it points at
    if (lstatSync(marker).isFile()) {
      utimesSync(marker, now, now);
    }

    unmarked.delete(entry);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      try {
        // `wx`, which does not follow a link either: a dangling one is `EEXIST` rather than a new file
        // made where it points
        writeFileSync(marker, '', { flag: 'wx' });
        unmarked.delete(entry);
      } catch {
        // the entry is gone, or cannot be written to
        unmarked.add(entry);
      }
    } else {
      // a mark this process was refused: it is using the entry and cannot say so (SIG-1196)
      unmarked.add(entry);
    }
  }
}

/**
 * Removes what a runtime's cache no longer needs: the scratch directories interrupted runs left,
 * and the runtimes nothing has used for thirty days.
 *
 * Ctrl-C ends node without running a `finally`, and every run has a directory
 * of its own now, so each interrupted one left one for good -- up to a few
 * hundred megabytes of a half-extracted runtime. A live download touches its
 * directory at least every few minutes, since each step is capped by `TIMEOUT`,
 * so only a process suspended for an hour or more -- Ctrl-Z, a sleeping laptop --
 * or a cache on a network file system with a skewed clock can lose its directory;
 * it then fails with `ENOENT` and caches nothing, which is safe.
 *
 * A version directory is removed once it has gone thirty days without a build using it, which is
 * the later of its `USED` marker's modification time and the directory's own -- so an entry
 * somebody is writing into is as recent as that write. An entry with no marker is given one and
 * kept, since it is either from before the marker existed or has just been made. An entry this process
 * was refused a mark for is left alone too (SIG-1196). Best effort and silent, and **per
 * entry**: one that cannot be examined or removed, a dangling symlink or a directory that cannot
 * be deleted, must not stop the rest being tidied.
 *
 * @param root - The runtime's cache directory.
 */
function sweep(root: string): void {
  let entries: string[];

  try {
    entries = readdirSync(root);
  } catch {
    return;
  }

  for (const entry of entries) {
    try {
      const at = join(root, entry);

      if (
        /^\d+\.\d+\.\d+\.partial-/.test(entry) &&
        Date.now() - lstatSync(at).mtimeMs > STALE_PARTIAL
      ) {
        rmSync(at, { force: true, recursive: true });
      } else if (isVersion(entry)) {
        sweepUnused(at);
      }
    } catch {
      // tidying is not the job
    }
  }
}

/**
 * Removes a cache entry whose last use is more than `STALE_ENTRY` ago, or starts its clock.
 *
 * A link is never followed (SIG-1182): a version directory that is a link, or whose marker is one,
 * is left as it is -- not marked, not removed through, not read. A marker that is a dangling link
 * would otherwise have `markUsed()` create its target.
 *
 * An entry this process was refused a mark for is left alone (SIG-1196): it is in use here, and the
 * marker's age is another user's.
 *
 * @param at - The version directory.
 * @throws Whatever the file system throws, for `sweep()`'s per-entry catch.
 */
function sweepUnused(at: string): void {
  // `lstatSync()` at both levels, so a link -- to a directory or to a marker -- is never followed:
  // a marker is written into what is found here and the directory is removed once it is stale
  const own = lstatSync(at);

  if (!own.isDirectory()) {
    return;
  }

  // this process is using it and could not say so: the marker's age is not the entry's (SIG-1196)
  if (unmarked.has(at)) {
    return;
  }

  let used: number;

  try {
    const marker = lstatSync(join(at, USED));

    if (!marker.isFile()) {
      return;
    }

    used = marker.mtimeMs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      markUsed(at);
    }

    return;
  }

  if (Date.now() - Math.max(used, own.mtimeMs) > STALE_ENTRY) {
    rmSync(at, { force: true, recursive: true });
  }
}

/**
 * Sweeps every Bun cross target's directory, so a target nobody builds for any more is tidied too
 * (SIG-1158).
 *
 * A download sweeps the directory it writes into, and a `bun-targets/<triple>` that is no longer
 * downloaded into -- the app stopped targeting it -- would otherwise keep its last runtimes for
 * good. So any download, for the host or for a target, also sweeps the other triples with the same
 * rule, the same best effort and the same silence. The triple that was just swept is skipped, and
 * so is anything in `bun-targets/` that is not a directory. A link to one is followed to where it
 * points (SIG-1200), as a download into it is, so linking a target to another disk is supported;
 * what is below it is not (SIG-1182), and the link itself is never removed as dormant.
 *
 * A triple directory that is empty once it has been swept, and has not changed for thirty days, is
 * removed (SIG-1183), with `rmdirSync()`, which refuses a directory that holds anything. The
 * thirty days are the directory's own modification time, which moves whenever an entry is made or
 * removed in it: so the sweep that empties a triple does not remove it, and only a target nobody has
 * built for a month is removed -- which is the only case where another build could be about to make
 * it. What is left is a build reviving such a target in the microseconds between its `mkdirSync()`
 * and the scratch directory inside it, and `scratch()` makes it again.
 *
 * @param swept - The directory `sweep()` has just been run over, which is not swept again.
 */
function sweepTargets(swept: string): void {
  const root = cache(CACHE, TARGETS);

  if (!root) {
    return;
  }

  let triples: string[];

  try {
    triples = readdirSync(root);
  } catch {
    return;
  }

  for (const triple of triples) {
    const at = join(root, triple);

    try {
      // `statSync()`, so a triple directory that is a link is followed to where it points, as a
      // download into it is (SIG-1200): linking one to another disk is supported. What is below it
      // is still not followed (SIG-1182), and the link itself is never removed as dormant
      if (at !== swept && statSync(at).isDirectory()) {
        sweep(at);

        if (!lstatSync(at).isSymbolicLink()) {
          removeDormant(at);
        }
      }
    } catch {
      // tidying is not the job
    }
  }
}

/**
 * Removes a `bun-targets` triple directory that nothing is in and nothing has changed in for
 * thirty days (SIG-1183).
 *
 * `rmdirSync()` and never `rmSync()`: a directory another build has just put something in is
 * refused, and so is one that is not a directory. The caller does not ask for a triple that is a link
 * (SIG-1200): removing a junction is what `rmdirSync()` does on Windows. Best effort and silent, for the
 * caller's catch.
 *
 * @param at - The triple directory, which `sweep()` has just been run over.
 * @throws Whatever the file system throws, for the caller's per-entry catch.
 */
function removeDormant(at: string): void {
  if (Date.now() - statSync(at).mtimeMs > STALE_ENTRY) {
    rmdirSync(at);
  }
}

/**
 * Sweeps the other host runtime directory, `node/` and `bun/`, so a download of either tidies both
 * (SIG-1181).
 *
 * An app that moves from Node to Bun, or back, downloads into one of the two only and would
 * otherwise keep the other's last runtimes for ever, which is the case `sweepTargets()` closes for
 * the cross targets. Same rule, same best effort, same silence, no setting; the directory that was
 * just swept is skipped, and a link where one belongs is followed to where it points, because a
 * download into it is (SIG-1200).
 *
 * @param swept - The directory `sweep()` has just been run over, which is not swept again.
 */
function sweepHosts(swept: string): void {
  for (const runtime of ['node', 'bun'] as const) {
    const at = cache(CACHE, runtime);

    try {
      // `statSync()`: a `node/` or `bun/` that is a link is followed to where it points, as a
      // download into it is (SIG-1200)
      if (at && at !== swept && statSync(at).isDirectory()) {
        sweep(at);
      }
    } catch {
      // tidying is not the job
    }
  }
}

/** Where a runtime of this version is published, for the host or for a named target. */
function downloadUrl(runtime: Runtime, version: string, target?: Target): string {
  const platform = target?.platform ?? hostOs();
  const arch = target?.arch ?? (process.arch === 'x64' ? 'x64' : 'arm64');

  if (runtime === 'node') {
    const os = platform === 'windows' ? 'win' : platform;
    const ext = platform === 'windows' ? 'zip' : 'tar.gz';

    return `https://nodejs.org/dist/v${version}/node-v${version}-${os}-${arch}.${ext}`;
  }

  // npm rather than GitHub's releases, and the reason is `tar`. Bun publishes a
  // `.zip` on GitHub, and `tar -xf` reads one only where `tar` is **bsdtar** --
  // macOS and Windows. Linux ships GNU tar, which cannot read a zip at all, so
  // the download failed there with `This does not look like a tar archive`:
  // every ubuntu job, for a runtime that had downloaded fine on the machine
  // this was written on.
  //
  // Bun's own platform packages on npm are `.tgz`, which is one format every
  // platform's `tar` reads, and they carry the same binary -- `package/bin/bun`,
  // verified. So there is one archive format and one tool rather than a tool
  // that happens to be two different programs.
  const triple = bunTriple({ arch, platform }).replace(/^bun-/, '');

  return `https://registry.npmjs.org/@oven/bun-${triple}/-/bun-${triple}-${version}.tgz`;
}

/**
 * Finds the runtime's executable(s) inside an extracted archive.
 *
 * A search rather than a known path, because the two archives are laid out
 * differently -- Node's is `node-v<v>-<os>-<arch>/bin/node` and Bun's is
 * `bun-<os>-<arch>/bun` -- and a third layout is a thing a release can change
 * without telling anybody.
 *
 * @param dir - Where it was extracted.
 * @param wanted - The executable's file name.
 * @returns Every path it is at: one in any real archive.
 */
function findBinaries(dir: string, wanted: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === wanted)
    .map((entry) => join(entry.parentPath, entry.name));
}

/** A runtime and, optionally, the version of it to embed. */
export interface Spec {
  /** Which runtime. */
  readonly runtime: Runtime;
  /** The version, when one was named. */
  readonly version?: string;
}

/**
 * Reads a `bun`, `node`, `bun@1.3.14` or `node@26.12.1` spec.
 *
 * One flag rather than a `--runtime` and a `--runtime-version` beside it,
 * because it is one choice: the picker offers runtime-and-version rows, and two
 * flags for one row is two ways to say the same thing and a third way to say
 * something incoherent -- `--runtime node --runtime-version 1.3.14`.
 *
 * A bare runtime means "whichever version resolves", which is the installed one
 * if there is one. It is not an error, because pinning a version is a thing an
 * app does when it cares and most do not.
 *
 * @param text - What was typed, from the flag or from `sigil.json`.
 * @returns The runtime and any version.
 * @throws If the runtime is not one, or the version is not a version.
 */
export function parseSpec(text: string): Spec {
  const at = text.indexOf('@');
  const runtime = at === -1 ? text : text.slice(0, at);
  const version = at === -1 ? undefined : text.slice(at + 1);

  if (!(RUNTIMES as readonly string[]).includes(runtime)) {
    throw new CLIError(
      `"${escapeControls(runtime)}" is not a runtime. Use ${RUNTIMES.join(' or ')}, optionally with a version -- ${RUNTIMES.map((one) => `${one}@<version>`).join(' or ')}.`
    );
  }

  if (version !== undefined && !isVersion(version)) {
    throw new CLIError(
      `"${escapeControls(version)}" is not a version. Name one as <major>.<minor>.<patch>, for example ${example(runtime as Runtime)}.`
    );
  }

  if (runtime === 'node' && version !== undefined && !canEmbed(version)) {
    const [major, minor] = NODE_BUILD_SEA;

    throw new CLIError(
      `Node ${version} cannot package itself: a single executable is built by injecting a blob into a node binary, and Node only gained the ability to do that for itself in ${major}.${minor}. Below that it can write the blob and nothing can inject it.\n  Use node@${major}.${minor}.0 or newer. If you want Node 24's behaviour, bun@1.3 (1.3.4 or newer) is node-compat 24, measured -- and needs no injection.`
    );
  }

  return { runtime: runtime as Runtime, ...(version !== undefined && { version }) };
}

/** How much of what a non-release runtime on `PATH` printed its row's label shows. */
const UNRELEASED_LABEL = 40;

/** One row the runtime picker offers. */
export interface Choice {
  /** What it says, already laid out. */
  readonly label: string;
  /** What picking it means: a spec, or a prompt for a custom version. */
  readonly value: string;
}

/**
 * The rows the picker offers: both runtimes, newest first, local ones flagged.
 *
 * **Both** runtimes, whatever is installed, which is the whole point of being
 * able to fetch one: an app whose author has no Bun can still ship a Bun binary,
 * and refusing to offer it would be refusing on the grounds of a fact about the
 * laptop rather than about the app. That was the bug this replaced -- a
 * scaffolded app pinned `bun` in `sigil.json`, so the question never reached a
 * picker, and a machine without Bun got `bun is not installed` for an app whose
 * author had never been asked.
 *
 * Node below the `--build-sea` floor is left out rather than listed and refused:
 * a row somebody cannot pick is a row that should not be there. Naming such a
 * version explicitly still explains itself, in `parseSpec()`.
 *
 * **Every versioned row has passed `isVersion()`**, whatever source it came from,
 * because the row's value is `<runtime>@<version>` and `parseSpec()` refuses
 * anything else -- and its label is drawn, so a control character in it is
 * garbled by the canvas. A runtime on `PATH` whose version is not a release (a
 * Node `v27.0.0-rc.1`, or a wrapper printing something else) is therefore not a
 * versioned row: it is one
 * bare-name row, `bun`, which is what `--runtime bun` already resolves to --
 * the one on `PATH` -- with the version shown escaped in its label. For Node it
 * is offered only when `canBuildSea()` says it can package itself, which is the
 * very test `resolveExec()` applies to the same executable, so the row is never
 * one that would quietly resolve to a download instead.
 *
 * @param local - What is on this machine, per runtime.
 * @param releases - What each registry offers, per runtime.
 * @returns The rows, Bun first and newest first within each runtime.
 */
export function choices(
  local: Readonly<Record<Runtime, readonly Found[]>>,
  releases: Readonly<Record<Runtime, readonly Release[]>>
): Choice[] {
  const rows: Choice[] = [];

  for (const runtime of RUNTIMES) {
    const here = new Map(local[runtime].map((one) => [one.version, one]));

    // merged and sorted newest-first across both sources rather than
    // local-then-registry, which put a cached 1.3.0 above a released 1.4.4 --
    // a picker's first row should be the newest thing it offers
    const offered = [
      ...new Set([
        ...local[runtime].map((one) => one.version),
        ...releases[runtime].slice(0, LINES).map((one) => one.version),
      ]),
    ]
      // a version nobody validated is not a row: `local()` already leaves a cache
      // name that is not one out, and this is the same test again for a caller
      // that builds its own list, since a row's value has to survive `parseSpec()`
      .filter((version) => isVersion(version))
      .sort((one, other) => compare(other, one));

    for (const version of offered) {
      if (runtime === 'node' && !canEmbed(version)) {
        continue;
      }

      const lts = releases[runtime].find((one) => one.version === version)?.lts;
      const how = here.get(version)?.how;
      const notes = [
        lts ? `LTS ${escapeControls(String(lts))}` : undefined,
        how === 'path' ? 'installed' : how === 'cache' ? 'cached' : undefined,
      ].filter((one): one is string => one !== undefined);

      rows.push({
        label: `${runtime} ${version}${notes.length ? `  (${notes.join(', ')})` : ''}`,
        value: `${runtime}@${version}`,
      });
    }

    // the runtime on `PATH`, when it is not a release: one row whose value is the
    // bare name, which `resolveExec()` already answers with that same executable
    const unreleased = local[runtime].find((one) => one.how === 'path' && !isVersion(one.version));

    if (unreleased && (runtime === 'bun' || canBuildSea(unreleased.version))) {
      // cut by character before it is escaped, so neither an escape nor a pair is
      // split, and because it is whatever the executable printed: a whole page of
      // it is not a label
      const chars = [...unreleased.version];
      const shown = `${escapeControls(chars.slice(0, UNRELEASED_LABEL).join(''))}${chars.length > UNRELEASED_LABEL ? '…' : ''}`;

      rows.push({ label: `${runtime} ${shown}  (installed, not a release)`, value: runtime });
    }
  }

  // the escape hatch, one per runtime, because a picker that only offers the
  // newest of each line cannot express "the exact version our other service
  // pins" -- and that is the ordinary reason to care about a version at all
  for (const runtime of RUNTIMES) {
    rows.push({ label: `${runtime}: enter a version…`, value: `custom:${runtime}` });
  }

  return rows;
}
