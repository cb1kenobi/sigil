import { installExtension } from '../../../src/extensions/install/index.js';
import {
  DEFAULT_REGISTRY,
  mirrorTarball,
  registryFor,
} from '../../../src/extensions/install/registry.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, sigilPkg, sri, withoutNpmConfig } from './helpers.js';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Which registry an npm install asks (SIG-1005): the `registry` option, then
 * `npm_config_@scope:registry`, then `npm_config_registry`, then npm's own. The
 * `.npmrc` half of it is in `npmrc.test.ts`.
 */

describe('registryFor()', () => {
  it('should be the npm registry when nothing says otherwise', () => {
    expect(registryFor('thing', undefined, {})).toBe(DEFAULT_REGISTRY);
    expect(registryFor('@acme/thing', undefined, {})).toBe(DEFAULT_REGISTRY);
  });

  it('should read npm_config_registry, in either case, and drop a trailing slash', () => {
    expect(registryFor('thing', undefined, { npm_config_registry: 'https://npm.acme.test/' })).toBe(
      'https://npm.acme.test'
    );
    expect(
      registryFor('thing', undefined, { NPM_CONFIG_REGISTRY: 'https://npm.acme.test//' })
    ).toBe('https://npm.acme.test');
  });

  it('should keep a path on the registry, which is where most private ones live', () => {
    expect(
      registryFor('thing', undefined, {
        npm_config_registry: 'https://acme.test/artifactory/api/npm/npm/',
      })
    ).toBe('https://acme.test/artifactory/api/npm/npm');
  });

  it('should prefer the lower case spelling when both are set', () => {
    const upperFirst = {
      NPM_CONFIG_REGISTRY: 'https://upper.test',
      npm_config_registry: 'https://lower.test',
    };
    const lowerFirst = {
      npm_config_registry: 'https://lower.test',
      NPM_CONFIG_REGISTRY: 'https://upper.test',
    };

    expect(registryFor('thing', undefined, upperFirst)).toBe('https://lower.test');
    expect(registryFor('thing', undefined, lowerFirst)).toBe('https://lower.test');
    expect(registryFor('thing', undefined, { ...upperFirst, npm_config_registry: '' })).toBe(
      'https://upper.test'
    );
  });

  it('should read an empty variable as unset', () => {
    expect(registryFor('thing', undefined, { npm_config_registry: '' })).toBe(DEFAULT_REGISTRY);
  });

  it("should use a scope's registry for that scope's packages and the general one for the rest", () => {
    const env = {
      'npm_config_@acme:registry': 'https://npm.acme.test',
      npm_config_registry: 'https://mirror.test',
    };

    expect(registryFor('@acme/deploy', undefined, env)).toBe('https://npm.acme.test');
    expect(registryFor('@other/deploy', undefined, env)).toBe('https://mirror.test');
    expect(registryFor('deploy', undefined, env)).toBe('https://mirror.test');
  });

  it('should not read one scope as a prefix of another', () => {
    expect(
      registryFor('@acme-corp/deploy', undefined, { 'npm_config_@acme:registry': 'https://a.test' })
    ).toBe(DEFAULT_REGISTRY);
  });

  it('should read an underscore in a scope the way npm does, as a dash', () => {
    // the variable is read as `@my-scope:registry`; the package's scope is not rewritten
    expect(
      registryFor('@my-scope/x', undefined, { 'npm_config_@my_scope:registry': 'https://a.test' })
    ).toBe('https://a.test');
    expect(
      registryFor('@my_scope/x', undefined, { 'npm_config_@my_scope:registry': 'https://a.test' })
    ).toBe(DEFAULT_REGISTRY);
    expect(
      registryFor('@my_scope/x', undefined, { 'npm_config_@my-scope:registry': 'https://a.test' })
    ).toBe(DEFAULT_REGISTRY);
  });

  it('should let the option outrank every variable, for every package', () => {
    const env = {
      'npm_config_@acme:registry': 'https://scoped.test',
      npm_config_registry: 'https://general.test',
    };

    expect(registryFor('@acme/deploy', 'https://given.test/', env)).toBe('https://given.test');
    expect(registryFor('deploy', 'https://given.test', env)).toBe('https://given.test');
  });

  describe('refusing a registry', () => {
    const bad = (value: string, source = 'npm_config_registry'): Error => {
      try {
        registryFor('thing', undefined, { [source]: value });
      } catch (error) {
        return error as Error;
      }

      throw new Error(`${value} was accepted`);
    };

    it('should refuse http, which verifies nothing', () => {
      expect(bad('http://npm.acme.test').message).toMatch(
        /npm_config_registry is an http:\/\/ URL\. Only https/
      );
    });

    it.each(['npm.acme.test', 'ftp://npm.acme.test', 'https://', 'not a url', 'https://a b.test'])(
      'should refuse %s',
      (value) => {
        expect(bad(value)).toMatchObject({ name: 'CLIError' });
        expect(bad(value).message).toMatch(/^The npm registry in npm_config_registry is not /);
      }
    );

    // what `new URL()` would have read as another host, or as the same one with a
    // character taken out of it. Built from code points: a test that held them
    // literally would be a file the source check refuses
    it.each([
      ['a zero-width space', 0x200b],
      ['a zero-width joiner', 0x200d],
      ['a byte order mark', 0xfeff],
      ['a soft hyphen', 0x00ad],
      ['a right-to-left override', 0x202e],
      ['a word joiner', 0x2060],
      ['a variation selector', 0xfe0f],
      ['a Hangul filler', 0x3164],
      ['a blank braille pattern', 0x2800],
      ['a line separator', 0x2028],
      ['a tab', 0x09],
      ['a newline', 0x0a],
      ['a NUL', 0x00],
      ['a C1 control', 0x9b],
    ])('should refuse %s in a host, whether the URL parser strips it or not', (_, code) => {
      const value = `https://npm.acme${String.fromCodePoint(code)}.test`;
      const { message } = bad(value);

      expect(message).toBe(
        'The npm registry in npm_config_registry is not a URL: it has a control, format or invisible character in it.'
      );
      expect(message).not.toContain('acme');
    });

    it('should refuse an invisible character wherever it is, and name the option it came from', () => {
      const joiner = String.fromCodePoint(0x200b);

      for (const value of [
        `${joiner}https://npm.acme.test`,
        `https://npm.acme.test${joiner}`,
        `https://npm.acme.test/path${joiner}/x`,
        `https${joiner}://npm.acme.test`,
        `${joiner}`,
      ]) {
        expect(() => registryFor('thing', value, {})).toThrow(
          'The npm registry in the registry option (--registry) is not a URL: it has a control, format or invisible character in it.'
        );
      }
    });

    it.each([
      'https://npm.acme%E2%80%8B.test',
      'https://npm.acme%C2%AD.test',
      'https://npm.ac%6De.test',
    ])(
      'should refuse a percent-encoded host, which decodes to another host than it reads: %s',
      (value) => {
        expect(bad(value).message).toBe(
          'The npm registry in npm_config_registry has a percent sign in it, which a registry address does not need.'
        );
      }
    );

    it('should leave a visible non-ASCII host alone, which is a real host name', () => {
      expect(
        registryFor('thing', undefined, { npm_config_registry: 'https://npm.b\u00FCcher.test' })
      ).toBe('https://npm.xn--bcher-kva.test');
    });

    it('should refuse a query and a fragment', () => {
      expect(bad('https://npm.acme.test/?a=1').message).toMatch(/query or a fragment/);
      expect(bad('https://npm.acme.test/#x').message).toMatch(/query or a fragment/);
      expect(bad('https://npm.acme.test/?').message).toMatch(/query or a fragment/);
    });

    it('should refuse credentials in the URL and never print them', () => {
      for (const value of [
        'https://user:hunter2@npm.acme.test',
        'https://hunter2@npm.acme.test',
        'https://:hunter2@npm.acme.test',
      ]) {
        const { message } = bad(value);

        expect(message).toMatch(/Credentials do not belong in a URL/);
        expect(message).not.toContain('hunter2');
      }
    });

    it('should name where a bad value came from, and not what it was', () => {
      expect(
        (() => {
          try {
            registryFor('@acme/x', undefined, {
              'npm_config_@acme:registry': 'http://secret.test',
            });
          } catch (error) {
            return (error as Error).message;
          }

          return '';
        })()
      ).toBe(
        'The npm registry in npm_config_@acme:registry is an http:// URL. Only https registries are installed from, because what a registry says a download hashes to is read over the same connection as the download.'
      );
      expect(() => registryFor('thing', 'ftp://x.test', {})).toThrow(
        'The npm registry in the registry option (--registry) is not an https:// URL.'
      );
    });

    it('should not look at a variable that is not the one that applies', () => {
      // a broken scoped registry for another scope is not this install's to refuse
      expect(
        registryFor('@acme/x', undefined, { 'npm_config_@other:registry': 'http://nope.test' })
      ).toBe(DEFAULT_REGISTRY);
    });
  });
});

describe('mirrorTarball()', () => {
  const upstream = 'https://registry.npmjs.org/thing/-/thing-1.0.0.tgz';

  it("should move an npm tarball to the mirror's origin, and keep its path", () => {
    expect(mirrorTarball(upstream, 'https://mirror.test')).toBe(
      'https://mirror.test/thing/-/thing-1.0.0.tgz'
    );
    expect(mirrorTarball(upstream, 'https://mirror.test:8443')).toBe(
      'https://mirror.test:8443/thing/-/thing-1.0.0.tgz'
    );
  });

  it("should not put the registry's own path in front, as npm does not", () => {
    expect(mirrorTarball(upstream, 'https://acme.test/artifactory/api/npm/npm')).toBe(
      'https://acme.test/thing/-/thing-1.0.0.tgz'
    );
  });

  it('should keep a scoped name, and drop a query as npm does', () => {
    expect(
      mirrorTarball('https://registry.npmjs.org/@acme/x/-/x-1.0.0.tgz?v=1', 'https://mirror.test')
    ).toBe('https://mirror.test/@acme/x/-/x-1.0.0.tgz');
  });

  it('should read the host the way a URL does, in any case', () => {
    expect(mirrorTarball('HTTPS://Registry.NPMJS.org/thing.tgz', 'https://mirror.test')).toBe(
      'https://mirror.test/thing.tgz'
    );
  });

  it('should fetch any other host as given', () => {
    for (const tarball of [
      'https://files.acme.test/thing.tgz',
      'https://registry.npmjs.org.evil.test/thing.tgz',
      'https://evil.test/registry.npmjs.org/thing.tgz',
      'https://registry.npmjs.org:8443/thing.tgz',
      'https://registry.yarnpkg.com/thing.tgz',
    ]) {
      expect(mirrorTarball(tarball, 'https://mirror.test')).toBe(tarball);
    }
  });

  it('should leave a tarball alone when the registry is npm itself', () => {
    expect(mirrorTarball(upstream, DEFAULT_REGISTRY)).toBe(upstream);
    // a path on npm's host is still npm's host
    expect(mirrorTarball(upstream, 'https://registry.npmjs.org/some/path')).toBe(upstream);
    // spellings a rewrite would normalize, so that leaving it alone is observable
    for (const spelled of [
      'https://REGISTRY.NPMJS.ORG:443/x.tgz?q=1',
      'https://user:hunter2@registry.npmjs.org/x.tgz#f',
    ]) {
      expect(mirrorTarball(spelled, DEFAULT_REGISTRY)).toBe(spelled);
    }
  });

  it('should never let a path that starts with two slashes name another host', () => {
    // `new URL('//evil.test/x.tgz', 'https://mirror.test')` is evil.test
    expect(
      mirrorTarball('https://registry.npmjs.org//evil.test/x.tgz', 'https://mirror.test')
    ).toBe('https://mirror.test//evil.test/x.tgz');
    expect(
      new URL(mirrorTarball('https://registry.npmjs.org//evil.test/x.tgz', 'https://mirror.test'))
        .host
    ).toBe('mirror.test');
  });

  it('should drop credentials an npm tarball URL carried rather than send them to a mirror', () => {
    expect(
      mirrorTarball('https://user:hunter2@registry.npmjs.org/thing.tgz', 'https://mirror.test')
    ).toBe('https://mirror.test/thing.tgz');
  });
});

describe('installExtension() against another registry', () => {
  let dir: string;
  let asked: string[];

  beforeEach(() => {
    dir = join(tempDir('sigil-ext-registry-'), 'extensions');
    asked = [];
    withoutNpmConfig();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** Serves one package from `registry`, and anything else with a 404. */
  function serve(registry: string, name: string, init: ResponseInit = {}): void {
    const bytes = tgz(sigilPkg(name, '1.0.0'));
    const tarball = `https://files.acme.test/${name.replace(/^@.*\//, '')}-1.0.0.tgz`;

    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);

      if (url === `${registry}/${encodeURIComponent(name)}`) {
        return answer(
          JSON.stringify({
            'dist-tags': { latest: '1.0.0' },
            versions: { '1.0.0': { dist: { integrity: sri(bytes), tarball } } },
          }),
          init
        );
      }

      return url === tarball ? answer(bytes) : answer('not found', { status: 404 });
    });
  }

  it('should ask the registry in npm_config_registry, path included', async () => {
    vi.stubEnv('npm_config_registry', 'https://acme.test/npm/');
    serve('https://acme.test/npm', 'thing');

    const installed = await installExtension('thing', { dir });

    expect(asked[0]).toBe('https://acme.test/npm/thing');
    expect(installed.mount).toBe('thing');
  });

  it("should ask a scope's registry for a scoped package", async () => {
    vi.stubEnv('npm_config_@acme:registry', 'https://private.test');
    vi.stubEnv('npm_config_registry', 'https://mirror.test');
    serve('https://private.test', '@acme/deploy');

    await installExtension('@acme/deploy', { dir });

    expect(asked[0]).toBe('https://private.test/%40acme%2Fdeploy');
  });

  it('should ask the `registry` option before the environment', async () => {
    vi.stubEnv('npm_config_registry', 'https://mirror.test');
    serve('https://given.test', 'thing');

    await installExtension('thing', { dir, registry: 'https://given.test' });

    expect(asked[0]).toBe('https://given.test/thing');
  });

  it('should still ask the npm registry with nothing configured', async () => {
    serve(DEFAULT_REGISTRY, 'thing');

    await installExtension('thing', { dir });

    expect(asked[0]).toBe(`${DEFAULT_REGISTRY}/thing`);
  });

  it('should name a registry that is not npm when it has no such package', async () => {
    vi.stubEnv('npm_config_registry', 'https://acme.test/npm');
    serve('https://acme.test/npm', 'other');

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      'The registry https://acme.test/npm has no package called thing.'
    );
  });

  it('should say which .npmrc key supplies a token when the registry wants one', async () => {
    vi.stubEnv('npm_config_registry', 'https://acme.test/npm');
    serve('https://acme.test/npm', 'thing', { status: 401 });

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      /answered 401 for thing\. It wants a token, and none is configured for it\. Set \/\/acme\.test\/npm\/:_authToken=<token> in this project's \.npmrc/
    );
  });

  it('should say the same for a 403 and name the registry in a non-JSON answer', async () => {
    vi.stubEnv('npm_config_registry', 'https://acme.test/npm');
    serve('https://acme.test/npm', 'thing', { status: 403 });

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      /answered 403 for thing\. It wants a token/
    );

    vi.stubGlobal('fetch', async () => answer('<html>sign in</html>'));

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      "The registry https://acme.test/npm's answer for thing is not JSON."
    );
  });

  /** A mirror that answers a packument whose tarball is on `tarballHost`, and serves it from either. */
  function mirror(registry: string, tarballHost: string): { served: string[] } {
    const bytes = tgz(sigilPkg('thing', '1.0.0'));
    const tarball = `https://${tarballHost}/thing/-/thing-1.0.0.tgz`;
    const served: string[] = [];

    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);

      if (url === `${registry}/thing`) {
        return answer(
          JSON.stringify({
            'dist-tags': { latest: '1.0.0' },
            versions: { '1.0.0': { dist: { integrity: sri(bytes), tarball } } },
          })
        );
      }

      if (new URL(url).pathname === '/thing/-/thing-1.0.0.tgz') {
        served.push(new URL(url).host);

        return answer(bytes);
      }

      return answer('not found', { status: 404 });
    });

    return { served };
  }

  it("should fetch an npm tarball from the mirror's host when the mirror names npm's", async () => {
    vi.stubEnv('npm_config_registry', 'https://mirror.test');
    const { served } = mirror('https://mirror.test', 'registry.npmjs.org');

    await installExtension('thing', { dir });

    expect(asked).toEqual([
      'https://mirror.test/thing',
      'https://mirror.test/thing/-/thing-1.0.0.tgz',
    ]);
    expect(served).toEqual(['mirror.test']);
  });

  it('should do the same for a registry given as an option', async () => {
    mirror('https://given.test', 'registry.npmjs.org');

    await installExtension('thing', { dir, registry: 'https://given.test' });

    expect(asked.at(-1)).toBe('https://given.test/thing/-/thing-1.0.0.tgz');
  });

  it("should fetch a tarball on any other host as the registry gave it, and npm's from npm", async () => {
    vi.stubEnv('npm_config_registry', 'https://mirror.test');
    mirror('https://mirror.test', 'cdn.acme.test');

    await installExtension('thing', { dir });

    expect(asked.at(-1)).toBe('https://cdn.acme.test/thing/-/thing-1.0.0.tgz');

    // with nothing configured the registry is npm's, and its tarballs are fetched from it
    vi.unstubAllEnvs();
    withoutNpmConfig();
    mirror(DEFAULT_REGISTRY, 'registry.npmjs.org');

    await installExtension('thing', { dir, force: true });

    expect(asked.at(-1)).toBe('https://registry.npmjs.org/thing/-/thing-1.0.0.tgz');
  });

  it('should still verify what the mirror served against what the mirror said', async () => {
    vi.stubEnv('npm_config_registry', 'https://mirror.test');
    const bytes = tgz(sigilPkg('thing', '1.0.0'));

    // npm has the right bytes and the mirror the wrong ones, so it is the mirror that was asked
    vi.stubGlobal('fetch', async (url: string) =>
      url === 'https://registry.npmjs.org/thing/-/thing-1.0.0.tgz'
        ? answer(bytes)
        : url === 'https://mirror.test/thing'
          ? answer(
              JSON.stringify({
                'dist-tags': { latest: '1.0.0' },
                versions: {
                  '1.0.0': {
                    dist: {
                      integrity: sri(bytes),
                      tarball: 'https://registry.npmjs.org/thing/-/thing-1.0.0.tgz',
                    },
                  },
                },
              })
            )
          : answer(tgz(sigilPkg('thing', '1.0.1')))
    );

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      /does not match the sha512 digest/
    );
  });

  it('should not print the credentials or the query of a tarball address it refuses', async () => {
    vi.stubEnv('npm_config_registry', 'https://mirror.test');
    const bytes = tgz(sigilPkg('thing', '1.0.0'));

    vi.stubGlobal('fetch', async () =>
      answer(
        JSON.stringify({
          'dist-tags': { latest: '1.0.0' },
          versions: {
            '1.0.0': {
              dist: {
                integrity: sri(bytes),
                tarball: 'http://user:hunter2@files.test/x.tgz?sig=s3cr3t',
              },
            },
          },
        })
      )
    );

    const error = await installExtension('thing', { dir }).catch((e: Error) => e);

    expect((error as Error).message).toMatch(/has no https tarball/);
    expect((error as Error).message).not.toMatch(/hunter2|s3cr3t/);
  });

  it('should refuse a bad registry before the network is asked', async () => {
    serve(DEFAULT_REGISTRY, 'thing');

    await expect(installExtension('thing', { dir, registry: 'http://acme.test' })).rejects.toThrow(
      /the registry option \(--registry\) is an http:\/\/ URL/
    );
    expect(asked).toEqual([]);
  });

  it('should leave a path and an https URL alone, which no registry is asked about', async () => {
    vi.stubEnv('npm_config_registry', 'http://not-even-valid.test');
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);

      return answer(tgz(sigilPkg('ext', '1.0.0')));
    });

    await installExtension('https://downloads.test/ext.tgz', { dir });

    expect(asked).toEqual(['https://downloads.test/ext.tgz']);

    // and a file, which is never asked of a registry either
    const file = join(dirname(dir), 'ext.tgz');

    writeFileSync(file, tgz(sigilPkg('ext', '1.0.0')));

    await expect(installExtension(file, { dir, force: true })).resolves.toMatchObject({
      mount: 'ext',
    });
  });
});
