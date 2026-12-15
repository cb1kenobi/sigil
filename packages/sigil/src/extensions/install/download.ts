/**
 * The download kernel: a timed `fetch`, and subresource integrity.
 *
 * Two callers read it and it is one definition for both, which is the point of
 * its being here: the extension installer in this directory, and `sigil
 * package`'s runtime download in `@ttylabs/cli`, which had it first and
 * switched to this when the installer needed the same thing (SIG-993). What is
 * shared is exactly what both do the same way -- ask over https with a
 * deadline, say what to do about a redirect, read an SRI string, hash bytes.
 * What each does with the answer is its own and stays in its own package.
 *
 * It imports `node:crypto` and nothing else of weight, so the mount path can
 * keep its promise of loading no fetch and no tar -- see `AGENTS.md` beside this
 * file for why that is a rule and not a preference.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { createHash } from 'node:crypto';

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
export type RedirectPolicy = 'error' | 'follow' | 'manual';

/** What {@link timedFetch} is told. */
export interface TimedFetchOptions {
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

/** The most redirects an exchange with a bearer token follows. `fetch`'s own limit is 20. */
const MAX_REDIRECTS = 20;

/**
 * Where an address starts, and what follows it before its userinfo, by kind of scheme.
 *
 * What stands between the scheme's colon and the userinfo depends on the scheme, and it is
 * the WHATWG parser's rule rather than a guess (SIG-1061). For the special ones, which the
 * parser reads `https:user:pw@host` and `https:\user@host` as an authority for, it is any
 * run of slashes and backslashes, none included -- a backslash or whitespace ends the
 * userinfo, and the scheme is not the tail of a word, so `follows: a@b` is prose.
 * Whitespace because with no slash to anchor it the userinfo could otherwise run across a
 * sentence (the parser percent-encodes a space in userinfo, so `https:user:p w@host` is
 * the one spelling given up, and `hasCredentials()` still answers `true` for it). Any
 * other scheme, one letter included, has one after exactly `//` as a whole word, and a
 * backslash is part of the userinfo there, as it is to {@link hasCredentials}. The last is a run of slashes after a scheme of two letters
 * or more (`C:\` is a drive, so a single letter needs two), which is what hides the
 * userinfo of a scheme that has a run of slashes of any length, as it always did.
 *
 * Each starts at the head of a word, a maximal run of scheme characters -- that is what
 * keeps a search for one linear. A pattern that may start at any offset of a long word with
 * no colon in it scans to the end of the word from every one of them, which is quadratic
 * (SIG-1067): `'a'.repeat(100_000)` took seconds. `stop` is what ends the userinfo.
 */
const SPECIAL = '(?:https?|wss?|ftp)';
const HEADS: readonly { readonly head: RegExp; readonly stop: 'any' | 'slash' | 'space' }[] = [
  { head: new RegExp(`(?<![a-z0-9+/\\\\:-])${SPECIAL}:[/\\\\]*`, 'iy'), stop: 'space' },
  {
    head: new RegExp(`(?<![a-z0-9+.-])(?!${SPECIAL}:)[a-z][a-z0-9+.-]*://`, 'iy'),
    stop: 'slash',
  },
  {
    head: /(?<![a-z0-9+.-])[0-9+.-]*(?:[a-z][a-z0-9+.-]+:[/\\]+|[a-z]:[/\\]{2,})/iy,
    stop: 'any',
  },
];

/** The same, as one pattern, for finding the next place an address could start. */
const HEAD_SOURCE = HEADS.map(({ head }) => `(?:${head.source})`).join('|');

/**
 * Whether text holds an address: a scheme, and what comes before an authority.
 *
 * The one rule for "is this an address", asked by {@link redactUrl} to find userinfo and by
 * a caller deciding whether a value is worth passing through it. A bare `https:user@host`
 * is one, a Windows drive (`C:\x`) is not, and nothing needs an `@` to be.
 *
 * @param text - A declared value, a URL, or text that may hold one.
 * @returns `true` when an address starts somewhere in it.
 */
export function isAddress(text: string): boolean {
  return new RegExp(HEAD_SOURCE, 'i').test(strip(text));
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
export function redactUrl(url: string): string {
  const text = withoutUserinfo(url);
  const end = text.search(/[?#]/);
  const tail = end === -1 ? '' : text.slice(end);

  return `${end === -1 ? text : text.slice(0, end)}${tail.startsWith('?') ? '?…' : ''}${tail.includes('#') ? '#…' : ''}`;
}

/**
 * What follows the first `#` of a URL, read after its userinfo is taken out.
 *
 * {@link redactUrl} prints a fragment as `#…`, and a git address's fragment is a branch, a
 * tag or a commit -- the one part of it that says which, and not a place a secret goes. The
 * userinfo is taken out first, by the same rule, because a password may hold a `#`: the
 * first one in the raw text is not always the fragment's.
 *
 * @param url - A URL, or text that may be one.
 * @returns The fragment as written, or `undefined` when there is none.
 */
export function urlFragment(url: string): string | undefined {
  const text = withoutUserinfo(url);
  const at = text.indexOf('#');

  return at === -1 ? undefined : text.slice(at + 1);
}

/** The text with every `scheme://userinfo@` read as `scheme://…@`. */
function withoutUserinfo(url: string): string {
  // anywhere in the text, not only at its start: what is refused may be quoted,
  // bracketed or pasted behind a word. And generous about what userinfo is --
  // a `?` or `#` in it included -- because over-redacting a line of text costs
  // nothing and a parser's idea of the authority is `hasCredentials()`'s job
  const source = strip(url);

  return source.includes('@') ? hideUserinfo(source) : source;
}

/**
 * Replaces the userinfo of every address in the text with `…`, in time linear in its length.
 *
 * What a pattern would say is `head[^/\\]*@`, and it is quadratic: each head in a run of
 * words with no `@` after them scans to the next slash and gives up, so `'https:a '.repeat(n)`
 * did n scans of up to n. So the heads are found by a pattern and the userinfo by this: the
 * last `@` before the next slash (or backslash or whitespace, where that ends it), found once for each
 * stretch of text between slashes and shared by every head that reaches it.
 */
function hideUserinfo(text: string): string {
  const last = text.lastIndexOf('@');
  // one per kind of stop: where the stretch of text ends, where it was looked at from,
  // and where its last `@` is (-1 for none)
  const stretches = {
    any: { stop: /[/\\]/g, from: -1, end: -1, at: -1 },
    slash: { stop: /\//g, from: -1, end: -1, at: -1 },
    space: { stop: /[/\\\s]/g, from: -1, end: -1, at: -1 },
  };
  const find = new RegExp(HEAD_SOURCE, 'gi');
  let out = '';
  let done = 0;

  for (let found = find.exec(text); found && found.index <= last; found = find.exec(text)) {
    const start = found.index;
    // a head that hides nothing is tried again one character on, as a pattern would
    find.lastIndex = start + 1;

    for (const { head, stop } of HEADS) {
      head.lastIndex = start;
      const matched = head.exec(text);
      if (!matched) {
        continue;
      }
      const from = start + matched[0].length;
      const stretch = stretches[stop];

      if (from < stretch.from || from > stretch.end) {
        stretch.stop.lastIndex = from;
        stretch.from = from;
        stretch.end = stretch.stop.exec(text)?.index ?? text.length;
        // not `lastIndexOf()`, which keeps looking back past `from` when there is none
        stretch.at = -1;
        for (let i = stretch.end - 1; i >= from; i--) {
          if (text.charCodeAt(i) === 64) {
            stretch.at = i;
            break;
          }
        }
      }
      if (stretch.at >= from) {
        out += `${text.slice(done, start)}${matched[0]}…@`;
        done = stretch.at + 1;
        find.lastIndex = done;
        break;
      }
    }
  }

  return out + text.slice(done);
}

/** The most of an archive that is accepted, as it comes over the wire or out of `git archive`. */
export const DOWNLOAD_MAX: number = 128 * 1024 * 1024;

/**
 * A git address as it may be printed or recorded.
 *
 * What {@link redactUrl} does, except that the user of an `ssh://` address is
 * kept when it has no password: `git@` is how every host is reached, not a
 * secret, and `…@` over it would hide the one thing that says which. A password
 * is still `…@`, and so is anything else with a scheme and an `@`.
 *
 * @param url - A git address, or text that may be one.
 * @returns The address with what may carry a secret taken out.
 */
export function redactGitUrl(url: string): string {
  const ssh = /^((?:git\+)?ssh:\/\/)([^/\\?#:@]+@)([^@]*)$/i.exec(strip(url));

  return ssh ? `${ssh[1]}${ssh[2]}${redactUrl(ssh[3]!)}` : redactUrl(url);
}

/** What the WHATWG parser removes before it reads anything: tab, LF and CR anywhere, and controls and spaces at either end. */
function strip(url: string): string {
  // the two ends by a loop and not a pattern: an alternative anchored at the end is tried
  // from every start inside a long run of spaces or controls and scans to the end of the
  // run from each, which is quadratic (SIG-1067)
  const trimmed = /[\p{Cc}\s]/u;
  let start = 0;
  let end = url.length;

  while (start < end && trimmed.test(url[start]!)) {
    start++;
  }
  while (end > start && trimmed.test(url[end - 1]!)) {
    end--;
  }

  return url.slice(start, end).replace(/[\t\n\r]/g, '');
}

/**
 * Whether a URL has credentials in it: anything before an `@` in its authority.
 *
 * Read off the text, because that is what a person typed and what would be
 * recorded, and checked the way the WHATWG parser finds the authority -- so `https:////user@host/` and `https://host\\@x` are each what the
 * parser says they are. An empty `https://@host/` counts: there is nothing to keep it for.
 *
 * @param url - An absolute URL.
 * @returns `true` when the authority has userinfo.
 */
export function hasCredentials(url: string): boolean {
  // after `strip()`, which is what the parser does first. For the special
  // schemes the authority follows any run of slashes or backslashes, none
  // included, and ends at the next one or a `?` or `#`. Any other scheme has one
  // only after exactly `//`, and a backslash does not end it
  return /^(?:(?:https?|wss?|ftp):[/\\]*[^/\\?#]*|(?!(?:https?|wss?|ftp):)[a-z][a-z0-9+.-]*:\/\/[^/?#]*)@/i.test(
    strip(url)
  );
}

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
export async function timedFetch(url: string, options: TimedFetchOptions): Promise<Response> {
  if (!/^https:\/\//i.test(url)) {
    throw new CLIError(
      `Refusing to fetch ${escapeControls(redactUrl(url))}: only https URLs are fetched, because what is verified is read over the same connection as what it verifies.`
    );
  }

  const signal = AbortSignal.timeout(options.timeout);
  // a token is why the redirects are followed here: each hop is a request of its
  // own, which asks for its own credential
  const manual = options.bearer !== undefined && options.redirect === 'follow';
  let target = url;
  let response: Response;
  const sent = new Set<string>();

  for (let hops = 0; ; hops++) {
    const token = options.bearer?.(target);
    const headers = token
      ? { ...options.headers, authorization: `Bearer ${token}` }
      : options.headers;

    if (token) {
      sent.add(token);
    }

    try {
      response = await fetch(target, {
        ...(headers ? { headers } : {}),
        redirect: manual ? 'manual' : options.redirect,
        signal,
      });
    } catch (error) {
      throw sent.size ? withoutTokens(error, sent) : error;
    }

    const location =
      manual && isRedirect(response.status) ? response.headers.get('location') : null;

    if (location === null) {
      break;
    }

    void response.body?.cancel().catch(() => undefined);

    if (hops >= MAX_REDIRECTS) {
      throw new CLIError(
        `Refusing ${escapeControls(redactUrl(url))}: it redirected more than ${MAX_REDIRECTS} times.`
      );
    }

    let next: URL;

    try {
      next = new URL(location, target);
    } catch {
      throw new CLIError(
        `Refusing ${escapeControls(redactUrl(url))}: it redirected to an address that is not a URL.`
      );
    }

    if (next.protocol !== 'https:' || next.username || next.password) {
      throw new CLIError(
        `Refusing ${escapeControls(redactUrl(url))}: it redirected to ${escapeControls(redactUrl(next.href))}, which is ${next.protocol === 'https:' ? 'an address with credentials in it' : 'not https'}.`
      );
    }

    target = next.href;
  }

  // the final address, which `fetch` reports after following. A stub that has
  // none is not asked: nothing was followed
  if (options.redirect === 'follow' && response.url && !/^https:\/\//i.test(response.url)) {
    void response.body?.cancel().catch(() => undefined);

    throw new CLIError(
      `Refusing ${escapeControls(redactUrl(url))}: it redirected to ${escapeControls(redactUrl(response.url))}, which is not https.`
    );
  }

  return response;
}

/**
 * An error from `fetch` with every token taken out of its message and its cause's.
 *
 * An engine's error is free to quote what it was asked with, a header among it, and
 * the message is printed and the cause is kept: so when a token was sent, a failure is
 * rebuilt from its words with the token replaced, and the original -- which still holds
 * them -- is not attached.
 */
function withoutTokens(error: unknown, tokens: ReadonlySet<string>): unknown {
  if (error instanceof CLIError) {
    return error;
  }

  const clean = (value: unknown): string => {
    let text = String((value as { message?: unknown })?.message ?? value);

    for (const token of tokens) {
      text = text.split(token).join('…');
    }

    return text;
  };
  const cause = (error as { cause?: unknown } | undefined)?.cause;
  const code = (cause as { code?: unknown } | undefined)?.code;
  const rebuilt = new Error(clean(error), {
    cause: cause === undefined ? undefined : Object.assign(new Error(clean(cause)), { code }),
  });

  rebuilt.name = (error as Error | undefined)?.name ?? 'Error';

  return rebuilt;
}

/** A status that names another address to ask. */
function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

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
export async function readBody(response: Response, max: number, what: string): Promise<Buffer> {
  const declared = Number(response.headers?.get('content-length'));

  if (Number.isFinite(declared) && declared > max) {
    void response.body?.cancel().catch(() => undefined);

    throw tooLarge(what, max);
  }

  if (!response.body) {
    const whole = Buffer.from(await response.arrayBuffer());

    if (whole.length > max) {
      throw tooLarge(what, max);
    }

    return whole;
  }

  const chunks: Uint8Array[] = [];
  let seen = 0;

  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    seen += chunk.length;

    if (seen > max) {
      void response.body.cancel().catch(() => undefined);

      throw tooLarge(what, max);
    }

    chunks.push(chunk);
  }

  return Buffer.concat(chunks, seen);
}

function tooLarge(what: string, max: number): CLIError {
  return new CLIError(
    `Refusing ${escapeControls(what)}: it is larger than ${Math.round(max / (1024 * 1024))} MiB, which is more than an extension is.`
  );
}

/** A hash function an SRI string may name, strongest first. */
export const INTEGRITY_ALGORITHMS = ['sha512', 'sha384', 'sha256'] as const;

/** One of {@link INTEGRITY_ALGORITHMS}. */
export type IntegrityAlgorithm = (typeof INTEGRITY_ALGORITHMS)[number];

/** A digest to check bytes against. */
export interface Integrity {
  /** The hash function. */
  readonly algorithm: IntegrityAlgorithm;
  /** The digest, as lower case hex, whatever the origin spelled it as. */
  readonly hex: string;
}

/** How many bytes each algorithm's digest is, which is what makes a truncated one refusable. */
const DIGEST_BYTES: Record<IntegrityAlgorithm, number> = { sha256: 32, sha384: 48, sha512: 64 };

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
export function parseIntegrity(
  text: string,
  allowed: readonly IntegrityAlgorithm[] = INTEGRITY_ALGORITHMS
): Integrity | undefined {
  const found = new Map<IntegrityAlgorithm, string>();

  for (const token of text.split(/\s+/)) {
    const match = /^(sha512|sha384|sha256)-([A-Za-z0-9+/]+={0,2})(?:\?\S*)?$/.exec(token);
    const algorithm = match?.[1] as IntegrityAlgorithm | undefined;

    if (!algorithm || !allowed.includes(algorithm) || found.has(algorithm)) {
      continue;
    }

    const bytes = Buffer.from(match![2]!, 'base64');

    if (bytes.length === DIGEST_BYTES[algorithm]) {
      found.set(algorithm, bytes.toString('hex'));
    }
  }

  for (const algorithm of INTEGRITY_ALGORITHMS) {
    const hex = found.get(algorithm);

    if (hex !== undefined) {
      return { algorithm, hex };
    }
  }

  return undefined;
}

/**
 * The digest of some bytes.
 *
 * @param bytes - What to hash.
 * @param algorithm - With which function.
 * @returns Lower case hex.
 */
export function digestOf(bytes: Uint8Array, algorithm: IntegrityAlgorithm): string {
  return createHash(algorithm).update(bytes).digest('hex');
}

/**
 * Whether some bytes hash to a digest.
 *
 * @param bytes - What was received.
 * @param integrity - What it should be.
 * @returns Whether it is.
 */
export function matchesIntegrity(bytes: Uint8Array, integrity: Integrity): boolean {
  return digestOf(bytes, integrity.algorithm) === integrity.hex;
}

/**
 * Writes a digest as an SRI string, which is how a record keeps one.
 *
 * @param integrity - The digest.
 * @returns `sha512-<base64>`.
 */
export function formatIntegrity(integrity: Integrity): string {
  return `${integrity.algorithm}-${Buffer.from(integrity.hex, 'hex').toString('base64')}`;
}
