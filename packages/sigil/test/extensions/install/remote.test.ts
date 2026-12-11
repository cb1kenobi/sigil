import { installExtension } from '../../../src/extensions/install/index.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, readRecords, sigilPkg, sri, withoutNpmConfig } from './helpers.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Installing from an https URL and from the npm registry, with no network:
 * `fetch` is replaced by a table of what each address would answer, and the
 * tarballs are real ones built here, so what passes goes through the real
 * reader and the real store.
 */

let dir: string;

/** Every address the code under test asked for, with what it sent. */
let asked: { headers: Record<string, string>; redirect: string | undefined; url: string }[];

/** What an address answers with, as a function so a test can vary it. */
let routes: Map<string, () => Response>;

beforeEach(() => {
  dir = join(tempDir('sigil-ext-remote-'), 'extensions');
  asked = [];
  routes = new Map();
  withoutNpmConfig();

  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push({
      headers: (init?.headers ?? {}) as Record<string, string>,
      redirect: init?.redirect,
      url,
    });

    const route = routes.get(url);

    return route ? route() : answer('not found', { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** What the registry says about one version of a package. */
function version(tarball: string, bytes: Buffer, integrity = sri(bytes)): object {
  return { dist: { integrity, tarball } };
}

/** Teaches the stub a package: its packument, and one tarball per version. */
function publish(
  name: string,
  versions: Record<string, Member[]>,
  tags: Record<string, string> = {}
): Record<string, Buffer> {
  const tarballs: Record<string, Buffer> = {};
  const listed: Record<string, object> = {};

  for (const [v, members] of Object.entries(versions)) {
    const bytes = tgz(members);
    const url = `https://registry.npmjs.org/${name}/-/${name.replace(/^@.*\//, '')}-${v}.tgz`;

    tarballs[v] = bytes;
    listed[v] = version(url, bytes);
    routes.set(url, () => answer(bytes));
  }

  const latest = Object.keys(versions).at(-1);

  routes.set(`https://registry.npmjs.org/${encodeURIComponent(name)}`, () =>
    answer(JSON.stringify({ 'dist-tags': { latest, ...tags }, name, versions: listed }))
  );

  return tarballs;
}

/** The installed record of a mount. */
function record(mount: string): Record<string, unknown> {
  return readRecords(dir)[mount]!;
}

describe('installExtension() from npm', () => {
  it('should ask for the packument by its scoped URL, in the abbreviated form', async () => {
    publish('@acme/deploy', { '1.0.0': sigilPkg('@acme/deploy', '1.0.0') });

    await installExtension('@acme/deploy', { dir });

    expect(asked[0]!.url).toBe('https://registry.npmjs.org/%40acme%2Fdeploy');
    expect(asked[0]!.headers.accept).toContain('application/vnd.npm.install-v1+json');
  });

  it('should install latest for a bare name, and record the spec as typed and the integrity it matched', async () => {
    const tarballs = publish('@acme/deploy', {
      '1.0.0': sigilPkg('@acme/deploy', '1.0.0'),
      '1.4.0': sigilPkg('@acme/deploy', '1.4.0'),
    });

    const installed = await installExtension('@acme/deploy', { dir });

    expect(installed.mount).toBe('deploy');
    expect(record('deploy')).toEqual({
      format: 1,
      kind: 'sigil',
      linked: false,
      name: '@acme/deploy',
      path: '1.4.0',
      source: {
        integrity: sri(tarballs['1.4.0']!),
        registry: 'https://registry.npmjs.org',
        spec: '@acme/deploy',
        type: 'npm',
      },
      version: '1.4.0',
    });
  });

  it('should install npm:~name with a --name, and refuse a mount that starts with a ~ without one', async () => {
    publish('~tilde', { '1.0.0': sigilPkg('~tilde', '1.0.0') });

    await expect(installExtension('npm:~tilde', { dir })).rejects.toThrow(
      /cannot be the name of an extension.*--name/
    );

    const installed = await installExtension('npm:~tilde', { dir, name: 'tilde' });

    expect(installed.mount).toBe('tilde');
    expect(record('tilde')).toMatchObject({ name: '~tilde', source: { spec: '~tilde' } });
  });

  it('should install the newest 1.x for a spec npm reads loosely, vv1', async () => {
    publish('thing', {
      '1.0.0': sigilPkg('thing', '1.0.0'),
      '1.9.0': sigilPkg('thing', '1.9.0'),
      '2.0.0': sigilPkg('thing', '2.0.0'),
    });

    await installExtension('thing@vv1', { dir });

    expect(record('thing')).toMatchObject({ version: '1.9.0' });
  });

  it('should install an exact version, a range, and a tag', async () => {
    publish(
      'thing',
      {
        '1.0.0': sigilPkg('thing', '1.0.0'),
        '1.2.3': sigilPkg('thing', '1.2.3'),
        '1.9.0': sigilPkg('thing', '1.9.0'),
        '2.0.0': sigilPkg('thing', '2.0.0'),
        '3.0.0-next.1': sigilPkg('thing', '3.0.0-next.1'),
      },
      { latest: '2.0.0', next: '3.0.0-next.1' }
    );

    const cases: [string, string][] = [
      ['thing@1.2.3', '1.2.3'],
      ['thing@^1', '1.9.0'],
      ['thing@~1.2', '1.2.3'],
      ['thing@next', '3.0.0-next.1'],
      ['thing@latest', '2.0.0'],
      ['thing', '2.0.0'],
    ];

    for (const [spec, expected] of cases) {
      await installExtension(spec, { dir });
      expect(record('thing').version, spec).toBe(expected);
      expect(record('thing').source, spec).toMatchObject({ spec, type: 'npm' });
    }
  });

  it('should say what a spec matched nothing among', async () => {
    publish('thing', { '1.0.0': sigilPkg('thing', '1.0.0') }, { next: '1.0.0' });

    await expect(installExtension('thing@^9', { dir })).rejects.toThrow(
      /No version of thing matches "\^9"\. It has 1 version and the tags latest, next\./
    );
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  it('should say a package does not exist', async () => {
    await expect(installExtension('ghost', { dir })).rejects.toThrow(
      /registry has no package called ghost/
    );
  });

  it('should refuse a tarball that is not what the registry says it hashes to, and leave nothing', async () => {
    const tarballs = publish('thing', { '1.0.0': sigilPkg('thing', '1.0.0') });
    const other = tgz(sigilPkg('thing', '1.0.0', { description: 'swapped on the way' }));

    routes.set('https://registry.npmjs.org/thing/-/thing-1.0.0.tgz', () => answer(other));

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      new RegExp(`expected ${sri(tarballs['1.0.0']!).replace(/[+/]/g, '\\$&')}`)
    );
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  it('should refuse a version with no integrity, since npm installs are never unverified', async () => {
    const bytes = tgz(sigilPkg('old', '1.0.0'));

    routes.set('https://registry.npmjs.org/old', () =>
      answer(
        JSON.stringify({
          'dist-tags': { latest: '1.0.0' },
          versions: {
            '1.0.0': {
              dist: {
                shasum: 'a'.repeat(40),
                tarball: 'https://registry.npmjs.org/old/-/old-1.0.0.tgz',
              },
            },
          },
        })
      )
    );
    routes.set('https://registry.npmjs.org/old/-/old-1.0.0.tgz', () => answer(bytes));

    await expect(installExtension('old', { dir })).rejects.toThrow(
      /publishes no sha512, sha384 or sha256 integrity/
    );
    // the tarball was never asked for
    expect(asked.map((a) => a.url)).toEqual(['https://registry.npmjs.org/old']);
  });

  it('should refuse a tarball URL that is not https', async () => {
    routes.set('https://registry.npmjs.org/plain', () =>
      answer(
        JSON.stringify({
          'dist-tags': { latest: '1.0.0' },
          versions: { '1.0.0': version('http://registry.npmjs.org/plain.tgz', Buffer.from('x')) },
        })
      )
    );

    await expect(installExtension('plain', { dir })).rejects.toThrow(/has no https tarball/);
  });

  it("should refuse a --integrity that is not the registry's", async () => {
    publish('thing', { '1.0.0': sigilPkg('thing', '1.0.0') });

    await expect(
      installExtension('thing', { dir, integrity: sri(Buffer.from('other')) })
    ).rejects.toThrow(/does not have the integrity you gave/);
  });

  it("should check a --integrity by another algorithm against the tarball, since the registry's is sha512", async () => {
    const tarballs = publish('thing', { '1.0.0': sigilPkg('thing', '1.0.0') });

    const ok = await installExtension('thing', {
      dir,
      integrity: sri(tarballs['1.0.0']!, 'sha256'),
    });

    expect(ok.record.name).toBe('thing');

    await expect(
      installExtension('thing', {
        dir,
        force: true,
        integrity: sri(Buffer.from('other'), 'sha256'),
      })
    ).rejects.toThrow(/does not have the integrity you gave/);
  });

  it('should say the registry could not be reached, with the reason', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed', {
        cause: new Error('getaddrinfo ENOTFOUND registry.npmjs.org'),
      });
    });

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      /Could not reach https:\/\/registry.npmjs.org\/thing \(getaddrinfo ENOTFOUND registry.npmjs.org\)/
    );
  });

  it('should refuse a registry answer that is not JSON', async () => {
    routes.set('https://registry.npmjs.org/thing', () => answer('<html>sign in</html>'));

    await expect(installExtension('thing', { dir })).rejects.toThrow(/not JSON/);
  });

  it('should follow the redirect a tarball URL answers with, and refuse one that leaves https', async () => {
    publish('thing', { '1.0.0': sigilPkg('thing', '1.0.0') });

    // a CDN hop that stays on https
    const bytes = tgz(sigilPkg('thing', '1.0.0'));

    routes.set('https://registry.npmjs.org/thing', () =>
      answer(
        JSON.stringify({
          'dist-tags': { latest: '1.0.0' },
          versions: {
            '1.0.0': version('https://registry.npmjs.org/thing/-/thing-1.0.0.tgz', bytes),
          },
        })
      )
    );
    routes.set('https://registry.npmjs.org/thing/-/thing-1.0.0.tgz', () =>
      answer(bytes, { url: 'https://cdn.example/thing-1.0.0.tgz' })
    );
    await installExtension('thing', { dir });
    expect(asked.at(-1)!.redirect).toBe('follow');

    routes.set('https://registry.npmjs.org/thing/-/thing-1.0.0.tgz', () =>
      answer(bytes, { url: 'http://cdn.example/thing-1.0.0.tgz' })
    );
    await expect(installExtension('thing', { dir, force: true }), 'downgraded').rejects.toThrow(
      /which is not https/
    );
  });
});

describe('installExtension() from an https URL', () => {
  const URL_ = 'https://downloads.example/releases/ext-1.0.0.tgz';

  it('should install it verified when an integrity is given, and record that', async () => {
    const bytes = tgz(sigilPkg('@acme/ext', '1.0.0'));

    routes.set(URL_, () => answer(bytes));
    await installExtension(URL_, { dir, integrity: sri(bytes) });

    expect(record('ext').source).toEqual({ integrity: sri(bytes), type: 'url', url: URL_ });
  });

  it('should install it unverified without one, and say so in the record by leaving the integrity out', async () => {
    routes.set(URL_, () => answer(tgz(sigilPkg('@acme/ext', '1.0.0'))));
    await installExtension(URL_, { dir });

    expect(record('ext').source).toEqual({ type: 'url', url: URL_ });
  });

  describe('an address that carries a token in its query', () => {
    const SIGNED = `${URL_}?sig=hunter2&exp=1`;

    it('should fetch with the query and record and print it without', async () => {
      routes.set(SIGNED, () => answer(tgz(sigilPkg('@acme/ext', '1.0.0'))));

      const installed = await installExtension(SIGNED, { dir });

      expect(asked.map((a) => a.url)).toEqual([SIGNED]);
      expect(record('ext').source).toEqual({ type: 'url', url: `${URL_}?…` });
      expect(JSON.stringify(installed)).not.toContain('hunter2');
      expect(readFileSync(join(dir, 'ext', 'extension.json'), 'utf-8')).not.toContain('hunter2');
    });

    it('should not print it when the server says no', async () => {
      routes.set(SIGNED, () => answer('gone', { status: 403 }));

      await expect(installExtension(SIGNED, { dir })).rejects.toThrow(`${URL_}?… answered 403`);
    });

    it('should not print it when the server cannot be reached', async () => {
      vi.stubGlobal('fetch', async () => {
        throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND') });
      });

      const failure = await installExtension(SIGNED, { dir }).catch((error: Error) => error);

      expect((failure as Error).message).toContain(`Could not reach ${URL_}?…`);
      expect((failure as Error).message).not.toContain('hunter2');
    });

    it('should not print it when the engine quotes the address in its own message', async () => {
      vi.stubGlobal('fetch', async (url: string) => {
        throw new TypeError(`Failed to parse URL from ${url}`);
      });

      const failure = await installExtension(SIGNED, { dir }).catch((error: Error) => error);

      expect((failure as Error).message).toContain(`Could not reach ${URL_}?…`);
      expect((failure as Error).message).not.toContain('hunter2');
    });

    it('should not print it when the body is too large', async () => {
      routes.set(SIGNED, () =>
        answer('x', { headers: { 'content-length': String(500 * 1024 * 1024) } })
      );

      const failure = await installExtension(SIGNED, { dir }).catch((error: Error) => error);

      expect((failure as Error).message).toMatch(/larger than 128 MiB/);
      expect((failure as Error).message).not.toContain('hunter2');
    });
  });

  it('should not echo a URL given as a package version, which is refused as a spec', async () => {
    const failure = await installExtension('thing@https://user:hunter2@example.com/x?sig=hunter2', {
      dir,
    }).catch((error: Error) => error);

    // refused as not a spec before the registry is asked, and without the credential
    expect((failure as Error).message).toMatch(/is not a version, a tag or a range/);
    expect((failure as Error).message).not.toContain('hunter2');
    expect(asked).toEqual([]);
  });

  it('should refuse credentials in the address before asking the network', async () => {
    await expect(
      installExtension('https://user:hunter2@downloads.example/ext.tgz', { dir })
    ).rejects.toThrow(/credentials/);
    expect(asked).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });

  it('should refuse a download that is not what it was told, before parsing it', async () => {
    routes.set(URL_, () => answer(tgz(sigilPkg('@acme/ext', '1.0.0'))));

    await expect(
      installExtension(URL_, { dir, integrity: sri(Buffer.from('else')) })
    ).rejects.toThrow(/does not match the sha512 digest it was given/);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  it('should follow a redirect, which a GitHub release URL always has', async () => {
    const bytes = tgz(sigilPkg('@acme/ext', '1.0.0'));

    routes.set(URL_, () => answer(bytes, { url: 'https://objects.example/abc' }));
    await installExtension(URL_, { dir });

    expect(asked[0]!.redirect).toBe('follow');
  });

  it('should refuse a redirect that leaves https, even unverified', async () => {
    routes.set(URL_, () =>
      answer(tgz(sigilPkg('@acme/ext', '1.0.0')), { url: 'http://x.example/a' })
    );

    await expect(installExtension(URL_, { dir })).rejects.toThrow(/which is not https/);
  });

  it('should say what the server answered when it is not a success', async () => {
    routes.set(URL_, () => answer('gone', { status: 410 }));

    await expect(installExtension(URL_, { dir })).rejects.toThrow(/answered 410/);
  });

  it('should refuse plain http without asking the network', async () => {
    await expect(installExtension('http://downloads.example/ext.tgz', { dir })).rejects.toThrow(
      /only https URLs/
    );
    expect(asked).toEqual([]);
  });

  it('should refuse a download larger than an extension is', async () => {
    routes.set(URL_, () =>
      answer('x', { headers: { 'content-length': String(500 * 1024 * 1024) } })
    );

    await expect(installExtension(URL_, { dir })).rejects.toThrow(/larger than 128 MiB/);
  });
});
