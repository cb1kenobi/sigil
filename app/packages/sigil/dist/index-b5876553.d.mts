/**
 * Where to look for the latest version, and how to read it out of the answer.
 *
 * Serializable on purpose: the default path hands this to a worker through the
 * environment, and the compiled path reads the same object in process. One
 * description with two transports, rather than two ideas of what a check is.
 */
interface UpdateChecker {
  /** Request headers. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Where the version sits in the JSON response, as a sequence of keys. */
  readonly path: readonly string[];
  /** A prefix stripped off the version where the answer carries one. */
  readonly prefix?: string;
  /** What to call this in a message. */
  readonly type: string;
  /** The `https` URL to GET. */
  readonly url: string;
}
/** What `npmChecker()` is given. */
interface NpmCheckerOptions {
  /** The dist tag to read, which defaults to `latest`. */
  readonly distTag?: string;
  /** The package to ask about. */
  readonly packageName: string;
  /**
   * The registry to ask, which defaults to npm's: an absolute `https://` URL,
   * with a path if the registry has one and no credentials, query or fragment.
   * Anything else throws a `TypeError`.
   */
  readonly registryURL?: string;
}
/** What `githubChecker()` is given. */
interface GithubCheckerOptions {
  /**
   * The API root, for an enterprise host. Defaults to `api.github.com`. An
   * absolute `https://` URL, keeping its path (`https://host/api/v3`), with no
   * credentials, query or fragment. Anything else throws a `TypeError`.
   */
  readonly apiURL?: string;
  /**
   * `owner/name`, each half in the characters GitHub allows: letters, digits,
   * `-` and `_` in the owner, and those plus `.` in the name, which is never
   * `.` or `..`.
   */
  readonly repo: string;
  /**
   * The tag prefix to strip, which defaults to `v`.
   *
   * `v1.2.3` is the overwhelmingly common spelling of a release tag and
   * `1.2.3` is what the app's own version is, so leaving it on would make
   * every comparison say there is an update forever. An empty string keeps
   * the tag exactly as the release carries it.
   */
  readonly prefix?: string;
}
/** What `customChecker()` is given. */
interface CustomCheckerOptions {
  /**
   * Request headers: a plain object of header names to string values, for an
   * endpoint that wants an `Authorization` token or an `Accept` type. A name
   * must be an HTTP token, and a value may hold a tab, printable ASCII and
   * Latin-1 letters and no control character or character past `U+00FF` --
   * what Node would refuse to send, and the C1 controls it would not -- or
   * `customChecker()` throws a `TypeError` naming the header and never quoting
   * its value. The headers travel to the worker in its environment, like
   * anything else a check is told.
   *
   * Code only: `sigil.json` takes no headers, because a value is often a
   * credential and that file is committed.
   */
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * Where the version sits in the JSON response, as a non-empty list of keys.
   * A list rather than a dotted string so a key may contain a dot.
   */
  readonly path: readonly string[];
  /**
   * The endpoint to GET: an absolute `https://` URL with a host. A query is
   * kept (`https://h/api/latest?channel=stable`); whitespace, a control
   * character, credentials and a fragment are refused. Anything else throws a
   * `TypeError`.
   */
  readonly url: string;
  /**
   * A prefix stripped off the version the endpoint answers with, for one that
   * says `v1.2.3` where the app's own version is `1.2.3`. A non-empty string;
   * left out, nothing is stripped.
   */
  readonly prefix?: string;
}
/**
 * Asks an npm registry for a package's dist-tags.
 *
 * This is what a check does when nothing said otherwise and the app is not a
 * compiled binary, which is the case the update check was written for.
 *
 * @param opts - The package, the tag and the registry.
 * @returns The checker.
 */
declare function npmChecker(opts: NpmCheckerOptions): UpdateChecker;
/**
 * Asks GitHub for a repository's latest release.
 *
 * The answer to "my app is a binary people download from the releases page",
 * which is the case a compiled app is usually in and the one npm cannot serve.
 *
 * @param opts - The repository, the API root and the tag prefix.
 * @returns The checker.
 * @throws If the repository is not `owner/name`, or either half is not a name
 * GitHub allows.
 */
declare function githubChecker(opts: GithubCheckerOptions): UpdateChecker;
/**
 * Asks an endpoint of your own for the latest version.
 *
 * The third source beside npm and GitHub, for an app that publishes a version
 * somewhere else: a JSON file on a CDN, an API of its own. It is what
 * `sigil.json`'s `{ "type": "custom" }` builds, so a URL baked in at build time
 * and one built in source are held to the same rule (SIG-546). `headers` and
 * `prefix` are options of the checker it returns and are validated here too
 * (SIG-555), which a hand-written `{ type: 'custom', ... }` object never is.
 *
 * @param opts - The endpoint, where the version sits in its answer, and the headers and prefix.
 * @returns The checker.
 * @throws If the URL is not an `https` URL of that shape, the path is not a
 * non-empty list of non-empty strings, a header is not a valid name and value,
 * or the prefix is not a non-empty string.
 */
declare function customChecker(opts: CustomCheckerOptions): UpdateChecker;
/**
 * Refuses a checker the update check could never have used (SIG-563).
 *
 * `check()` and a schema's `updateCheck` take a checker as **data**, so one
 * written by hand as an object literal never passed through `customChecker()`'s
 * rules, and a header Node refuses to send made `https.get()` throw inside a
 * worker that says nothing. Every checker is asked here, whatever its `type`
 * and however it was built, which is one place for the rules rather than a copy
 * of them: it is `customChecker()`'s own `checkedURL()`, `checkedHeaders()` and
 * `checkedPath()` asked with `strict` off.
 *
 * What it refuses is what could never have worked -- a URL that is not `https`
 * or has no host, a header name or value `https.get()` rejects, a path with
 * nothing in it -- and a URL with credentials, which does work and is refused
 * anyway because a secret in a URL travels in the worker's environment and a
 * process listing, and a header is where it belongs. What `customChecker()`
 * holds a checker to on top of that stays `customChecker()`'s, because it
 * refuses things that were working: a fragment, whitespace in the URL, a C1
 * control in a header value, an empty key and a prefix of `''`.
 *
 * @param checker - What the app handed over.
 * @returns The same checker.
 * @throws A `TypeError` that never quotes a header value or a credential.
 */
declare function checkedChecker(checker: unknown): UpdateChecker;
/**
 * What `sigil build` and `sigil package` bake in, as the build saw it.
 *
 * Reached through a `define` rather than through the schema, because `check()`
 * is a function an app calls wherever it likes and has no schema to read --
 * where the version and the default locale are baked into the schema literal
 * precisely because that is what `main()` is handed.
 */
interface BakedUpdateConfig {
  /**
   * What the app declared, `null` when it declared that it checks nothing,
   * and absent when it declared nothing at all.
   *
   * Those are three different answers and the third is not the second: an app
   * that said nothing gets the npm default where it can have one, and an app
   * that said `"type": "none"` gets no check anywhere.
   */
  readonly checker?: UpdateChecker | null;
  /** Whether the app is a single-file executable. */
  readonly compiled: boolean;
  /**
   * What the app's manifest calls the package.
   *
   * Baked because the program's name and its package's name are different
   * facts -- `@ttylabs/cli` publishes `sigil` -- and an automatic check has
   * only the first in its hand. The runtime cannot read a `package.json` of
   * its own: a bundle has no manifest beside it.
   */
  readonly packageName?: string;
}
/**
 * Whether this process is a single-file executable.
 *
 * Asked of the build first, because the build is what knows. The probes
 * underneath are for a binary produced by something other than
 * `sigil package`, and they are worth their fifteen lines for one reason:
 * inside an executable `process.execPath` is **the app's own binary**, so the
 * ordinary path would spawn the CLI again rather than a runtime. Answering
 * "not compiled" wrongly is not a check that fails, it is an app that
 * re-executes itself.
 *
 * Exported from `@ttylabs/sigil/updates` because the update check is not the
 * only thing that spawns: an app that starts a process of its own -- a
 * telemetry sender, a background job -- has the same question, and a second
 * copy of these probes is how the two would come to disagree about which
 * binary is which. It never throws.
 *
 * @returns Whether there is no separate runtime to spawn.
 */
declare function compiledHost(): Promise<boolean>;
/**
 * Whether a cache stamped `ts` is still fresh at `now`.
 *
 * Fresh is a finite number, no more than {@link CLOCK_TOLERANCE} ahead of `now`
 * and no more than `maxAge` behind it. Asking only "too old" is what this
 * replaced, twice: a cache written while the clock was ahead -- a bad RTC, a
 * VM resumed from a snapshot, a cache directory restored from another machine
 * -- stayed fresh until real time caught up with it, which can be a year. And a
 * stamp that is not a number is stale, asked by type rather than left to the
 * arithmetic: a string of digits holding the current time is concatenated
 * rather than added to, and compares as a number twenty-odd digits long.
 *
 * A number that is not finite needs no guard of its own, for any finite `now`:
 * Infinity fails the first comparison, -Infinity the second and NaN both. That
 * is why there is no `Number.isFinite()` beside the `typeof`, which is there for
 * the type rather than for the value -- the same reading SIG-376 settled on.
 *
 * One definition for every stamped cache sigil keeps -- the update check's and
 * `sigil package`'s runtime listings -- so the two cannot come to disagree
 * about what a stamp in the future means.
 *
 * @param ts - The stamp read back out of the cache, whatever it turned out to
 *   be.
 * @param maxAge - The oldest acceptable age in milliseconds.
 * @param now - The time to judge it at.
 * @returns `true` when the cache may be answered from without asking again.
 */
declare function isFreshStamp(ts: unknown, maxAge: number, now?: number): boolean;
/**
 * What `check()` takes: the package to look up, where to look, how often to ask, and how long to
 * wait for an answer.
 */
interface CheckOptions {
  cacheDir?: string;
  checkInterval?: number;
  /**
   * Where to look, and how to read the answer.
   *
   * Beats anything the build baked in, because this is the app saying so in
   * its own source. Left out, a build's `updateCheck` decides; with neither,
   * an app that is not a compiled binary asks npm about `packageName` and a
   * compiled one does not check at all.
   */
  checker?: UpdateChecker;
  distTag?: string;
  force?: boolean;
  /**
   * Whether an in-process check may hold the process open until it settles.
   *
   * Only the compiled path has one. A spawned worker outlives the CLI by
   * construction, which is the whole reason the default path spawns; an
   * executable has no runtime to spawn, so its check runs here and its socket
   * is unreffed -- it costs the run nothing and completes only if the app
   * outlives it, which a fast CLI will not. This is how to say "wait for it
   * rather than lose it", and it costs up to `timeout` on the one run per
   * `checkInterval` where the check actually fires.
   */
  linger?: boolean;
  packageName: string;
  packageVersion: string;
  /** An absolute `https://` URL; anything else makes `check()` reject with a `TypeError`. */
  registryURL?: string;
  timeout?: number;
  wait?: boolean;
}
/** What an app is told when there is a newer version. */
interface UpdateNotice {
  /** The version that is running. */
  readonly current: string;
  /** The newer one. */
  readonly latest: string;
  /** What the app calls itself. */
  readonly name: string;
}
/**
 * What `Schema.updateCheck` takes when `true` is not enough.
 *
 * The same options `check()` takes, minus the two the schema already knows --
 * the version and, unless the npm package is not named for the program, the
 * name -- plus the one thing only an automatic check has: what to say.
 */
interface UpdateCheckOptions extends Partial<Pick<CheckOptions, "cacheDir" | "checkInterval" | "checker" | "distTag" | "linger" | "packageName" | "registryURL" | "timeout">> {
  /**
   * The notice to print, in place of the default.
   *
   * The default says a newer version exists and nothing about how to get it,
   * because it cannot know: an npm package, a downloaded binary and a Homebrew
   * formula are each updated differently, and a command that is right for one
   * is a wrong instruction for the other two. An app that knows says so here.
   *
   * Return an empty string, or nothing, to print nothing.
   */
  message?: (notice: UpdateNotice) => string | undefined;
}
/**
 * Looks up the latest version of a package and returns it beside the one running, asking at most
 * once per interval.
 */
declare function check(opts: CheckOptions): Promise<{
  current: string;
  latest: string | undefined;
}>;
export { isFreshStamp as a, CustomCheckerOptions as c, UpdateChecker as d, checkedChecker as f, npmChecker as h, check as i, GithubCheckerOptions as l, githubChecker as m, UpdateCheckOptions as n, BakedUpdateConfig as o, customChecker as p, UpdateNotice as r, compiledHost as s, CheckOptions as t, NpmCheckerOptions as u };