import {
  digestOf,
  formatIntegrity,
  hasCredentials,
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
