import {
  digestOf,
  formatIntegrity,
  hasCredentials,
  isAddress,
  redactGitUrl,
  matches,
  parseIntegrity,
  readBody,
  redactUrl,
  timedFetch,
} from '../../../src/extensions/install/download.js';
import { answer, sri } from './helpers.js';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('redactUrl()', () => {
  it.each([
    ['https://example.com/a/ext.tgz', 'https://example.com/a/ext.tgz'],
    ['https://example.com/a/ext.tgz?sig=abc', 'https://example.com/a/ext.tgz?…'],
    ['https://example.com/a?', 'https://example.com/a?…'],
    ['https://example.com/a#frag', 'https://example.com/a#…'],
    ['https://example.com/a?x=1#frag', 'https://example.com/a?…#…'],
    ['https://example.com?sig=abc', 'https://example.com?…'],
    ['https://user:pw@example.com/a', 'https://…@example.com/a'],
    ['https://token@example.com:8443/a?k=v', 'https://…@example.com:8443/a?…'],
    ['https://example.com/@scope/a', 'https://example.com/@scope/a'],
    ['https://example.com/a?email=x@y', 'https://example.com/a?…'],
    ['git+ssh://git@github.com/a/b.git', 'git+ssh://…@github.com/a/b.git'],
    ["'https://user:pw@example.com/a?k=v'", "'https://…@example.com/a?…"],
    ['see https://user:pw@example.com/a', 'see https://…@example.com/a'],
    ['https://user:p?ss#x@example.com/a', 'https://…@example.com/a'],
    ['npm:foo@1', 'npm:foo@1'],
  ])('should print %s as %s', (url, shown) => {
    expect(redactUrl(url)).toBe(shown);
  });

  it('should read the authority with tabs and newlines removed, as the URL parser does', () => {
    expect(redactUrl('https://\t/user:pw@example.com/a')).toBe('https:///…@example.com/a');
    expect(hasCredentials('https://\n\\user:pw@example.com/a')).toBe(true);
  });

  it('should read the authority past a control character or a space at either end', () => {
    expect(redactUrl('\u0000https://user:pw@example.com/a')).toBe('https://…@example.com/a');
    expect(hasCredentials(' https://user:pw@example.com/a ')).toBe(true);
  });

  it('should leave text that is not a URL alone but for what follows a ? or #', () => {
    expect(redactUrl('deploy@^1')).toBe('deploy@^1');
    expect(redactUrl('a?b')).toBe('a?…');
  });

  // every way the WHATWG parser reads userinfo for a special scheme, checked
  // against `new URL()` rather than assumed, because the scheme's colon may be
  // followed by two slashes, one, none, backslashes or a mix
  it.each([
    ['https:user:pw@example.com/a', 'https:…@example.com/a'],
    ['https:token@example.com/a', 'https:…@example.com/a'],
    ['https:/user:pw@example.com/a', 'https:/…@example.com/a'],
    ['https:\\user:pw@example.com/a', 'https:\\…@example.com/a'],
    ['https:\\\\user:pw@example.com/a', 'https:\\\\…@example.com/a'],
    ['https:/\\user:pw@example.com/a', 'https:/\\…@example.com/a'],
    ['https:///user:pw@example.com/a', 'https:///…@example.com/a'],
    ['HTTPS:user:pw@example.com/a', 'HTTPS:…@example.com/a'],
    ['http:user:pw@example.com/a', 'http:…@example.com/a'],
    ['ws:user:pw@example.com/a', 'ws:…@example.com/a'],
    ['wss:user:pw@example.com/a', 'wss:…@example.com/a'],
    ['ftp:user:pw@example.com/a', 'ftp:…@example.com/a'],
    ['https:user:pw@example.com/a?k=v', 'https:…@example.com/a?…'],
    ['https:user:pw@example.com', 'https:…@example.com'],
  ])('should hide the credentials in %s, which the URL parser reads as userinfo', (url, shown) => {
    expect(new URL(url).password || new URL(url).username).not.toBe('');
    expect(redactUrl(url)).toBe(shown);
    expect(hasCredentials(url)).toBe(true);
  });

  it.each([
    ['https:example.com/a@b', 'https:example.com/a@b'],
    ['https:example.com/a?x=y', 'https:example.com/a?…'],
    ['https:example.com', 'https:example.com'],
    ['https:', 'https:'],
    ['C:\\Users\\a', 'C:\\Users\\a'],
    ['C:\\@scope\\a', 'C:\\@scope\\a'],
    ['C:/@scope/a', 'C:/@scope/a'],
    ['C:foo@bar', 'C:foo@bar'],
    ['C:foo', 'C:foo'],
    ['mailto:a@example.com', 'mailto:a@example.com'],
    ['git:a@example.com/r', 'git:a@example.com/r'],
    ['file:a@example.com/r', 'file:a@example.com/r'],
    ['npm:foo@1', 'npm:foo@1'],
  ])('should leave %s readable, which is no userinfo', (url, shown) => {
    expect(redactUrl(url)).toBe(shown);
    expect(hasCredentials(url)).toBe(false);
  });

  it('should find a slashless address in the middle of a line', () => {
    expect(redactUrl('see https:user:pw@example.com/a')).toBe('see https:…@example.com/a');
  });

  it('should hide credentials after a scheme that has slashes, whatever the scheme is', () => {
    expect(redactUrl('git+https://user:pw@example.com/r.git')).toBe(
      'git+https://…@example.com/r.git'
    );
    expect(redactUrl('a://user:pw@example.com/r')).toBe('a://…@example.com/r');
    expect(redactUrl('file://user@example.com/r')).toBe('file://…@example.com/r');
  });

  // a backslash ends the authority of a special scheme and is part of the
  // userinfo of any other, which is what \`new URL()\` says and what
  // \`hasCredentials()\` follows
  it.each([
    ['ssh://SECRET:P\\W@example.com/r', 'ssh://…@example.com/r'],
    ['foo://us\\er:SECRET@example.com/r', 'foo://…@example.com/r'],
    ['c://SECRET\\x:pw@example.com/r', 'c://…@example.com/r'],
  ])('should hide the userinfo of %s, a backslash in it included', (url, shown) => {
    expect(decodeURIComponent(new URL(url).username + new URL(url).password)).toContain('SECRET');
    expect(hasCredentials(url)).toBe(true);
    expect(redactUrl(url)).toBe(shown);
  });

  it('should not read an authority past the backslash that ends it, for a special scheme', () => {
    expect(new URL('https://example.com\\x@y').username).toBe('');
    expect(redactUrl('https://example.com\\x@y')).toBe('https://example.com\\x@y');
    expect(hasCredentials('https://example.com\\x@y')).toBe(false);
  });

  it.each([
    'The registry follows: use name@1.2.3',
    'Windows: a@example.com',
    'allows:foo@bar',
    'news:alice@example.com',
    'sftp-ish ftp-like:a@b',
    'https://example.com/ws:a@b',
  ])('should leave a scheme that ends a word alone: %s', (text) => {
    expect(redactUrl(text)).toBe(text);
  });

  it('should keep the git rule for an address with no slashes', () => {
    expect(redactGitUrl('ssh://git@example.com/r?x=1')).toBe('ssh://git@example.com/r?…');
    expect(redactGitUrl('ssh://git:pw@example.com/r')).toBe('ssh://…@example.com/r');
    expect(redactGitUrl('https:user:pw@example.com/r')).toBe('https:…@example.com/r');
  });

  // the first five of these were quadratic, and so were the last two, which are `strip()`'s: a pattern
  // that may start at any offset of a word
  // scans to the end of it from every one, and a head with no `@` after it scans to the next
  // slash. The sizes are ones the old pattern took seconds to ten over (`'a'.repeat(100_000)`
  // was four, and the million characters SIG-1067 first asked for is minutes, too long to
  // fail a suite by). The bound is a second for what a linear pass does in milliseconds, so
  // a loaded runner cannot fail it and a quadratic one cannot pass it
  it.each([
    ['a long word with no colon', () => 'a'.repeat(250_000)],
    ['a long word of dots and letters', () => 'a.'.repeat(60_000)],
    ['a run of schemes', () => 'ws:'.repeat(60_000) + 'https:'.repeat(30_000)],
    ['a run of slashless special schemes in words', () => 'https:a '.repeat(40_000)],
    ['the same with the only @ behind a slash', () => `${'https:a '.repeat(40_000)}/@`],
    ['a run of schemes with a slash and nothing to hide', () => 'ab:/ '.repeat(100_000)],
    ['a run of non-special schemes with no @', () => 'ssh://a\\'.repeat(100_000)],
    ['a run of words led by digits', () => 'a1'.repeat(60_000)],
    ['a long run of spaces inside', () => `x${' '.repeat(100_000)}x`],
    // a space after each lets every one start a match, and the userinfo stops at it
    ['a run of slashless schemes, each followed by a space', () => 'ws: '.repeat(60_000)],
    ['a run of https: with a space after each', () => 'https: '.repeat(30_000)],
    ['a long run of controls inside', () => `x${'\u0001'.repeat(100_000)}x`],
  ])('should take no time over %s', (_, input) => {
    const text = input();
    const started = performance.now();

    // with an @ at the end, which is what sends redactUrl() into the loop that looks for userinfo
    for (const line of [text, `${text}/@`]) {
      redactUrl(line);
      hasCredentials(line);
      isAddress(line);
    }

    expect(performance.now() - started).toBeLessThan(1000);
  });

  // every spelling of an authority the parser reads, put together from the parts rather than
  // listed, so that a combination nobody wrote down is checked as well
  it('should print no secret the URL parser reads as userinfo, for any spelling of it', () => {
    const schemes = [
      'https:',
      'HTTP:',
      'ws:',
      'wss:',
      'ftp:',
      'ssh:',
      'git+https:',
      'a1+b.c-d:',
      'file:',
    ];
    const slashes = ['', '/', '\\', '//', '/\\', '\\\\', '///'];
    const infos = ['SECRET', 'SECRET:pw', 'u:SECRET', 'SECRET%40x', 'a@SECRET'];
    const after = ['@example.com/a', '@example.com', '@example.com/a?k=v#f'];
    let parsed = 0;

    for (const scheme of schemes) {
      for (const slash of slashes) {
        for (const info of infos) {
          for (const rest of after) {
            const url = `${scheme}${slash}${info}${rest}`;
            let user: URL;
            try {
              user = new URL(url);
            } catch {
              continue;
            }
            if (!user.username && !user.password) {
              continue;
            }
            parsed++;
            expect(redactUrl(url), url).not.toContain('SECRET');
            expect(hasCredentials(url), url).toBe(true);
            expect(isAddress(url), url).toBe(true);
          }
        }
      }
    }
    // a vacuous loop is one the parser refused every spelling of
    expect(parsed).toBeGreaterThan(200);
  });

  it('should still hide what is at the end of a very long line', () => {
    const line = `${'x '.repeat(200_000)}https:user:pw@example.com/a`;

    expect(redactUrl(line)).toBe(`${'x '.repeat(200_000)}https:…@example.com/a`);
  });

  it('should not run the userinfo of a scheme with no slash across a space', () => {
    expect(redactUrl('use https: or mail a@b')).toBe('use https: or mail a@b');
    // a slash still anchors it, as it did before
    expect(redactUrl('https://a b@example.com/x')).toBe('https://…@example.com/x');
  });

  it('should take the userinfo to its last @, as the URL parser does', () => {
    expect(new URL('https:a@b@example.com/x').host).toBe('example.com');
    expect(redactUrl('https:a@b@example.com/x')).toBe('https:…@example.com/x');
  });

  // generous on purpose: a password may hold a `?` or `#`, and a line of text
  // costs little to over-redact. The price is the host of a URL with no path
  // and an `@` in its query, which is not userinfo to a parser
  it('should hide the host of an address with an @ in its query and no path, and nothing else', () => {
    expect(hasCredentials('https://example.com?mail=a@b')).toBe(false);
    expect(redactUrl('https://example.com?mail=a@b')).toBe('https://…@b');
    expect(redactUrl('https://example.com/p?mail=a@b')).toBe('https://example.com/p?…');
    expect(redactUrl('https:example.com/p?mail=a@b')).toBe('https:example.com/p?…');
  });
});

describe('isAddress()', () => {
  it.each([
    'https://example.com',
    'https:user:pw@example.com',
    'https:',
    'HTTP:example.com',
    'ws:a',
    'ssh://git@example.com/r',
    'git+https://example.com/r',
    'a://x',
    'C://x',
    'see https:user@example.com',
    '-ftp:/ x',
  ])('should read %j as an address', (text) => {
    expect(isAddress(text)).toBe(true);
  });

  it.each([
    '',
    'C:\\Users\\x',
    'C:/x',
    'C:foo@bar',
    '/srv/ext?x#y',
    './ws:thing',
    'npm:foo@1',
    'mailto:a@example.com',
    'git:a@example.com',
    'follows: a@b',
    'cli-auth',
    '@acme/cli-auth',
  ])('should not read %j as one, so a path is shown whole', (text) => {
    expect(isAddress(text)).toBe(false);
  });

  // whatever redactUrl() hides the userinfo of is an address, which is what lets a caller
  // ask first and redact only what is one
  it('should find an address wherever redactUrl() would hide the userinfo of one', () => {
    for (const scheme of ['https:', 'ws:', 'ftp:', 'ssh://', 'git+https://', 'a://', 'C://']) {
      expect(redactUrl(`${scheme}user:pw@example.com/a`)).toContain('…@');
      expect(isAddress(`${scheme}user:pw@example.com/a`)).toBe(true);
    }
  });
});

describe('hasCredentials()', () => {
  it('should read the authority the way a URL parser does', () => {
    expect(hasCredentials('https://example.com/a@b')).toBe(false);
    expect(hasCredentials('https://example.com?a@b')).toBe(false);
    expect(hasCredentials('https://example.com#a@b')).toBe(false);
    expect(hasCredentials('https://a@example.com')).toBe(true);
    expect(hasCredentials('https:\\\\a@example.com')).toBe(true);
    expect(new URL('https:\\\\a@example.com').username).toBe('a');
  });

  it.each([
    'https:user@example.com',
    'https:/user@example.com',
    'https:\\user:pw@example.com',
    'https:\\\\user@example.com',
    'https:///user@example.com',
    'HTTP:user@example.com',
    'ws:user@example.com',
    'wss:user@example.com',
    'ftp:user@example.com',
    'https:@example.com',
    'git://user@example.com/r',
    'git+https://user@example.com/r',
    ' \thttps:user@example.com ',
  ])('should find the userinfo in %j', (url) => {
    expect(hasCredentials(url)).toBe(true);
  });

  it.each([
    'https:example.com/a@b',
    'https:example.com?a@b',
    'https:example.com#a@b',
    'https://example.com\\@b',
    'https:user\\@example.com',
    'C:foo@bar',
    'C:\\x@y',
    'git:user@example.com',
    'git:\\\\user@example.com',
    'git:///user@example.com',
    'git+https:user@example.com',
    'mailto:a@example.com',
  ])('should find none in %j', (url) => {
    expect(hasCredentials(url)).toBe(false);
  });
});

/**
 * The download kernel, which `sigil package` and the installer both read.
 * No network: `fetch` is stubbed with what each origin would answer.
 */
describe('parseIntegrity()', () => {
  const bytes = Buffer.from('hello');

  it('should read an SRI string into the digest it names', () => {
    expect(parseIntegrity(sri(bytes))).toEqual({
      algorithm: 'sha512',
      hex: createHash('sha512').update(bytes).digest('hex'),
    });
  });

  it('should prefer the strongest algorithm present, whatever the order', () => {
    expect(
      parseIntegrity(`${sri(bytes, 'sha256')} ${sri(bytes, 'sha512')} ${sri(bytes, 'sha384')}`)
        ?.algorithm
    ).toBe('sha512');
    expect(parseIntegrity(`${sri(bytes, 'sha256')} ${sri(bytes, 'sha384')}`)?.algorithm).toBe(
      'sha384'
    );
  });

  it('should skip a digest that is the wrong length, and one that is not base64', () => {
    const short = `sha512-${Buffer.alloc(10).toString('base64')}`;

    expect(parseIntegrity(`${short} ${sri(bytes, 'sha256')}`)?.algorithm).toBe('sha256');
    expect(parseIntegrity(short)).toBeUndefined();
    expect(parseIntegrity('sha512-!!!!')).toBeUndefined();
  });

  it('should read nothing from sha1 or an unknown algorithm, so there is nothing weak to check against', () => {
    expect(parseIntegrity(`sha1-${Buffer.alloc(20).toString('base64')}`)).toBeUndefined();
    expect(parseIntegrity('md5-abc=')).toBeUndefined();
    expect(parseIntegrity('')).toBeUndefined();
  });

  it('should ignore the options after a ?', () => {
    expect(parseIntegrity(`${sri(bytes)}?ct=application/gzip`)?.algorithm).toBe('sha512');
  });

  it('should accept only the algorithms the caller allows', () => {
    expect(parseIntegrity(sri(bytes, 'sha256'), ['sha512'])).toBeUndefined();
    expect(parseIntegrity(`${sri(bytes, 'sha256')} ${sri(bytes)}`, ['sha512'])?.algorithm).toBe(
      'sha512'
    );
  });

  it('should write back what it read', () => {
    expect(formatIntegrity(parseIntegrity(sri(bytes))!)).toBe(sri(bytes));
  });
});

describe('matches() and digestOf()', () => {
  it('should say whether bytes hash to a digest', () => {
    const integrity = parseIntegrity(sri(Buffer.from('a')))!;

    expect(matches(Buffer.from('a'), integrity)).toBe(true);
    expect(matches(Buffer.from('b'), integrity)).toBe(false);
    expect(digestOf(Buffer.from('a'), 'sha256')).toBe(
      createHash('sha256').update('a').digest('hex')
    );
  });
});

describe('timedFetch()', () => {
  it('should pass the redirect policy and a deadline to fetch', async () => {
    const fetch = vi.fn(async () => answer('ok'));

    vi.stubGlobal('fetch', fetch);
    await timedFetch('https://example.com/a', {
      headers: { accept: 'x' },
      redirect: 'error',
      timeout: 5000,
    });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('https://example.com/a');
    expect(init.redirect).toBe('error');
    expect(init.headers).toEqual({ accept: 'x' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('should refuse a URL that is not https without asking the network', async () => {
    const fetch = vi.fn();

    vi.stubGlobal('fetch', fetch);

    for (const url of ['http://example.com/a', 'file:///etc/passwd', 'ftp://example.com/a']) {
      await expect(timedFetch(url, { redirect: 'follow', timeout: 1000 }), url).rejects.toThrow(
        /only https URLs are fetched/
      );
    }

    expect(fetch).not.toHaveBeenCalled();
  });

  it('should refuse a followed redirect that ended somewhere that is not https', async () => {
    vi.stubGlobal('fetch', async () => answer('ok', { url: 'http://elsewhere.example/a' }));

    await expect(
      timedFetch('https://example.com/a', { redirect: 'follow', timeout: 1000 })
    ).rejects.toThrow(/redirected to http:\/\/elsewhere.example\/a, which is not https/);
  });

  it('should not print the query of a redirect it refuses, which is where a signed address is', async () => {
    vi.stubGlobal('fetch', async () =>
      answer('ok', { url: 'http://elsewhere.example/a?sig=hunter2' })
    );

    const failure = await timedFetch('https://example.com/a?token=hunter2', {
      redirect: 'follow',
      timeout: 1000,
    }).catch((error: Error) => error);

    expect((failure as Error).message).toMatch(/which is not https/);
    expect((failure as Error).message).not.toContain('hunter2');
  });

  it('should allow a followed redirect that stayed on https', async () => {
    vi.stubGlobal('fetch', async () => answer('ok', { url: 'https://cdn.example/a' }));

    await expect(
      timedFetch('https://example.com/a', { redirect: 'follow', timeout: 1000 })
    ).resolves.toBeInstanceOf(Response);
  });

  it('should let fetch refuse a redirect when the policy is error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') });
    });

    await expect(
      timedFetch('https://example.com/a', { redirect: 'error', timeout: 1000 })
    ).rejects.toThrow('fetch failed');
  });
});

describe('timedFetch() with a bearer', () => {
  const redirectTo = (location: string, status = 302): Response =>
    answer('', { headers: { location }, status });

  it('should ask for the token of every address, and send it as the one header of that request', async () => {
    const seen: [string, unknown, unknown][] = [];

    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push([url, init.redirect, new Headers(init.headers).get('authorization')]);

      return url === 'https://a.test/x' ? redirectTo('https://b.test/y') : answer('ok');
    });

    const asked: string[] = [];

    await timedFetch('https://a.test/x', {
      bearer: (url) => {
        asked.push(url);

        return new URL(url).host === 'a.test' ? 'token-a' : undefined;
      },
      headers: { accept: 'x' },
      redirect: 'follow',
      timeout: 1000,
    });

    expect(asked).toEqual(['https://a.test/x', 'https://b.test/y']);
    // followed here, a hop at a time, so no hop can carry what the one before it had
    expect(seen).toEqual([
      ['https://a.test/x', 'manual', 'Bearer token-a'],
      ['https://b.test/y', 'manual', null],
    ]);
  });

  it('should send the token to the first address only when the policy is error', async () => {
    const fetch = vi.fn(async () => answer('ok'));

    vi.stubGlobal('fetch', fetch);
    await timedFetch('https://a.test/x', {
      bearer: () => 'token-a',
      redirect: 'error',
      timeout: 1000,
    });

    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];

    expect(init.redirect).toBe('error');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer token-a');
  });

  it('should refuse a redirect to http, to credentials and to a loop, and print none of the query', async () => {
    for (const [location, why] of [
      ['http://b.test/y?sig=hunter2', /redirected to http:\/\/b\.test\/y\?…, which is not https/],
      ['https://u:hunter2@b.test/y', /an address with credentials in it/],
    ] as const) {
      vi.stubGlobal('fetch', async () => redirectTo(location));

      const failure = await timedFetch('https://a.test/x', {
        bearer: () => 'token-a',
        redirect: 'follow',
        timeout: 1000,
      }).catch((error: Error) => error);

      expect((failure as Error).message).toMatch(why);
      expect((failure as Error).message).not.toMatch(/hunter2|token-a/);
    }

    let hops = 0;

    vi.stubGlobal('fetch', async () => redirectTo(`https://a.test/${hops++}`));
    await expect(
      timedFetch('https://a.test/x', { bearer: () => 'token-a', redirect: 'follow', timeout: 1000 })
    ).rejects.toThrow(/redirected more than 20 times/);
  });

  it('should return a redirect that names no address as it is', async () => {
    vi.stubGlobal('fetch', async () => answer('', { status: 302 }));

    const response = await timedFetch('https://a.test/x', {
      bearer: () => 'token-a',
      redirect: 'follow',
      timeout: 1000,
    });

    expect(response.status).toBe(302);
  });
});

describe('readBody()', () => {
  it('should read a body in full', async () => {
    expect((await readBody(answer('hello'), 100, 'x')).toString()).toBe('hello');
  });

  it('should refuse a body the response says is too large, before reading it', async () => {
    const response = answer('x'.repeat(50), { headers: { 'content-length': '50' } });

    await expect(readBody(response, 10, 'https://example.com/a')).rejects.toThrow(/larger than/);
  });

  it('should count what arrives when the response says nothing, or lies', async () => {
    const response = answer('x'.repeat(5000), { headers: { 'content-length': '3' } });

    await expect(readBody(response, 1024, 'a')).rejects.toThrow(/larger than/);
  });
});
