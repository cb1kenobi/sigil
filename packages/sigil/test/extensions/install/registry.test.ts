import { installExtension } from '../../../src/extensions/install/index.js';
import { DEFAULT_REGISTRY, registryFor } from '../../../src/extensions/install/registry.js';
import { tempDir } from '../../temp.js';
import { answer, sigilPkg, sri, tgz, withoutNpmConfig } from './helpers.js';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Which registry an npm install asks (SIG-1005): the `registry` option, then
 * `npm_config_@scope:registry`, then `npm_config_registry`, then npm's own.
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

  it('should say that credentials are not read when the registry wants them', async () => {
    vi.stubEnv('npm_config_registry', 'https://acme.test/npm');
    serve('https://acme.test/npm', 'thing', { status: 401 });

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      /answered 401 for thing\. It wants credentials, and an install does not read them/
    );
  });

  it('should say the same for a 403 and name the registry in a non-JSON answer', async () => {
    vi.stubEnv('npm_config_registry', 'https://acme.test/npm');
    serve('https://acme.test/npm', 'thing', { status: 403 });

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      /answered 403 for thing\. It wants credentials/
    );

    vi.stubGlobal('fetch', async () => answer('<html>sign in</html>'));

    await expect(installExtension('thing', { dir })).rejects.toThrow(
      "The registry https://acme.test/npm's answer for thing is not JSON."
    );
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
