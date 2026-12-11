import { installExtension } from '../../../src/extensions/install/index.js';
import { wantsToken } from '../../../src/extensions/install/npm.js';
import { credentialFor, readNpmrc, tokenKey } from '../../../src/extensions/install/npmrc.js';
import { registryFor } from '../../../src/extensions/install/registry.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, sigilPkg, sri, withoutNpmConfig } from './helpers.js';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `.npmrc` files and the token one may hold (SIG-1019). Nothing here reads the
 * developer's own files: every home, project and user file is a temporary one, and
 * the environment is the one each test passes or stubs.
 */

const TOKEN = 'npm_s3cr3t-T0KEN-value';

/** A project directory: a `package.json` and the `.npmrc` it is given. */
function project(npmrc?: string): string {
  const root = tempDir('sigil-npmrc-project-');

  writeFileSync(join(root, 'package.json'), '{}');

  if (npmrc !== undefined) {
    writeFileSync(join(root, '.npmrc'), npmrc);
  }

  return root;
}

/** A file in a directory of its own, and its path. */
function file(name: string, text: string): string {
  const path = join(tempDir('sigil-npmrc-file-'), name);

  writeFileSync(path, text);

  return path;
}

describe('readNpmrc()', () => {
  it('should read the registry, a scoped registry and a token, and nothing else', () => {
    const cwd = project(
      [
        'registry=https://acme.test/npm/',
        '@acme:registry=https://scoped.test',
        `//acme.test/npm/:_authToken=${TOKEN}`,
        'save-exact=true',
        'proxy=https://proxy.test',
        '//acme.test/npm/:_password=aGVsbG8=',
        '',
      ].join('\n')
    );
    const { settings } = readNpmrc({ cwd, env: {}, home: tempDir('sigil-npmrc-home-') });

    expect([...settings.keys()].sort()).toEqual([
      '//acme.test/npm/:_authToken',
      '@acme:registry',
      'registry',
    ]);
    expect(settings.get('registry')?.value).toBe('https://acme.test/npm/');
  });

  it("should read npm's dialect: comments, quotes, spaces and a section", () => {
    const cwd = project(
      [
        '\uFEFF; a comment',
        '# another',
        '  registry = https://acme.test/npm # trailing',
        `//acme.test/:_authToken = "${TOKEN}"`,
        "@a:registry = 'https://a.test'",
        '@b:registry',
        '[section]',
        '@c:registry=https://c.test',
        '',
      ].join('\r\n')
    );
    const { settings } = readNpmrc({ cwd, env: {}, home: tempDir('sigil-npmrc-home-') });

    expect(settings.get('registry')?.value).toBe('https://acme.test/npm');
    expect(settings.get('//acme.test/:_authToken')?.value).toBe(TOKEN);
    expect(settings.get('@a:registry')?.value).toBe('https://a.test');
    expect(settings.has('@b:registry')).toBe(false);
    expect(settings.has('@c:registry')).toBe(false);
  });

  it('should keep an empty value, which blanks what a lower file said, as in npm', () => {
    const home = tempDir('sigil-npmrc-home-');

    writeFileSync(
      join(home, '.npmrc'),
      '//acme.test/:_authToken=from-user\nregistry=https://user.test\n'
    );

    const cwd = project('//acme.test/:_authToken=\nregistry=\n@a:registry=   \n');
    const rc = readNpmrc({ cwd, env: {}, home });

    expect(rc.settings.get('//acme.test/:_authToken')?.value).toBe('');
    expect(credentialFor(rc, 'https://acme.test/x')).toBeUndefined();
    // and a registry that is empty is no registry
    expect(registryFor('thing', undefined, {}, rc)).toBe('https://registry.npmjs.org');
    expect(registryFor('@a/thing', undefined, {}, rc)).toBe('https://registry.npmjs.org');
  });

  it('should read ${VAR?} as empty when the variable is not set, as npm does', () => {
    const cwd = project('//a.test/:_authToken=${NPM_TOKEN?}\n//b.test/:_authToken=${NPM_TOKEN?}\n');
    const rc = readNpmrc({ cwd, env: { NPM_TOKEN: TOKEN }, home: tempDir('sigil-npmrc-home-') });

    expect(credentialFor(rc, 'https://a.test/x')?.token).toBe(TOKEN);
    expect(
      readNpmrc({ cwd, env: {}, home: tempDir('sigil-npmrc-home-') }).settings.get(
        '//a.test/:_authToken'
      )?.value
    ).toBe('');
  });

  it('should expand ${VAR} in a key and a value, as npm does', () => {
    const cwd = project(
      [
        'registry=https://${HOST}/npm',
        '//${HOST}/npm/:_authToken=${NPM_TOKEN}',
        '@a:registry=https://\\${HOST}.test',
        '',
      ].join('\n')
    );
    const { settings } = readNpmrc({
      cwd,
      env: { HOST: 'acme.test', NPM_TOKEN: TOKEN },
      home: tempDir('sigil-npmrc-home-'),
    });

    expect(settings.get('registry')?.value).toBe('https://acme.test/npm');
    expect(settings.get('//acme.test/npm/:_authToken')?.value).toBe(TOKEN);
    // an escaped expression is the text
    expect(settings.get('@a:registry')?.value).toBe('https://${HOST}.test');
  });

  it("should read the project's, then the user's, then the global file, in npm's order", () => {
    const home = tempDir('sigil-npmrc-home-');
    const global = file('globalrc', 'registry=https://global.test\n@g:registry=https://g.test\n');

    writeFileSync(
      join(home, '.npmrc'),
      'registry=https://user.test\n@g:registry=https://user-g.test\n@u:registry=https://u.test\n'
    );

    const cwd = project('registry=https://project.test\n');
    const env = { NPM_CONFIG_GLOBALCONFIG: global };
    const { settings } = readNpmrc({ cwd, env, home });

    expect(settings.get('registry')?.value).toBe('https://project.test');
    expect(settings.get('@u:registry')?.value).toBe('https://u.test');
    // the user's outranks the global one
    expect(settings.get('@g:registry')?.value).toBe('https://user-g.test');
  });

  it('should read a global file only when NPM_CONFIG_GLOBALCONFIG names it', () => {
    const home = tempDir('sigil-npmrc-home-');
    const global = file('globalrc', 'registry=https://global.test\n');
    const cwd = project();

    expect(readNpmrc({ cwd, env: {}, home }).settings.size).toBe(0);
    expect(
      readNpmrc({ cwd, env: { npm_config_globalconfig: global }, home }).settings.get('registry')
        ?.value
    ).toBe('https://global.test');
  });

  it('should read the user file NPM_CONFIG_USERCONFIG names, and not ~/.npmrc then', () => {
    const home = tempDir('sigil-npmrc-home-');
    const named = file('userrc', 'registry=https://named.test\n');

    writeFileSync(join(home, '.npmrc'), 'registry=https://home.test\n@h:registry=https://h.test\n');

    const { settings } = readNpmrc({
      cwd: project(),
      env: { NPM_CONFIG_USERCONFIG: named },
      home,
    });

    expect(settings.get('registry')?.value).toBe('https://named.test');
    expect(settings.has('@h:registry')).toBe(false);
  });

  it("should find the project's file in the nearest directory with a package.json", () => {
    const root = project('registry=https://project.test\n');
    const inner = join(root, 'src', 'deep');

    mkdirSync(inner, { recursive: true });
    // a `.npmrc` in a directory with no package.json is not the project's
    writeFileSync(join(inner, '.npmrc'), 'registry=https://not-the-project.test\n');

    expect(
      readNpmrc({ cwd: inner, env: {}, home: tempDir('sigil-npmrc-home-') }).settings.get(
        'registry'
      )?.value
    ).toBe('https://project.test');

    // and a nearer package.json is the nearer project
    writeFileSync(join(inner, 'package.json'), '{}');

    expect(
      readNpmrc({ cwd: inner, env: {}, home: tempDir('sigil-npmrc-home-') }).settings.get(
        'registry'
      )?.value
    ).toBe('https://not-the-project.test');
  });

  it('should say which file and which errno, and nothing the file held, when it cannot be read', () => {
    const cwd = tempDir('sigil-npmrc-unreadable-');

    writeFileSync(join(cwd, 'package.json'), '{}');
    // a directory is `EISDIR` on every platform, where an unreadable file is not
    mkdirSync(join(cwd, '.npmrc'));
    writeFileSync(join(cwd, '.npmrc', 'inside'), `//a.test/:_authToken=${TOKEN}`);

    let thrown: unknown;

    try {
      readNpmrc({ cwd, env: {}, home: tempDir('sigil-npmrc-home-') });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(CLIError);
    expect((thrown as Error).message).toContain(join(cwd, '.npmrc'));
    expect((thrown as Error).message).toContain('EISDIR');
    expect((thrown as Error).message).not.toContain(TOKEN);
  });
});

describe('registryFor() with .npmrc files', () => {
  const home = (): string => tempDir('sigil-npmrc-home-');

  it('should use the registry of a file, and the scoped one for a scoped package', () => {
    const npmrc = readNpmrc({
      cwd: project('registry=https://acme.test/npm/\n@acme:registry=https://scoped.test\n'),
      env: {},
      home: home(),
    });

    expect(registryFor('thing', undefined, {}, npmrc)).toBe('https://acme.test/npm');
    expect(registryFor('@acme/thing', undefined, {}, npmrc)).toBe('https://scoped.test');
    expect(registryFor('@other/thing', undefined, {}, npmrc)).toBe('https://acme.test/npm');
  });

  it('should let the environment outrank every file, and the option outrank both', () => {
    const npmrc = readNpmrc({
      cwd: project('registry=https://file.test\n@acme:registry=https://file-scoped.test\n'),
      env: {},
      home: home(),
    });
    const env = {
      npm_config_registry: 'https://env.test',
      'npm_config_@acme:registry': 'https://env-scoped.test',
    };

    expect(registryFor('thing', undefined, env, npmrc)).toBe('https://env.test');
    expect(registryFor('@acme/thing', undefined, env, npmrc)).toBe('https://env-scoped.test');
    expect(registryFor('thing', 'https://given.test', env, npmrc)).toBe('https://given.test');
  });

  it("should prefer a file's scoped registry to the environment's general one, as npm does", () => {
    const npmrc = readNpmrc({
      cwd: project('@acme:registry=https://file-scoped.test\n'),
      env: {},
      home: home(),
    });

    expect(
      registryFor('@acme/thing', undefined, { npm_config_registry: 'https://env.test' }, npmrc)
    ).toBe('https://file-scoped.test');
  });

  it('should refuse a bad registry in a file, naming the file and the setting and not the value', () => {
    const cwd = project('registry=http://acme.test\n');
    const npmrc = readNpmrc({ cwd, env: {}, home: home() });

    expect(() => registryFor('thing', undefined, {}, npmrc)).toThrow(
      new RegExp(`the "registry" setting in .*\\.npmrc is an http:// URL`)
    );
    expect(() => registryFor('thing', undefined, {}, npmrc)).not.toThrow(/acme\.test/);
  });
});

describe('credentialFor()', () => {
  const npmrc = (text: string): ReturnType<typeof readNpmrc> =>
    readNpmrc({ cwd: project(text), env: {}, home: tempDir('sigil-npmrc-home-') });

  it("should match npm's nerf-dart: the registry's path and what is under it", () => {
    const rc = npmrc(`//acme.test/npm/:_authToken=${TOKEN}\n`);

    expect(credentialFor(rc, 'https://acme.test/npm/thing')?.token).toBe(TOKEN);
    expect(credentialFor(rc, 'https://acme.test/npm/thing/-/thing-1.0.0.tgz')?.key).toBe(
      '//acme.test/npm/'
    );
  });

  it('should not send a token to a sibling path, another host, another port or without https', () => {
    const rc = npmrc(`//acme.test/npm/:_authToken=${TOKEN}\n`);

    expect(credentialFor(rc, 'https://acme.test/other/thing')).toBeUndefined();
    expect(credentialFor(rc, 'https://acme.test/npmx/thing')).toBeUndefined();
    expect(credentialFor(rc, 'https://acme.test/')).toBeUndefined();
    expect(credentialFor(rc, 'https://evil.test/npm/thing')).toBeUndefined();
    expect(credentialFor(rc, 'https://acme.test.evil.test/npm/thing')).toBeUndefined();
    expect(credentialFor(rc, 'https://acme.test:8443/npm/thing')).toBeUndefined();
    expect(credentialFor(rc, 'http://acme.test/npm/thing')).toBeUndefined();
    expect(credentialFor(rc, 'not a url')).toBeUndefined();
    expect(credentialFor(undefined, 'https://acme.test/npm/thing')).toBeUndefined();
  });

  it('should send a host-wide token to every path on that host, and the most specific key first', () => {
    const rc = npmrc(`//acme.test/:_authToken=host\n//acme.test/npm/:_authToken=path\n`);

    expect(credentialFor(rc, 'https://acme.test/x/y.tgz')?.token).toBe('host');
    expect(credentialFor(rc, 'https://acme.test/npm/x.tgz')?.token).toBe('path');
  });

  it('should pass over an empty token to a broader key, as npm does', () => {
    const rc = npmrc(`//acme.test/:_authToken=${TOKEN}\n//acme.test/npm/:_authToken=\n`);

    expect(credentialFor(rc, 'https://acme.test/npm/thing')).toEqual({
      key: '//acme.test/',
      token: TOKEN,
    });
  });

  it('should send nothing for a token that is still an unset ${VAR}', () => {
    const rc = readNpmrc({
      cwd: project('//acme.test/:_authToken=${NPM_TOKEN}\n'),
      env: {},
      home: tempDir('sigil-npmrc-home-'),
    });

    expect(rc.settings.has('//acme.test/:_authToken')).toBe(true);
    expect(credentialFor(rc, 'https://acme.test/x')).toBeUndefined();
  });

  it('should refuse a token a header cannot carry, naming its key and not what it was', () => {
    const rc = npmrc(`//acme.test/:_authToken="two words ${TOKEN}"\n`);

    let thrown: unknown;

    try {
      credentialFor(rc, 'https://acme.test/x');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(CLIError);
    expect((thrown as Error).message).toContain('//acme.test/');
    expect((thrown as Error).message).not.toContain(TOKEN);
  });
});

describe('tokenKey()', () => {
  it("should be the registry's nerf-dart with its path", () => {
    expect(tokenKey('https://registry.npmjs.org')).toBe('//registry.npmjs.org/:_authToken');
    expect(tokenKey('https://acme.test/artifactory/api/npm/npm')).toBe(
      '//acme.test/artifactory/api/npm/npm/:_authToken'
    );
    expect(tokenKey('https://acme.test:8443/npm')).toBe('//acme.test:8443/npm/:_authToken');
  });
});

describe('wantsToken()', () => {
  const npmrc = (text: string): ReturnType<typeof readNpmrc> =>
    readNpmrc({ cwd: project(text), env: {}, home: tempDir('sigil-npmrc-home-') });

  it("should name the host's key for a refused address outside the registry's path", () => {
    expect(
      wantsToken('https://acme.test/npm', 'https://acme.test/blobs/thing-1.0.0.tgz', undefined)
    ).toContain('Set //acme.test/:_authToken=<token>');
    expect(
      wantsToken(
        'https://acme.test/npm',
        'https://acme.test/npm/thing/-/thing-1.0.0.tgz',
        undefined
      )
    ).toContain('Set //acme.test/npm/:_authToken=<token>');
    expect(wantsToken('https://acme.test/npm', 'https://cdn.test/x.tgz', undefined)).toContain(
      'Set //cdn.test/:_authToken=<token>'
    );
  });

  it('should say a token was sent when a broader key supplied one past an empty one', () => {
    const rc = npmrc(`//acme.test/:_authToken=${TOKEN}\n//acme.test/npm/:_authToken=\n`);

    expect(wantsToken('https://acme.test/npm', 'https://acme.test/npm/thing', rc)).toContain(
      'It was sent the token under //acme.test/:_authToken'
    );
  });

  it('should say an empty token is empty when nothing broader is set', () => {
    const rc = npmrc('//acme.test/npm/:_authToken=\n');

    expect(wantsToken('https://acme.test/npm', 'https://acme.test/npm/thing', rc)).toContain(
      '//acme.test/npm/:_authToken in'
    );
    expect(wantsToken('https://acme.test/npm', 'https://acme.test/npm/thing', rc)).toContain(
      'it is empty'
    );
  });
});

describe('installExtension() with a token', () => {
  let dir: string;
  let calls: { authorization: string | undefined; redirect: string | undefined; url: string }[];

  beforeEach(() => {
    dir = join(tempDir('sigil-ext-npmrc-'), 'extensions');
    calls = [];
    withoutNpmConfig();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** Answers for `handler`, or `404`, and keeps what each request carried. */
  function serve(handler: (url: string) => Response | undefined): void {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({
        authorization: new Headers(init?.headers).get('authorization') ?? undefined,
        redirect: init?.redirect,
        url,
      });

      return handler(url) ?? answer('not found', { status: 404 });
    });
  }

  const bytes = tgz(sigilPkg('thing', '1.0.0'));

  /** A packument naming a tarball at `tarball`. */
  function packument(tarball: string): Response {
    return answer(
      JSON.stringify({
        'dist-tags': { latest: '1.0.0' },
        versions: { '1.0.0': { dist: { integrity: sri(bytes), tarball } } },
      })
    );
  }

  /** Every file under a directory, as text. */
  function everything(root: string): string {
    let all = '';

    for (const name of readdirSync(root)) {
      const path = join(root, name);

      all += `${name}\n${statSync(path).isDirectory() ? everything(path) : readFileSync(path, 'latin1')}\n`;
    }

    return all;
  }

  it('should send the token under the registry key to the packument and the tarball', async () => {
    const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

    serve((url) =>
      url === 'https://acme.test/npm/thing'
        ? packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz')
        : url.endsWith('.tgz')
          ? answer(bytes)
          : undefined
    );

    await installExtension('thing', { cwd, dir });

    expect(calls.map((call) => [call.url, call.authorization])).toEqual([
      ['https://acme.test/npm/thing', `Bearer ${TOKEN}`],
      ['https://acme.test/npm/thing/-/thing-1.0.0.tgz', `Bearer ${TOKEN}`],
    ]);
  });

  it('should send no token to a tarball on a host the key does not cover', async () => {
    const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

    serve((url) =>
      url === 'https://acme.test/npm/thing'
        ? packument('https://files.acme.test/thing-1.0.0.tgz')
        : url.startsWith('https://files.acme.test/')
          ? answer(bytes)
          : undefined
    );

    await installExtension('thing', { cwd, dir });

    expect(calls.map((call) => call.authorization)).toEqual([`Bearer ${TOKEN}`, undefined]);
  });

  it('should key the token on the address that is fetched, which a mirror rewrote', async () => {
    // the packument names npm's host; the mirror's registry is asked for the bytes, so
    // it is the mirror's token that goes, and a token for npm's host never does
    const cwd = project(
      `registry=https://mirror.test\n//mirror.test/:_authToken=mirror\n//registry.npmjs.org/:_authToken=${TOKEN}\n`
    );

    serve((url) =>
      url === 'https://mirror.test/thing'
        ? packument('https://registry.npmjs.org/thing/-/thing-1.0.0.tgz')
        : url === 'https://mirror.test/thing/-/thing-1.0.0.tgz'
          ? answer(bytes)
          : undefined
    );

    await installExtension('thing', { cwd, dir });

    expect(calls.map((call) => [call.url, call.authorization])).toEqual([
      ['https://mirror.test/thing', 'Bearer mirror'],
      ['https://mirror.test/thing/-/thing-1.0.0.tgz', 'Bearer mirror'],
    ]);
    expect(JSON.stringify(calls)).not.toContain(TOKEN);
  });

  it('should send the token for npm itself to npm and to nothing else', async () => {
    const cwd = project(`//registry.npmjs.org/:_authToken=${TOKEN}\n`);

    serve((url) =>
      url === 'https://registry.npmjs.org/thing'
        ? packument('https://cdn.acme.test/thing-1.0.0.tgz')
        : url.startsWith('https://cdn.acme.test/')
          ? answer(bytes)
          : undefined
    );

    await installExtension('thing', { cwd, dir });

    expect(calls.map((call) => call.authorization)).toEqual([`Bearer ${TOKEN}`, undefined]);
  });

  it('should never forward a token across a redirect to another host', async () => {
    const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

    serve((url) => {
      if (url === 'https://acme.test/npm/thing') {
        return packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz');
      }

      if (url === 'https://acme.test/npm/thing/-/thing-1.0.0.tgz') {
        return answer('', { headers: { location: 'https://cdn.evil.test/blob' }, status: 302 });
      }

      return url === 'https://cdn.evil.test/blob' ? answer(bytes) : undefined;
    });

    await installExtension('thing', { cwd, dir });

    expect(calls.map((call) => [call.url, call.authorization])).toEqual([
      ['https://acme.test/npm/thing', `Bearer ${TOKEN}`],
      ['https://acme.test/npm/thing/-/thing-1.0.0.tgz', `Bearer ${TOKEN}`],
      ['https://cdn.evil.test/blob', undefined],
    ]);
  });

  it('should explain a refusal by the host that refused, after a redirect to another', async () => {
    const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

    serve((url) => {
      if (url === 'https://acme.test/npm/thing') {
        return packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz');
      }

      if (url === 'https://acme.test/npm/thing/-/thing-1.0.0.tgz') {
        return answer('', { headers: { location: 'https://cdn.test/blob' }, status: 302 });
      }

      if (url === 'https://cdn.test/blob') {
        // a real `fetch` reports the address it answered for
        const refused = answer('expired', { status: 403 });

        Object.defineProperty(refused, 'url', { value: url });

        return refused;
      }

      return undefined;
    });

    const failed = installExtension('thing', { cwd, dir });

    await expect(failed).rejects.toThrow(/answered 403. It wants a token, and none is configured/);
    await expect(failed).rejects.toThrow(/Set \/\/cdn\.test\/:_authToken=<token>/);
    expect(calls.at(-1)).toMatchObject({ authorization: undefined, url: 'https://cdn.test/blob' });
  });

  it("should give a redirect's host its own token and not the one it came from", async () => {
    const cwd = project(
      `registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n//cdn.test/:_authToken=cdn-token\n`
    );

    serve((url) => {
      if (url === 'https://acme.test/npm/thing') {
        return packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz');
      }

      if (url.startsWith('https://acme.test/npm/thing/-/')) {
        return answer('', { headers: { location: 'https://cdn.test/blob' }, status: 307 });
      }

      return url === 'https://cdn.test/blob' ? answer(bytes) : undefined;
    });

    await installExtension('thing', { cwd, dir });

    expect(calls.at(-1)).toMatchObject({ authorization: 'Bearer cdn-token' });
  });

  it('should keep a token across a redirect within the registry it is for', async () => {
    const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

    serve((url) => {
      if (url === 'https://acme.test/npm/thing') {
        return packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz');
      }

      if (url === 'https://acme.test/npm/thing/-/thing-1.0.0.tgz') {
        return answer('', {
          headers: { location: '/npm/blobs/thing-1.0.0.tgz' },
          status: 302,
        });
      }

      return url === 'https://acme.test/npm/blobs/thing-1.0.0.tgz' ? answer(bytes) : undefined;
    });

    await installExtension('thing', { cwd, dir });

    expect(calls.at(-1)).toMatchObject({
      authorization: `Bearer ${TOKEN}`,
      url: 'https://acme.test/npm/blobs/thing-1.0.0.tgz',
    });
  });

  it('should refuse a redirect out of https without sending the token to it', async () => {
    const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

    serve((url) =>
      url === 'https://acme.test/npm/thing'
        ? answer('', { headers: { location: 'http://acme.test/npm/thing' }, status: 301 })
        : undefined
    );

    const error = await installExtension('thing', { cwd, dir }).catch((e: Error) => e);

    expect((error as Error).message).toMatch(
      /redirected to http:\/\/acme\.test\/npm\/thing, which is not https/
    );
    expect((error as Error).message).not.toContain(TOKEN);
    expect(calls).toHaveLength(1);
  });

  it('should send a URL source no token', async () => {
    const cwd = project(`//downloads.test/:_authToken=${TOKEN}\n`);

    serve((url) => (url === 'https://downloads.test/ext.tgz' ? answer(bytes) : undefined));

    await installExtension('https://downloads.test/ext.tgz', { cwd, dir });

    expect(calls.map((call) => call.authorization)).toEqual([undefined]);
  });

  it('should read the user file the environment names, under the project file', async () => {
    const cwd = project(`registry=https://acme.test/npm\n`);
    const user = file('userrc', `//acme.test/npm/:_authToken=${TOKEN}\n`);

    vi.stubEnv('NPM_CONFIG_USERCONFIG', user);
    serve((url) =>
      url === 'https://acme.test/npm/thing'
        ? packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz')
        : url.endsWith('.tgz')
          ? answer(bytes)
          : undefined
    );

    await installExtension('thing', { cwd, dir });

    expect(calls[0]?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('should leave a .npmrc that cannot be read to the install that needs it', async () => {
    const cwd = tempDir('sigil-npmrc-broken-');

    writeFileSync(join(cwd, 'package.json'), '{}');
    mkdirSync(join(cwd, '.npmrc'));
    serve((url) => (url === 'https://downloads.test/ext.tgz' ? answer(bytes) : undefined));

    // a URL asks no registry, so a broken .npmrc is not its business
    await expect(
      installExtension('https://downloads.test/ext.tgz', { cwd, dir })
    ).resolves.toMatchObject({ mount: 'thing' });
    await expect(installExtension('other', { cwd, dir })).rejects.toThrow(/EISDIR/);
  });

  describe('the answer to a registry that wants a token', () => {
    it('should name the key to write when none was sent', async () => {
      const cwd = project('registry=https://acme.test/npm\n');

      serve(() => answer('no', { status: 401 }));

      await expect(installExtension('thing', { cwd, dir })).rejects.toThrow(
        /answered 401 for thing\. It wants a token.*\/\/acme\.test\/npm\/:_authToken=<token>.*\$\{NPM_TOKEN\}/
      );
    });

    it('should say a token whose variable is not set was never sent, naming the variable', async () => {
      const cwd = project(
        'registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${NPM_TOKEN}\n'
      );

      serve(() => answer('no', { status: 401 }));

      await expect(installExtension('thing', { cwd, dir })).rejects.toThrow(
        /\/\/acme\.test\/npm\/:_authToken in .*\.npmrc is set, but it names the environment variable NPM_TOKEN, which is not set, so no token was sent\./
      );
      expect(calls.map((call) => call.authorization)).toEqual([undefined]);
    });

    it("should name the tarball host's key when the tarball is what refused", async () => {
      const cwd = project('registry=https://acme.test/npm\n');

      serve((url) =>
        url === 'https://acme.test/npm/thing'
          ? packument('https://files.acme.test/a/thing-1.0.0.tgz')
          : answer('no', { status: 403 })
      );

      await expect(installExtension('thing', { cwd, dir })).rejects.toThrow(
        /answered 403\. It wants a token.*Set \/\/files\.acme\.test\/:_authToken=<token>/
      );
    });

    it('should say the token was sent and refused, without printing it', async () => {
      const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

      serve(() => answer('no', { status: 403 }));

      const error = await installExtension('thing', { cwd, dir }).catch((e: Error) => e);

      expect((error as Error).message).toMatch(
        /answered 403 for thing\. It was sent the token under \/\/acme\.test\/npm\/:_authToken and did not accept it/
      );
      expect((error as Error).message).not.toContain(TOKEN);
    });

    it('should say the same of a tarball host that refuses', async () => {
      const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

      serve((url) =>
        url === 'https://acme.test/npm/thing'
          ? packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz')
          : answer('no', { status: 401 })
      );

      const error = await installExtension('thing', { cwd, dir }).catch((e: Error) => e);

      expect((error as Error).message).toMatch(
        /thing-1\.0\.0\.tgz answered 401\. It was sent the token under/
      );
      expect((error as Error).message).not.toContain(TOKEN);
    });
  });

  describe('where the token never goes', () => {
    /** Runs `work` and everything the process wrote to stdout and stderr meanwhile. */
    async function captured(work: () => Promise<unknown>): Promise<{ out: string; threw: string }> {
      let out = '';
      const write = (chunk: unknown): boolean => {
        out += String(chunk);

        return true;
      };

      vi.spyOn(process.stdout, 'write').mockImplementation(write as never);
      vi.spyOn(process.stderr, 'write').mockImplementation(write as never);
      vi.spyOn(console, 'log').mockImplementation((...args) => void write(args.join(' ')));
      vi.spyOn(console, 'error').mockImplementation((...args) => void write(args.join(' ')));
      vi.spyOn(console, 'warn').mockImplementation((...args) => void write(args.join(' ')));

      let threw = '';

      try {
        await work();
      } catch (error) {
        threw = `${(error as Error).message}\n${(error as Error).stack}\n${JSON.stringify(error, Object.getOwnPropertyNames(error))}\n${String((error as Error).cause)}`;
      }

      vi.restoreAllMocks();

      return { out, threw };
    }

    it('should not be in the record, the store, the result, the output or DEBUG logging', async () => {
      const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

      vi.stubEnv('DEBUG', '*');
      serve((url) =>
        url === 'https://acme.test/npm/thing'
          ? packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz')
          : url.endsWith('.tgz')
            ? answer(bytes)
            : undefined
      );

      let installed: Awaited<ReturnType<typeof installExtension>> | undefined;
      const { out, threw } = await captured(async () => {
        installed = await installExtension('thing', { cwd, dir });
      });

      expect(installed?.mount).toBe('thing');
      expect(threw).toBe('');
      expect(calls[0]?.authorization).toBe(`Bearer ${TOKEN}`);
      expect(out).not.toContain(TOKEN);
      expect(JSON.stringify(installed)).not.toContain(TOKEN);
      // and not a byte of what the install wrote
      expect(everything(dir)).not.toContain(TOKEN);
      expect(everything(dir)).toContain('"type": "npm"');
    });

    it('should not be in an error: a network failure that quotes it, or a bad digest', async () => {
      const cwd = project(`registry=https://acme.test/npm\n//acme.test/npm/:_authToken=${TOKEN}\n`);

      // an engine's error may quote what it was asked with, a header among it, which is
      // what a proxy that echoes its request into a failure would do
      vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
        throw new TypeError(`fetch failed (${new Headers(init?.headers).get('authorization')})`, {
          cause: new Error(
            `connect ECONNREFUSED ${new Headers(init?.headers).get('authorization')}`
          ),
        });
      });

      const failure = await installExtension('thing', { cwd, dir }).catch((error: Error) => error);
      const everyMessage = (error: unknown): string =>
        error instanceof Error ? `${error.message}\n${everyMessage(error.cause)}` : '';
      const failed = await captured(() => installExtension('thing', { cwd, dir }));

      expect((failure as Error).message).toContain('Could not reach');
      expect(everyMessage(failure)).toContain('ECONNREFUSED');
      expect(everyMessage(failure)).not.toContain(TOKEN);
      expect(failed.threw).not.toContain(TOKEN);
      expect(failed.out).not.toContain(TOKEN);

      // a tarball whose bytes are not the registry's
      serve((url) =>
        url === 'https://acme.test/npm/thing'
          ? packument('https://acme.test/npm/thing/-/thing-1.0.0.tgz')
          : url.endsWith('.tgz')
            ? answer(Buffer.from('not what the registry hashed'))
            : undefined
      );

      const wrong = await captured(() => installExtension('thing', { cwd, dir }));

      expect(wrong.threw).toContain('Refusing');
      expect(wrong.threw).not.toContain(TOKEN);
      expect(wrong.out).not.toContain(TOKEN);
    });

    it('should not be in the error for a token a header cannot carry', async () => {
      const cwd = project(
        `registry=https://acme.test/npm\n//acme.test/npm/:_authToken="${TOKEN} x"\n`
      );

      serve(() => answer('{}'));

      const { threw, out } = await captured(() => installExtension('thing', { cwd, dir }));

      expect(threw).toContain('//acme.test/npm/');
      expect(threw).not.toContain(TOKEN);
      expect(out).not.toContain(TOKEN);
      expect(calls).toEqual([]);
    });
  });
});
