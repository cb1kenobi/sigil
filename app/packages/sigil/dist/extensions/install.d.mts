/**
 * `@ttylabs/sigil/extensions/install`: put an extension under a directory, and
 * the commands an app mounts to let its users do it.
 *
 * Its own subpath so that mounting -- `@ttylabs/sigil/extensions` -- never
 * imports a fetch, a tar reader or zlib. What is here that is heavy is loaded
 * by the first call that needs it: the three functions are asynchronous already,
 * so loading the module they live in on the way in costs nothing a caller can
 * see. `AGENTS.md` beside this file has the decisions.
 */
import { t as ExtensionRecord } from "../record-a4afe946.mjs";
import { c as Command } from "../types-72169566.mjs";
/** What an install, a link or a read of the store answers. */
interface InstalledExtension {
  /** The package directory, absolute: the version directory, or the linked path. */
  readonly dir: string;
  /** The name it is mounted under. */
  readonly mount: string;
  /** What is on record. */
  readonly record: ExtensionRecord;
  /**
   * The record an install or a link wrote over, when the name already held one that could be
   * read: what was replaced, and in its `source` where that had come from. Absent for the first
   * install under a name. An upgrade reports `from` instead.
   */
  readonly replaced?: ExtensionRecord;
  /**
   * What the caller should be told that is not an error, once each: today, the
   * dependencies that declare an install script, which was not run. Absent when
   * there is nothing to say.
   */
  readonly warnings?: readonly string[];
}
/** What {@link installExtension} may be told. */
interface InstallOptions {
  /**
   * Run the install scripts of the package's dependencies, which are otherwise never run.
   * Each is code from a package somebody else wrote, run as the user, so `onScripts` is
   * told which packages they are **before** any of them runs.
   */
  readonly allowScripts?: boolean;
  /** The extensions directory. */
  readonly dir: string;
  /** Replace what is installed under the name, if it is a different package. */
  readonly force?: boolean;
  /**
   * An SRI string -- `sha512-...` -- the bytes must match. Without one, an https URL is
   * installed with nothing verified; an npm install is verified against the registry's.
   */
  readonly integrity?: string;
  /**
   * Where the project's `.npmrc` is looked for from: the nearest directory at or above
   * it with a `package.json`. Defaults to the working directory. Only an npm install
   * reads a `.npmrc`.
   */
  readonly cwd?: string;
  /** The mount name, when it is not the package's name with its scope removed. */
  readonly name?: string;
  /**
   * Told which packages' install scripts are about to run, when `allowScripts` is set. The
   * second argument is present when the scan for them was cut short, and says what it did
   * not read, as a phrase that finishes "the list is incomplete:".
   */
  readonly onScripts?: (packages: readonly string[], incomplete?: string) => void;
  /**
   * Draw a spinner on stderr while the package's dependencies are installed, when stderr is
   * a terminal. Nothing is drawn otherwise, and nothing unless this is set: a library call
   * does not write to the terminal of whoever called it.
   */
  readonly progress?: boolean;
  /**
   * The npm registry to resolve a package against, an https URL, and to install its
   * dependencies from, for a package from any source. It applies to every npm
   * package and outranks the environment; without it, a scoped package reads
   * `npm_config_@scope:registry` and then `@scope:registry` in the `.npmrc` files, and
   * then every package reads `npm_config_registry`, then `registry` in the `.npmrc`
   * files, and then `https://registry.npmjs.org`.
   */
  readonly registry?: string;
}
/** What {@link upgradeExtension} may be told. */
interface UpgradeOptions {
  /** The extensions directory. */
  readonly dir: string;
  /**
   * Say what would change and change nothing (SIG-1057). The record's source is asked for the
   * version it names now and that is compared with the installed one, and nothing is installed
   * or recorded. A source that cannot name a version without its package -- a URL or a file -- is
   * read for it: the URL's archive is downloaded into memory and the file is read where it is,
   * unpacked in a scratch directory under `dir` that is removed, and what is in it is checked as an
   * upgrade checks it: a package that has renamed itself or no longer mounts is refused, as it
   * would be (SIG-1073). That needs `dir` to be writable, and says so when it is not.
   */
  readonly dryRun?: boolean;
}
/** What an upgrade of one extension came to. */
type UpgradedExtension =
/** Nothing newer: the version installed is the one the source gives now. */
{
  readonly mount: string;
  readonly status: "current";
  readonly version: string;
} | /** Not an upgrade this can do, and why: written for the person who asked. */ {
  readonly mount: string;
  readonly reason: string;
  readonly status: "skipped";
} | /** With `dryRun`: the source names a different version now, which is `to`. Nothing was installed. */ {
  readonly from: string;
  readonly mount: string;
  readonly status: "would-upgrade";
  readonly to: string;
} | /** A newer version is installed, and `from` is the one it replaced. */ {
  readonly from: string;
  readonly installed: InstalledExtension;
  readonly mount: string;
  readonly status: "upgraded";
};
/**
 * The commands that manage the extensions an app mounts.
 *
 * Mounted explicitly -- `commands: { extensions: extensionsCommand({ dir }) }` --
 * because nothing is added to an app automatically, and because where an app
 * keeps its extensions is the app's to say. The `run`s import the installer
 * when they run, so an app that mounts this and is never asked to install
 * anything has not loaded a fetch, a tar reader or zlib.
 *
 * @param options - `dir` is the directory the installs go in, which is the same
 *   one `installedExtensions()` is asked about.
 * @returns A command with `install`, `uninstall`, `list`, `link` and `upgrade` under it.
 */
export declare function extensionsCommand(options: {
  dir: string;
}): Command;
/**
 * What to do when the origin answers with a redirect.
 *
 * - `error` refuses it. For an origin that serves its files directly, where a
 *   redirect means something between here and it is answering instead.
 * - `follow` follows it, and refuses an answer that ended somewhere that is not
 *   https. For an origin that redirects as a matter of course -- a GitHub
 *   release URL always does.
 * - `manual` hands the redirect back, status and `Location` and all, for a
 *   caller that has to decide what to send to the next address: a credential
 *   must not follow a redirect to another origin, and what `follow` does with
 *   one is the runtime's rule and not this module's.
 */
type RedirectPolicy = "error" | "follow" | "manual";
/** What {@link timedFetch} is told. */
interface TimedFetchOptions {
  /** Extra request headers. */
  readonly headers?: Record<string, string>;
  /** What to do about a redirect. */
  readonly redirect: RedirectPolicy;
  /** How long the whole exchange may take, body included, in milliseconds. */
  readonly timeout: number;
  /**
   * The bearer token for a URL, or `undefined` for one that has none (SIG-1019).
   *
   * Asked **for every request** the exchange makes -- the first, and each address a
   * redirect names -- and never carried from one to the next, so a token meant for
   * one host cannot reach another by being redirected there: the other host is
   * asked for its own. A redirect is followed here and not by `fetch` for that
   * reason, since `fetch` decides for itself what to do with a header at a hop.
   * The token goes in the `Authorization` header of that one request, and this
   * function never prints, records or logs it.
   */
  readonly bearer?: (url: string) => string | undefined;
}
/**
 * A URL as it may be printed or recorded: no credentials, no query, no fragment.
 *
 * A URL is where a token ends up when somebody pastes one -- a signed query
 * string, an access key, `user:password@` -- and then it is in a terminal's
 * scrollback and in a file on disk. The query is still **used** to fetch, which
 * is what it is for; what is never done is to show it, so it reads `?…` and the
 * reader can still tell there was one. Userinfo reads `…@`. Written over the
 * string rather than `new URL()` because this is also asked of text that is not
 * a URL yet -- a source being refused -- and of a record somebody else wrote.
 *
 * @param url - A URL, or text that may be one.
 * @returns The same address with what may carry a secret taken out.
 */
export declare function redactUrl(url: string): string;
/**
 * `fetch` over https with a deadline and a redirect policy.
 *
 * Https only, and the check is here rather than at each caller because it is
 * the property the callers share: a runtime or an extension fetched over a
 * scheme anybody on the path can rewrite is one whose digest is read over the
 * same channel as its bytes. The deadline is an `AbortSignal` that stays
 * attached while the body is read, so a connection that stalls half way
 * through fails the read rather than waiting forever.
 *
 * Returns the response without looking at its status: what a 404 means is the
 * caller's to say, in its own words.
 *
 * @param url - What to fetch.
 * @param options - The deadline, the redirect policy and any headers.
 * @returns The response, body unread.
 * @throws A `CLIError` for a URL that is not https, or a `follow` that ended
 *   somewhere that is not; whatever `fetch` throws for the network.
 */
export declare function timedFetch(url: string, options: TimedFetchOptions): Promise<Response>;
/**
 * Reads a body in full, refusing one over a limit.
 *
 * Counted as it arrives rather than after, so a server that never stops sending
 * costs `max` bytes of memory and not the machine's. `Content-Length` is asked
 * first because most answers state it, and the count is what holds when one
 * does not -- or lies.
 *
 * @param response - The response.
 * @param max - The most to accept, in bytes.
 * @param what - What is being read, for the message.
 * @returns The body.
 * @throws A `CLIError` when it is larger than `max`.
 */
export declare function readBody(response: Response, max: number, what: string): Promise<Buffer>;
/** A hash function an SRI string may name, strongest first. */
export declare const INTEGRITY_ALGORITHMS: readonly ["sha512", "sha384", "sha256"];
/** One of {@link INTEGRITY_ALGORITHMS}. */
type IntegrityAlgorithm = (typeof INTEGRITY_ALGORITHMS)[number];
/** A digest to check bytes against. */
interface Integrity {
  /** The hash function. */
  readonly algorithm: IntegrityAlgorithm;
  /** The digest, as lower case hex, whatever the origin spelled it as. */
  readonly hex: string;
}
/**
 * Reads a subresource-integrity string.
 *
 * `algorithm-base64`, whitespace separated, with an option suffix after a `?`
 * ignored, as the SRI specification reads it. The **strongest** algorithm that
 * is present and is the right length wins, and of several digests in that one
 * the first does -- the specification lets any of the strongest match, and what
 * an npm `dist.integrity` carries is one. `sha1` is not offered by anything
 * that matters now and is not read: a string that has only that is `undefined`,
 * so the caller says there is nothing to check against rather than checking
 * against something forgeable.
 *
 * @param text - The SRI string.
 * @param allowed - The algorithms to accept, when a caller is narrower than the
 *   specification: `sigil package` has only ever accepted `sha512` from npm.
 * @returns The digest, or `undefined` when nothing in the string is usable.
 */
export declare function parseIntegrity(text: string, allowed?: readonly IntegrityAlgorithm[]): Integrity | undefined;
/**
 * The digest of some bytes.
 *
 * @param bytes - What to hash.
 * @param algorithm - With which function.
 * @returns Lower case hex.
 */
export declare function digestOf(bytes: Uint8Array, algorithm: IntegrityAlgorithm): string;
/**
 * Whether some bytes hash to a digest.
 *
 * @param bytes - What was received.
 * @param integrity - What it should be.
 * @returns Whether it is.
 */
export declare function matchesIntegrity(bytes: Uint8Array, integrity: Integrity): boolean;
/**
 * Writes a digest as an SRI string, which is how a record keeps one.
 *
 * @param integrity - The digest.
 * @returns `sha512-<base64>`.
 */
export declare function formatIntegrity(integrity: Integrity): string;
/**
 * Whether a range is one this reads.
 *
 * @param range - What was typed after the package's `@`.
 * @returns Whether `satisfying()` can say anything about it.
 */
export declare function isRange(range: string): boolean;
/**
 * Whether one version is allowed by a range.
 *
 * `maxSatisfying()` of one candidate, so the two cannot disagree about what a range
 * allows -- including a pre-release, which is allowed only where the range wrote one.
 * It is what a host asks of its own version against the range an extension declares
 * for the runtime it shares (SIG-1013).
 *
 * @param version - A complete version.
 * @param range - A range this reads, per {@link isRange}.
 * @returns `false` for a version that is not semver and for a range this does not read.
 */
export declare function satisfies(version: string, range: string): boolean;
/**
 * Removes a scratch directory, and never fails (SIG-1124).
 *
 * It is called from a `finally`, and a `finally` that throws replaces what the `try` was
 * throwing. Windows answers `EBUSY` from `rmdir` on node 22, and `EPERM` from `rm` on node 24
 * and later, for a directory a process has only just let go of -- the scanner, or a handle
 * outliving the child -- after the retries have run out (SIG-1131). An install refused for
 * being too large was told that removal's error instead of why. A directory
 * that cannot be removed is left where it is whether or not an error is in flight, **and the
 * caller says what reclaims it**: for `makeScratch()`'s `.partial-*` it is `sweepPartials()`, an
 * hour on, and for a runtime download's `.partial-*` the sweep that runs before the next download.
 * Failing an operation that worked over a directory that is cleaned up anyway would only move the
 * failure from the refusal to the success. A caller whose directory has **no** sweep and is not
 * the operating system's to clean (SIG-1125) must not use this unless something else makes what is
 * left harmless. There is one (SIG-1129): `distrust()` in `@ttylabs/cli` removes a cached runtime
 * that failed its check, and an entry it could not remove is never used, because every use asks
 * `distrust()` first and a download renames over it.
 *
 * It retries a refusal five times, which is about 2.1 s of blocking on Windows with node 24 and
 * later when the holder stays, and about 6 s on node 22 for a file in use (SIG-1161). That is right for a holder that is about to let go, which a scanner or a
 * handle outliving a child is, and wasted on one the caller already knows is not: pass
 * `{ retry: false }` for a directory that **this** process has just been refused the removal of,
 * and the removal is still tried, once.
 *
 * @param scratch - The directory, which is everything under it as well.
 * @param options - `retry: false` to try once and not five times. A removal that is not given it
 *   retries, as it always has.
 * @returns `true` if the removal threw and the directory may still be there, `false` if it was
 *   removed. A caller that only needed the directory gone ignores it. `distrust()` is the one
 *   that reports the answer, rather than looking to see whether the path is there afterwards: a
 *   path that is there again may be another build's (SIG-1195).
 */
export declare function removeScratch(scratch: string, options?: {
  retry?: boolean;
}): boolean;
/**
 * Installs an extension under `dir`, and writes its record. The package's
 * `dependencies`, when they are not inside it, are installed by a package
 * manager on `PATH`, with install scripts off.
 *
 * @param source - An npm package name with an optional `@version`, tag or range;
 *   an `https://` URL; a `.tgz` file; or a directory, which is linked where it
 *   is. A path may be written as a plain path or as a `file:` URL.
 * @param opts - Where to install, and optionally the name to mount it under, an
 *   `integrity` to verify the download against, and whether to replace a
 *   different extension that holds the name.
 * @returns What was installed, with `warnings` when a dependency declares an
 *   install script, which is not run unless `allowScripts` is set.
 * @throws A `CLIError` for anything the caller has to fix.
 */
export declare function installExtension(source: string, opts: InstallOptions): Promise<InstalledExtension>;
/**
 * Removes an installed or linked extension.
 *
 * @param mount - The name it is mounted under.
 * @param opts - The directory.
 */
export declare function uninstallExtension(mount: string, opts: {
  dir: string;
}): Promise<void>;
/**
 * Uses a directory as an extension, where it is, with no copy.
 *
 * @param path - The package directory.
 * @param opts - The extensions directory, and optionally a name.
 * @returns What was linked.
 */
export declare function linkExtension(path: string, opts: {
  dir: string;
  name?: string;
}): Promise<InstalledExtension>;
/**
 * Installs the newest version an installed extension's source has, in the same mount.
 *
 * An npm record resolves its recorded spec again; a URL, a git repository and a file are fetched
 * again, when the record holds the whole address. A linked extension, one installed with an
 * `--integrity`, and an address whose query was never kept have nothing to upgrade and come back
 * as `skipped` with the reason. A failure throws and leaves what is installed as it was.
 *
 * @param mount - The name it is mounted under.
 * @param opts - The directory, and `dryRun` to be told what would change and change nothing: the
 *   source is asked which version it names now, nothing is installed (a registry and GitHub
 *   are not asked for the package; a URL or a file is read and checked, for its version, its name and its kind), and `would-upgrade`
 *   comes back where `upgraded` would have.
 * @returns `upgraded` with the install, `current`, or `skipped` with why.
 * @throws A `CLIError` when nothing is installed under the name, or the new version cannot be installed.
 */
export declare function upgradeExtension(mount: string, opts: UpgradeOptions): Promise<UpgradedExtension>;
export type { InstallOptions, InstalledExtension, Integrity, IntegrityAlgorithm, RedirectPolicy, TimedFetchOptions, UpgradeOptions, UpgradedExtension };