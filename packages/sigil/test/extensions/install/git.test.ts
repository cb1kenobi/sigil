import { fetchGit, gitEnvironment } from '../../../src/extensions/install/git.js';
import { extensionsCommand, installExtension } from '../../../src/extensions/install/index.js';
import { parseSource, type ParsedSource } from '../../../src/extensions/install/source.js';
import { runCommand } from '../../../src/testing/command.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { whichSync } from '../../../src/which.js';
import { writeExecutable } from '../../executable.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, built, commit, git, readRecords, repositoryIn, sigilPkg } from './helpers.js';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Installing from git.
 *
 * Two halves that share nothing but what they hand on. GitHub goes through its
 * tarball endpoint, so `fetch` is replaced by a table of answers, as the other
 * remote tests do. Every other address goes through `git`, which is run for real
 * against a repository made here and reached as `git+file:///...`, so no test
 * touches the network: it is gated on `git` being on the `PATH`.
 */

let box: string;
let dir: string;

beforeEach(() => {
  // the machine's own token is nothing a test may send, or depend on
  vi.stubEnv('GITHUB_TOKEN', undefined);
  vi.stubEnv('GH_TOKEN', undefined);
  box = tempDir('sigil-ext-git-');
  dir = join(box, 'extensions');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The installed record of a mount. */
function record(mount: string): Record<string, unknown> {
  return readRecords(dir)[mount]!;
}

/**
 * What an install left in the extensions directory -- on Windows, scratch directories **not**
 * included.
 *
 * A scratch directory the platform would not let go of is left for `sweepPartials()` rather than
 * failing the install (SIG-1124), and Windows answers `EBUSY` for one a git child has only just
 * let go of -- so a test there that asked for none would fail on the very thing the installer now
 * excuses. Nowhere else does that happen, so off Windows a scratch directory still counts, and
 * every "nothing left" assertion in this file still fails on a removal that was dropped or
 * skipped. That its removal is asked for after a real fetch is held by `scratch-removal.test.ts`,
 * on every platform.
 */
function left(): string[] {
  return (existsSync(dir) ? readdirSync(dir) : []).filter(
    (name) => process.platform !== 'win32' || !name.startsWith('.partial-')
  );
}

const SHA = 'a'.repeat(40);
const SHA_NEXT = 'b'.repeat(40);

describe('installExtension() from GitHub', () => {
  let asked: { headers: Record<string, string>; redirect: string | undefined; url: string }[];
  let routes: Map<string, () => Response>;

  beforeEach(() => {
    asked = [];
    routes = new Map();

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

  /** Teaches the stub a repository's ref, and the tarball GitHub builds for the commit it names. */
  function repository(
    ref: string,
    sha: string,
    members: Member[] = sigilPkg('@acme/ext', '9.9.9')
  ): void {
    const bytes = tgz(
      members.map((member) => ({
        ...member,
        // what GitHub's wrapping directory is: `<owner>-<repo>-<short sha>`
        path: member.path.replace(/^package\//, `acme-ext-${sha.slice(0, 7)}/`),
      }))
    );

    routes.set(
      `https://api.github.com/repos/acme/ext/commits/${ref.split('/').map(encodeURIComponent).join('/')}`,
      () => answer(sha)
    );
    routes.set(`https://api.github.com/repos/acme/ext/tarball/${sha}`, () => answer(bytes));
  }

  it('should install github:owner/repo, with the commit as its version and the repository as its source', async () => {
    repository('HEAD', SHA);

    const installed = await installExtension('github:acme/ext', { dir });

    expect(installed.mount).toBe('ext');
    expect(record('ext')).toEqual({
      format: 1,
      kind: 'sigil',
      linked: false,
      name: '@acme/ext',
      path: SHA,
      source: { type: 'git', url: 'github:acme/ext' },
      version: SHA,
    });
    expect(readFileSync(join(dir, 'ext', SHA, 'package.json'), 'utf-8')).toContain('@acme/ext');
    expect(left()).toEqual(['ext']);
  });

  it('should ask for the commit first, and then for the tarball by that commit', async () => {
    repository('HEAD', SHA);

    await installExtension('github:acme/ext', { dir });

    expect(asked.map(({ url }) => url)).toEqual([
      'https://api.github.com/repos/acme/ext/commits/HEAD',
      `https://api.github.com/repos/acme/ext/tarball/${SHA}`,
    ]);
    expect(asked[0]!.headers.accept).toBe('application/vnd.github.sha');
    // the tarball redirects to codeload, which is the follow policy's job
    expect(asked[1]!.redirect).toBe('follow');
  });

  it('should take the same commit for both requests, so a push between them cannot split the answer', async () => {
    repository('main', SHA);
    // the branch has moved on by the time the tarball is asked for, and the
    // tarball at the new commit is a different package
    repository('moved', SHA_NEXT, sigilPkg('@acme/ext', '2.0.0'));
    routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA_NEXT}`, () =>
      answer(tgz(sigilPkg('@acme/other', '2.0.0')))
    );

    const installed = await installExtension('github:acme/ext#main', { dir });

    expect(installed.record.version).toBe(SHA);
    expect(asked.at(-1)!.url).toBe(`https://api.github.com/repos/acme/ext/tarball/${SHA}`);
  });

  it('should record a ref as it was typed, and read a slash in it', async () => {
    repository('feature/x', SHA);

    await installExtension('github:acme/ext#feature/x', { dir });

    expect(record('ext').source).toEqual({ ref: 'feature/x', type: 'git', url: 'github:acme/ext' });
    expect(asked[0]!.url).toBe('https://api.github.com/repos/acme/ext/commits/feature/x');
  });

  it('should read a bare owner/repo as GitHub', async () => {
    repository('v1.2.0', SHA);

    await installExtension('acme/ext#v1.2.0', { dir });

    expect(record('ext').source).toEqual({ ref: 'v1.2.0', type: 'git', url: 'github:acme/ext' });
  });

  it('should replace the old commit with the new one, which is an upgrade of the same package', async () => {
    repository('HEAD', SHA);
    await installExtension('github:acme/ext', { dir });
    repository('HEAD', SHA_NEXT);
    await installExtension('github:acme/ext', { dir });

    expect(record('ext').version).toBe(SHA_NEXT);
    expect(readdirSync(join(dir, 'ext')).sort()).toEqual(['extension.json', SHA_NEXT].sort());
  });

  it('should refuse an --integrity, naming the commit as what to pin by, and fetch nothing', async () => {
    repository('HEAD', SHA);

    await expect(
      installExtension('github:acme/ext', { dir, integrity: `sha512-${'A'.repeat(86)}==` })
    ).rejects.toThrow(/pinned by its commit/);
    expect(asked).toEqual([]);
  });

  it('should say a repository GitHub does not have is also one it will not show, and that a private one goes over git', async () => {
    await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
      /GitHub has no acme\/ext, or it is private.*git\+https:\/\/github\.com\/acme\/ext\.git/
    );
    await expect(installExtension('github:acme/ext#nope', { dir })).rejects.toThrow(
      /GitHub has no ref "nope" in acme\/ext/
    );
    expect(left()).toEqual([]);
  });

  it('should say that a bare owner/repo that is not there may have been a directory', async () => {
    await expect(installExtension('acme/ext', { dir })).rejects.toThrow(
      /A directory is written \.\/acme\/ext/
    );
    await expect(installExtension('github:acme/ext', { dir })).rejects.not.toThrow(
      /A directory is written/
    );
  });

  it('should say a rate limit is one, and where to go instead', async () => {
    routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
      answer('rate limited', { status: 403 })
    );

    await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
      /limit of 60 an hour.*git\+https:\/\/github\.com\/acme\/ext\.git/
    );
  });

  it('should refuse an answer that is not a commit hash', async () => {
    routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () => answer('<html>'));

    await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(/not a commit hash/);
  });

  it('should refuse a repository that commits no built output, saying a git source is installed as committed', async () => {
    // the manifest names dist/extension.mjs, and the repository holds source only
    repository('HEAD', SHA, [
      {
        data: JSON.stringify({ name: '@acme/ext', sigil: { extension: './dist/extension.mjs' } }),
        path: 'package/package.json',
      },
      { data: 'export default {}', path: 'package/src/extension.ts' },
    ]);

    await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
      /installed as it is committed.*nothing in it is built or run/
    );
    expect(left()).toEqual([]);
  });

  it('should not say that of a package that fails for another reason', async () => {
    repository('HEAD', SHA, [{ data: 'not json', path: 'package/package.json' }]);

    await expect(installExtension('github:acme/ext', { dir })).rejects.not.toThrow(
      /installed as it is committed/
    );
  });

  describe('with a GitHub token', () => {
    const TOKEN = 'ghp_FAKE0123456789abcdefghijklmnopqrstuv';

    /** The `authorization` header of every request made, in order, with `-` for none. */
    function sent(): string[] {
      return asked.map(({ headers }) => headers.authorization ?? '-');
    }

    it('should send no authorization at all when there is no token, and follow redirects as before', async () => {
      repository('HEAD', SHA);
      await installExtension('github:acme/ext', { dir });

      expect(sent()).toEqual(['-', '-']);
      expect(asked.map(({ redirect }) => redirect)).toEqual(['follow', 'follow']);
    });

    it('should send GITHUB_TOKEN to the API for both requests', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      await installExtension('github:acme/ext', { dir });

      expect(sent()).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
    });

    it('should read GH_TOKEN when GITHUB_TOKEN is not set, and prefer GITHUB_TOKEN when both are', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GH_TOKEN', `${TOKEN}-gh`);
      await installExtension('github:acme/ext', { dir });

      expect(sent()[0]).toBe(`Bearer ${TOKEN}-gh`);

      asked.length = 0;
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      await installExtension('github:acme/ext', { dir });

      expect(sent()[0]).toBe(`Bearer ${TOKEN}`);
    });

    it('should treat a blank variable as no token', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', '  ');
      vi.stubEnv('GH_TOKEN', '');
      await installExtension('github:acme/ext', { dir });

      expect(sent()).toEqual(['-', '-']);
    });

    it.each([
      [
        'codeload, where the tarball really goes',
        'https://codeload.github.com/acme/ext/legacy.tar.gz/x',
      ],
      [
        "a host that only starts like GitHub's",
        'https://api.github.com.evil.example/acme/ext.tar.gz',
      ],
      ["GitHub's API on another port", 'https://api.github.com:8443/acme/ext.tar.gz'],
      ['another host altogether', 'https://objects.example/acme/ext.tar.gz'],
    ])('should not send the token on to a redirect to %s', async (_name, location) => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);

      const tarball = routes.get(`https://api.github.com/repos/acme/ext/tarball/${SHA}`)!;

      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location }, status: 302 })
      );
      routes.set(location, tarball);
      await installExtension('github:acme/ext', { dir });

      expect(asked.map(({ url }) => url).at(-1)).toBe(location);
      expect(sent()).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`, '-']);
      // every hop is asked for by itself, so the runtime follows nothing with a header on it
      expect(asked.map(({ redirect }) => redirect)).toEqual(['manual', 'manual', 'manual']);
    });

    it('should not put the token back when a redirect that left the API comes back to it', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);

      const tarball = routes.get(`https://api.github.com/repos/acme/ext/tarball/${SHA}`)!;

      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location: 'https://objects.example/hop' }, status: 302 })
      );
      routes.set('https://objects.example/hop', () =>
        answer('', { headers: { location: 'https://api.github.com/back' }, status: 302 })
      );
      routes.set('https://api.github.com/back', tarball);
      await installExtension('github:acme/ext', { dir });

      expect(asked.map(({ url }) => url).at(-1)).toBe('https://api.github.com/back');
      expect(sent()).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`, '-', '-']);
    });

    it('should refuse a redirect to something that is not an address, without quoting it', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location: 'https://[bad/?sig=SIGNEDSECRET' }, status: 302 })
      );

      const error = await installExtension('github:acme/ext', { dir }).catch((e: Error) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as Error).message).toMatch(/redirect to something that is not an address/);
      expect((error as Error).message).not.toContain('SIGNEDSECRET');
    });

    it('should keep the token across a redirect that stays on the API, as a renamed repository answers with', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);

      const commits = routes.get('https://api.github.com/repos/acme/ext/commits/HEAD')!;

      routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
        answer('', {
          headers: { location: '/repositories/42/commits/HEAD' },
          status: 301,
        })
      );
      routes.set('https://api.github.com/repositories/42/commits/HEAD', commits);
      await installExtension('github:acme/ext', { dir });

      expect(sent().slice(0, 2)).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
    });

    it('should refuse a redirect to a URL that is not https, and send nothing to it', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location: 'http://api.github.com/x' }, status: 302 })
      );

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(/only https/);
      expect(asked.map(({ url }) => url)).not.toContain('http://api.github.com/x');
    });

    it('should stop a redirect that does not end', async () => {
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
        answer('', { headers: { location: '/repos/acme/ext/commits/HEAD' }, status: 302 })
      );

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /redirected .* more than 5 times/
      );
      expect(asked.length).toBe(6);
    });

    it('should never record the token, and the record is the same one an unauthenticated install writes', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      await installExtension('github:acme/ext', { dir });

      expect(record('ext').source).toEqual({ type: 'git', url: 'github:acme/ext' });
      expect(readFileSync(join(dir, 'ext', 'extension.json'), 'utf-8')).not.toContain('ghp_');
    });

    it('should not blame the token for an answer from the address a redirect led to', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location: 'https://objects.example/signed' }, status: 302 })
      );
      routes.set('https://objects.example/signed', () => answer('expired', { status: 401 }));

      const error = await installExtension('github:acme/ext', { dir }).catch((e: Error) => e);

      expect((error as Error).message).toBe('GitHub answered 401 for github:acme/ext.');
    });

    it('should say a 401 with no token was not about one', async () => {
      routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
        answer('', { status: 401 })
      );

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /^GitHub answered 401 for github:acme\/ext\.$/
      );
    });

    it.each([
      [401, /did not accept the token in GITHUB_TOKEN \(401\)/],
      [404, /or it is private and the token in GITHUB_TOKEN cannot read it/],
      [403, /refused the request with the token in GITHUB_TOKEN \(403\)/],
      [429, /refused the request with the token in GITHUB_TOKEN \(429\)/],
    ])(
      'should say %d in words that name the variable and never what it holds',
      async (status, pattern) => {
        vi.stubEnv('GITHUB_TOKEN', TOKEN);
        routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
          answer(`bad credentials ${TOKEN}`, { status })
        );

        const error = await installExtension('github:acme/ext', { dir }).catch((e: Error) => e);

        expect((error as Error).message).toMatch(pattern);
        expect(JSON.stringify(error)).not.toContain(TOKEN);
        expect((error as Error).message).not.toContain(TOKEN);
        expect(String((error as Error).stack)).not.toContain(TOKEN);
      }
    );

    it('should say a 500 as it would without a token', async () => {
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
        answer(`oops ${TOKEN}`, { status: 500 })
      );

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /^GitHub answered 500 for github:acme\/ext\.$/
      );
    });

    it('should not leak the token through a network failure that quotes it, in the message or the cause', async () => {
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      vi.stubGlobal('fetch', async () => {
        throw new TypeError(`fetch failed: ${TOKEN}`, {
          cause: new Error(`connect ECONNREFUSED sent ${TOKEN}`),
        });
      });

      const error = (await installExtension('github:acme/ext', { dir }).catch(
        (e: Error) => e
      )) as Error;

      expect(error.message).toMatch(
        /^Could not reach https:\/\/api\.github\.com\/repos\/acme\/ext\/commits\/HEAD \(/
      );
      expect(error.cause).toBeUndefined();
      expect(error.message).not.toContain(TOKEN);
      expect(String(error.stack)).not.toContain(TOKEN);
    });

    it.each([
      ['with a token', TOKEN],
      ['with none', undefined],
    ])(
      'should keep what an engine wrote about a redirect out of the message and the cause, %s',
      async (_name, token) => {
        vi.stubEnv('GITHUB_TOKEN', token);
        vi.stubGlobal('fetch', async () => {
          throw new TypeError('fetch failed', {
            cause: Object.assign(
              new Error('read failed for /file?sig=SIGNED by alice:hunter2@objects.example'),
              {
                code: 'ECONNRESET',
                input: 'https://[bad/?sig=SIGNED',
              }
            ),
          });
        });

        const error = (await installExtension('github:acme/ext', { dir }).catch(
          (e: Error) => e
        )) as Error;

        expect(error.message).toBe(
          'Could not reach https://api.github.com/repos/acme/ext/commits/HEAD (ECONNRESET). Installing from GitHub needs the network.'
        );
        expect(error.cause).toBeUndefined();
      }
    );

    it('should say a redirect with an empty Location is a redirect to the same address, and stop it', async () => {
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
        answer('', { headers: { location: '' }, status: 302 })
      );

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /more than 5 times/
      );
    });

    it('should not read an answer from a redirect target as one about the repository', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);
      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location: 'https://objects.example/signed' }, status: 302 })
      );
      routes.set('https://objects.example/signed', () => answer('gone', { status: 404 }));

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /^GitHub answered 404 for github:acme\/ext\.$/
      );
    });

    it('should say which address was unreachable, without its query', async () => {
      repository('HEAD', SHA);
      vi.stubEnv('GITHUB_TOKEN', TOKEN);

      const signed = 'https://codeload.github.com/acme/ext/legacy.tar.gz/abc?token=SIGNEDSECRET';

      routes.set(`https://api.github.com/repos/acme/ext/tarball/${SHA}`, () =>
        answer('', { headers: { location: signed }, status: 302 })
      );
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        asked.push({ headers: {}, redirect: init?.redirect, url });

        if (url === signed) {
          throw new TypeError('fetch failed', { cause: new Error(`getaddrinfo ENOTFOUND ${url}`) });
        }

        return routes.get(url)?.() ?? answer(SHA);
      });

      const error = (await installExtension('github:acme/ext', { dir }).catch(
        (e: Error) => e
      )) as Error;

      expect(error.message).toMatch(
        /^Could not reach https:\/\/codeload\.github\.com\/acme\/ext\/legacy\.tar\.gz\/abc\?…/
      );
      expect(error.message).not.toContain('SIGNEDSECRET');
    });

    it.each([
      ['a space in it', 'ghp_a b'],
      ['a line break in it', 'ghp_a\nb'],
      ['a character that is not ASCII', 'ghp_\u00e9'],
    ])('should refuse a variable with %s by its name, and fetch nothing', async (_name, value) => {
      vi.stubEnv('GITHUB_TOKEN', value);

      const error = await installExtension('github:acme/ext', { dir }).catch((e: Error) => e);

      expect((error as Error).message).toMatch(
        /^GITHUB_TOKEN is set, but what it holds is not a GitHub token/
      );
      expect((error as Error).message).not.toContain('ghp_');
      expect(asked).toEqual([]);
    });

    it('should name GH_TOKEN, not GITHUB_TOKEN, when that is the one used', async () => {
      vi.stubEnv('GH_TOKEN', TOKEN);
      routes.set('https://api.github.com/repos/acme/ext/commits/HEAD', () =>
        answer('', { status: 401 })
      );

      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /token in GH_TOKEN/
      );
    });

    it('should say a missing repository may need a token, when there is none', async () => {
      await expect(installExtension('github:acme/ext', { dir })).rejects.toThrow(
        /private, which this cannot read without a token \(set GITHUB_TOKEN\)/
      );
    });
  });
});

/** A repository in this test's own box, or in `root` when one is given. */
function repo(
  name: string,
  files: Record<string, string>,
  root = box
): { address: string; at: string; first: string } {
  return repositoryIn(root, name, files);
}

/**
 * What a case that runs `git` is given on Windows, and what the hook that makes its repositories
 * is (SIG-1167).
 *
 * Read from the logs of 79 Windows jobs between 2026-12-12 and 2026-12-14 (UTC). On a healthy runner
 * a `git` spawn is 25 to 150 ms, a repository 190 to 510 ms, an install 0.4 to 1 s, and the hook
 * below 0.4 to 0.7 s -- nowhere near 10 s. The failures are another regime, a runner that stalled:
 * there the hook, ten spawns, took about 30 s on one job (a spawn costing three seconds), and a
 * case that made its own repository and then installed took 30.4 s on two others, with the whole
 * file at 47 s to 73 s where a healthy run is 14 s. 30 s is the slowest measured, so three times
 * it is taken as 90 s: long enough that a stalled runner is not a failure, and short of the 180 s
 * `git` is itself given, so a `git` that hangs still fails here first. Every case of the
 * block that runs on Windows gets it, rather than the five that were seen to fail: other cases
 * of the block ran to 6 s on the same jobs, and the one with three fetches to 9.1 s. The two
 * cases with 30 s below do not run there.
 */
const GIT_TIMEOUT = 90_000;

const describeGit = describe.skipIf(whichSync('git') === undefined);

describeGit('installExtension() through git', { timeout: GIT_TIMEOUT }, () => {
  // The hook `GIT_TIMEOUT` was measured on, which was ten `git` spawns and is eight now that a
  // repository costs four (SIG-1205). It was 30 s (SIG-1069) and failed at that on one job.
  const SETUP_TIMEOUT = GIT_TIMEOUT;

  // The repositories the cases below only read. Each case used to make its own, five
  // `git` spawns apiece, and a case whose subject is an install paid for them inside
  // the 10 s a test is given -- which a slow Windows runner stretched to several times
  // what a healthy one takes (SIG-1083). Fetching from a repository writes nothing to
  // it, so one is as good as nine; a case that writes to its repository -- a commit, a
  // line of its config -- or whose repository has files of its own makes one of its own.
  //
  // `shared` is a scoped package with one file `export-ignore`d, because the first two cases
  // below are about exactly those and made a repository each (SIG-1167). A scoped name still
  // mounts as `ext`, which is what every other case reads, and a file left out of the archive is
  // one no other case looks for.
  let shared: { address: string; first: string };
  let elsewhere: { address: string; at: string; first: string };

  beforeAll(() => {
    const root = tempDir('sigil-ext-git-shared-');

    shared = repo(
      'shared',
      {
        ...built('@acme/ext', '1.0.0'),
        '.gitattributes': 'notes.md export-ignore\n',
        'notes.md': 'not part of a release\n',
      },
      root
    );
    elsewhere = repo('elsewhere', built('other', '1.0.0'), root);
  }, SETUP_TIMEOUT);

  it('should install the default branch, with the commit as its version', async () => {
    const { address, first } = shared;

    const installed = await installExtension(address, { dir });

    expect(installed.record).toMatchObject({
      kind: 'sigil',
      name: '@acme/ext',
      path: first,
      source: { type: 'git', url: address },
      version: first,
    });
    expect(first).toMatch(/^[0-9a-f]{40}$/);
    expect(existsSync(join(dir, 'ext', first, 'dist', 'extension.mjs'))).toBe(true);
    expect(left()).toEqual(['ext']);
  });

  it('should write nothing of git into the install, and honour export-ignore', async () => {
    const { address, first } = shared;

    await installExtension(address, { dir });

    const files = readdirSync(join(dir, 'ext', first));

    expect(files).not.toContain('.git');
    expect(files).not.toContain('notes.md');
    expect(files).toContain('package.json');
  });

  // One repository, made once, and one install per case. These were one test of five
  // installs, thirty-five `git` spawns in all, and on a slow Windows runner it ran
  // past vitest's 10 s though no spawn in it had hung (SIG-1069). A case that fails
  // is also now the ref that failed rather than the first of five.
  describe('a ref', () => {
    let refs: { address: string; first: string; second: string };

    beforeAll(() => {
      const root = tempDir('sigil-ext-git-refs-');
      const { address, at, first } = repo('refs', built('ext', '1.0.0'), root);

      git(at, 'tag', 'v1');
      git(at, 'checkout', '--quiet', '-b', 'next');
      refs = { address, first, second: commit(at, built('ext', '2.0.0'), 'second') };
    }, SETUP_TIMEOUT);

    // a commit hash is only known once the repository is made, so a case names its ref and
    // its commit as functions of it
    it.each([
      ['a tag', () => 'v1', (r: typeof refs) => r.first],
      ['a branch', () => 'next', (r: typeof refs) => r.second],
      ['a full commit hash', (r: typeof refs) => r.first, (r: typeof refs) => r.first],
      ['a ref that is the default branch', () => 'main', (r: typeof refs) => r.first],
    ])('should install %s at its own commit', async (_what, refOf, commitOf) => {
      const ref = refOf(refs);

      await installExtension(`${refs.address}#${ref}`, { dir });

      expect(record('ext').version).toBe(commitOf(refs));
      expect(record('ext').source).toEqual({ ref, type: 'git', url: refs.address });
    });

    it('should install the default branch as the repository was left, when no ref is given', async () => {
      await installExtension(refs.address, { dir });

      expect(record('ext').version).toBe(refs.second);
    });
  });

  it('should leave nothing, scratch directory included, when the ref is not there, and say what a ref is', async () => {
    const { address } = shared;

    await expect(installExtension(`${address}#nope`, { dir })).rejects.toThrow(
      /git fetch failed.*Is "nope" a branch, a tag or a full commit hash/s
    );
    expect(left()).toEqual([]);
  });

  it('should refuse a short hash, which a server is not asked to expand', async () => {
    const { address, first } = shared;

    await expect(installExtension(`${address}#${first.slice(0, 7)}`, { dir })).rejects.toThrow(
      /A short hash cannot be fetched/
    );
  });

  it('should name the address and not the machine path in a failure, and never a query', async () => {
    const missing = `git+${pathToFileURL(join(box, 'nothing-here')).href}?token=hunter2`;
    let message = '';

    try {
      await installExtension(missing, { dir });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/^git fetch failed for git\+file:\/\/\/.*nothing-here\?…: /);
    expect(message).not.toContain('hunter2');
  });

  it('should not print a query git decoded, which is not the spelling it was typed in', async () => {
    const missing = `git+${pathToFileURL(join(box, 'nothing-here')).href}?sig=alpha%2Fbeta`;
    const error = (await installExtension(missing, { dir }).catch((e: Error) => e)) as Error;

    expect(error.message).toMatch(/^git fetch failed/);
    expect(error.message).not.toContain('alpha');
  });

  it.skipIf(process.platform === 'win32')(
    'should not print an address git was sent to, or a token a helper repeats',
    async () => {
      const bin = join(box, 'bin');
      const real = whichSync('git')!;

      mkdirSync(bin);
      writeExecutable(
        join(bin, 'git'),
        `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = fetch ]; then\n    echo "redirect: https://objects.example/download?sig=SIGNED" >&2\n    echo "proxy socks5h://puser:ppass@proxy.example:1080" >&2\n    echo "credential rejected: $GITHUB_TOKEN" >&2\n    exit 128\n  fi\ndone\nexec '${real}' "$@"\n`
      );
      vi.stubEnv('PATH', `${bin}${delimiter}${process.env.PATH ?? ''}`);
      vi.stubEnv('GITHUB_TOKEN', 'ghp_FAKE_helper_token_0123456789');

      const { address } = shared;
      const error = (await installExtension(address, { dir }).catch((e: Error) => e)) as Error;

      expect(error.message).toMatch(/^git fetch failed/);
      expect(error.message).toContain('https://objects.example/download?…');
      expect(error.message).not.toContain('SIGNED');
      expect(error.message).not.toContain('ghp_FAKE');
      expect(error.message).not.toContain('ppass');
    }
  );

  it('should refuse a repository that commits no built output, saying so', async () => {
    const { address } = repo('unbuilt', {
      'package.json': JSON.stringify({ name: 'ext', sigil: { extension: './dist/extension.mjs' } }),
      'src/extension.ts': 'export default {};\n',
    });

    await expect(installExtension(address, { dir })).rejects.toThrow(
      /installed as it is committed.*nothing in it is built or run/s
    );
    expect(left()).toEqual([]);
  });

  it('should refuse a repository that holds a symbolic link, which the tar reader refuses of any archive', async () => {
    const { address, at } = repo('linked', built('ext', '1.0.0'));
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
      cwd: at,
      encoding: 'utf-8',
      input: '../../elsewhere',
    }).trim();

    // a link written into the index directly, so it is the same on a platform
    // where the file system cannot make one
    git(at, 'update-index', '--add', '--cacheinfo', `120000,${blob},dist/link`);
    git(at, 'commit', '--quiet', '--message', 'a link');

    await expect(installExtension(address, { dir })).rejects.toThrow(
      /"[^"]*dist\/link" is a symbolic link/
    );
    expect(left()).toEqual([]);
  });

  it('should not follow a GIT_DIR the caller was run with, which a git hook sets', async () => {
    const { address, first } = shared;
    const other = elsewhere;

    vi.stubEnv('GIT_DIR', join(other.at, '.git'));
    vi.stubEnv('GIT_WORK_TREE', other.at);

    await installExtension(address, { dir });

    expect(record('ext').version).toBe(first);
    // and the other repository was not made into the scratch one
    expect(git(other.at, 'rev-parse', 'HEAD')).toBe(other.first);
    expect(readdirSync(join(other.at, '.git')).filter((name) => name === 'FETCH_HEAD')).toEqual([]);
  });

  it('should read a repository whose only top-level entry is a directory as the GitHub half does, and refuse it', async () => {
    // `pkg/package.json` is not at the root of the package in either case
    const { address } = repo(
      'nested',
      Object.fromEntries(
        Object.entries(built('ext', '1.0.0')).map(([path, data]) => [`pkg/${path}`, data])
      )
    );

    await expect(installExtension(address, { dir })).rejects.toThrow(/package\.json/);
    expect(left()).toEqual([]);
  });

  it('should write a text file as committed, whatever core.autocrlf the machine has', async () => {
    const { address, first } = repo('eol', { ...built('ext', '1.0.0'), 'a.txt': 'a\nb\n' });

    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', 'core.autocrlf');
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'true');
    await installExtension(address, { dir });

    expect(readFileSync(join(dir, 'ext', first, 'a.txt'), 'utf-8')).toBe('a\nb\n');
  });

  it('should say a url.<base>.insteadOf may be why a transport is not allowed', async () => {
    const { address } = shared;

    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.https://elsewhere.invalid/.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', address.replace(/^git\+/, '').replace(/[^/]*$/, ''));

    await expect(installExtension(address, { dir })).rejects.toThrow(/insteadOf/);
  });

  it.skipIf(process.platform === 'win32')(
    "should not run a hook in the source repository's own config when it fetches from it",
    async () => {
      const { address, at } = repo('hooked', built('ext', '1.0.0'));
      const marker = join(box, 'hook-ran');

      writeFileSync(
        join(at, '.git', 'config'),
        `${readFileSync(join(at, '.git', 'config'), 'utf-8')}[uploadpack]\n\tpackObjectsHook = touch ${marker}\n`
      );
      await installExtension(address, { dir });

      expect(existsSync(marker)).toBe(false);
    }
  );

  it('should say git is needed, and that GitHub does not need it, when it is not installed', async () => {
    const empty = join(box, 'empty-path');

    mkdirSync(empty);
    vi.stubEnv('PATH', empty);
    vi.stubEnv('Path', empty);

    await expect(installExtension('git+https://host.example/a/b.git', { dir })).rejects.toThrow(
      /needs git, and it is not on your PATH.*github:user\/repo/
    );
    expect(left()).toEqual([]);
  });

  it('should refuse an --integrity for a git source', async () => {
    const { address } = shared;

    await expect(
      installExtension(address, { dir, integrity: `sha512-${'A'.repeat(86)}==` })
    ).rejects.toThrow(/pinned by its commit/);
  });

  describe('the size limit, which is held while git writes the archive', () => {
    /** A parsed `git+file://` source for a repository. */
    function sourceOf(address: string): Extract<ParsedSource, { kind: 'git' }> {
      const parsed = parseSource(address);

      if (parsed.kind !== 'git') {
        throw new Error('not a git source');
      }

      return parsed;
    }

    it('should refuse a tree larger than the limit, naming the limit, and leave nothing', async () => {
      const { address } = repo('big', {
        ...built('ext', '1.0.0'),
        'blob.bin': 'x'.repeat(2 * 1024 * 1024),
      });

      await expect(fetchGit(sourceOf(address), dir, 1024 * 1024)).rejects.toThrow(
        /^Refusing git\+file:\/\/\/.*: its tree is larger than 1 MiB/
      );
      expect(left()).toEqual([]);
    });

    // three whole fetches, each five `git` processes, which a loaded Windows runner took
    // longer than the default ten seconds over (9.1 s on a stalled job, run 49152026759) -- it
    // is given the block's `GIT_TIMEOUT`, which is room for fifteen spawns at three seconds each
    it('should take a tree that is the limit and no more, as the download does', async () => {
      const { address } = shared;
      const { bytes } = await fetchGit(sourceOf(address), dir);

      // the archive is whole, so a limit of exactly its size is enough and one byte less is not
      await expect(fetchGit(sourceOf(address), dir, bytes.length)).resolves.toMatchObject({
        bytes,
      });
      await expect(fetchGit(sourceOf(address), dir, bytes.length - 1)).rejects.toThrow(
        /its tree is larger than/
      );
    });

    it.skipIf(process.platform === 'win32')(
      'should stop a git that never stops writing, rather than wait for it to finish',
      async () => {
        // a `git` whose `archive` writes without end: a file written and measured
        // afterwards would be waited on for the 180 seconds git is given
        const bin = join(box, 'bin');
        const real = whichSync('git')!;

        mkdirSync(bin);
        writeExecutable(
          join(bin, 'git'),
          `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = archive ]; then exec yes; fi\ndone\nexec '${real}' "$@"\n`
        );
        vi.stubEnv('PATH', `${bin}${delimiter}${process.env.PATH ?? ''}`);

        const { address } = shared;
        const started = Date.now();

        await expect(fetchGit(sourceOf(address), dir, 1024 * 1024)).rejects.toThrow(
          /its tree is larger than 1 MiB/
        );
        expect(Date.now() - started).toBeLessThan(20_000);
        expect(left()).toEqual([]);
      },
      30_000
    );

    it.skipIf(process.platform === 'win32')(
      'should not call a git that fills its standard error a tree that is too large',
      async () => {
        const bin = join(box, 'bin');
        const real = whichSync('git')!;

        mkdirSync(bin);
        writeExecutable(
          join(bin, 'git'),
          `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = archive ]; then exec yes noise 1>&2; fi\ndone\nexec '${real}' "$@"\n`
        );
        vi.stubEnv('PATH', `${bin}${delimiter}${process.env.PATH ?? ''}`);

        const { address } = shared;

        const error = (await fetchGit(sourceOf(address), dir, 1024 * 1024).catch(
          (e: Error) => e
        )) as Error;

        expect(error.message).toMatch(/^git archive failed for .*noise/);
        expect(error.message).not.toMatch(/larger than/);
      },
      30_000
    );
  });
});

describe('what git is run with', () => {
  it('should never be allowed to ask a question', () => {
    const env = gitEnvironment();

    expect(env.GIT_TERMINAL_PROMPT).toBe('0');
    expect(env.GCM_INTERACTIVE).toBe('never');
  });

  it('should make ssh fail rather than ask, unless the caller chose how ssh is run', () => {
    vi.stubEnv('GIT_SSH_COMMAND', undefined);
    vi.stubEnv('GIT_SSH', undefined);
    expect(gitEnvironment().GIT_SSH_COMMAND).toBe('ssh -o BatchMode=yes');

    vi.stubEnv('GIT_SSH_COMMAND', 'ssh -i /key');
    expect(gitEnvironment().GIT_SSH_COMMAND).toBe('ssh -i /key');

    vi.stubEnv('GIT_SSH_COMMAND', undefined);
    vi.stubEnv('GIT_SSH', '/bin/my-ssh');
    expect(gitEnvironment().GIT_SSH_COMMAND).toBeUndefined();
  });

  it.each([
    ['ssh -i /key', 'ssh -i /key -o BatchMode=yes'],
    [
      '"C:/Program Files/Git/usr/bin/ssh.exe" -i /key',
      '"C:/Program Files/Git/usr/bin/ssh.exe" -i /key -o BatchMode=yes',
    ],
    ['/usr/bin/ssh -F /my\\ config', '/usr/bin/ssh -F /my\\ config -o BatchMode=yes'],
    ['  ssh -i /key\n', 'ssh -i /key -o BatchMode=yes'],
    ['', 'ssh -o BatchMode=yes'],
  ])(
    'should add batch mode to the ssh command %j that git is configured with',
    (configured, expected) => {
      vi.stubEnv('GIT_SSH_COMMAND', undefined);
      vi.stubEnv('GIT_SSH', undefined);

      expect(gitEnvironment(configured).GIT_SSH_COMMAND).toBe(expected);
    }
  );

  it.each([
    'plink -batch -i /key',
    'my-ssh-wrapper --key work',
    'ssh -i /key # work',
    'ssh -i /key; true',
    'ssh -i /key 2>&1',
    'ssh -i /key \\',
  ])(
    'should hand a configured command that batch mode would not reach as it is: %j',
    (configured) => {
      vi.stubEnv('GIT_SSH_COMMAND', undefined);
      vi.stubEnv('GIT_SSH', undefined);

      expect(gitEnvironment(configured).GIT_SSH_COMMAND).toBe(configured);
    }
  );

  it("should leave the caller's own ssh alone whatever git is configured with", () => {
    vi.stubEnv('GIT_SSH_COMMAND', 'ssh -i /env-key');
    expect(gitEnvironment('ssh -i /configured').GIT_SSH_COMMAND).toBe('ssh -i /env-key');

    vi.stubEnv('GIT_SSH_COMMAND', undefined);
    vi.stubEnv('GIT_SSH', '/bin/my-ssh');
    expect(gitEnvironment('ssh -i /configured').GIT_SSH_COMMAND).toBeUndefined();
  });

  it.each([
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_COMMON_DIR',
    'GIT_NAMESPACE',
    'GIT_PREFIX',
    'GIT_SHALLOW_FILE',
    'GIT_GRAFT_FILE',
    'GIT_CONFIG_PARAMETERS',
  ])(
    'should not carry %s, which points git at a repository that is not the scratch one',
    (name) => {
      vi.stubEnv(name, join(box, 'somewhere'));

      expect(gitEnvironment()[name]).toBeUndefined();
    }
  );

  it.each(['Git_Terminal_Prompt', 'git_terminal_prompt'])(
    'should not leave %s beside the one that stops a prompt, which Windows would read first',
    (name) => {
      vi.stubEnv(name, '1');

      const env = gitEnvironment();
      const spellings = Object.keys(env).filter((key) => /^git_terminal_prompt$/i.test(key));

      expect(spellings).toEqual(['GIT_TERMINAL_PROMPT']);
      expect(env.GIT_TERMINAL_PROMPT).toBe('0');
    }
  );

  it('should keep the PATH, which is how git finds ssh and its helpers', () => {
    expect(gitEnvironment().PATH ?? gitEnvironment().Path).toContain(
      (process.env.PATH ?? process.env.Path ?? '').split(delimiter)[0]!
    );
  });
});

describe.skipIf(process.platform === 'win32' || whichSync('git') === undefined)(
  'which ssh git is run with',
  () => {
    /** An `ssh` that writes down what it was run with and then fails, so nothing is reached. */
    function fakeSsh(): { log: string; command: string } {
      const bin = join(box, 'bin');
      const log = join(box, 'ssh-args');

      mkdirSync(bin);
      writeExecutable(join(bin, 'ssh'), `#!/bin/sh\necho "$@" > '${log}'\nexit 255\n`);

      return { command: join(bin, 'ssh'), log };
    }

    beforeEach(() => {
      vi.stubEnv('GIT_SSH_COMMAND', undefined);
      vi.stubEnv('GIT_SSH', undefined);
      // the caller's own configuration is nothing this is about, and is not read
      vi.stubEnv('GIT_CONFIG_GLOBAL', join(box, 'no-global-config'));
      vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    });

    it('should run the ssh command core.sshCommand names, with batch mode after it and not instead of it', async () => {
      const { command, log } = fakeSsh();

      vi.stubEnv('GIT_CONFIG_COUNT', '1');
      vi.stubEnv('GIT_CONFIG_KEY_0', 'core.sshCommand');
      vi.stubEnv('GIT_CONFIG_VALUE_0', `"${command}" -i /work_key`);

      await expect(
        installExtension('git+ssh://git@host.invalid/acme/private.git', { dir })
      ).rejects.toThrow(/git fetch failed/);

      expect(readFileSync(log, 'utf-8')).toMatch(/^-i \/work_key -o BatchMode=yes /);
    });

    it('should not name the scratch repository in what git says of a failed fetch', async () => {
      const bin = join(box, 'bin');
      const ssh = join(bin, 'ssh');

      mkdirSync(bin);
      // what a transport prints of where it was run is what git passes on as its own message
      writeExecutable(ssh, '#!/bin/sh\necho "failed in $(pwd)" >&2\nexit 255\n');
      vi.stubEnv('PATH', `${bin}${delimiter}${process.env.PATH ?? ''}`);

      const thrown = await installExtension('git+ssh://git@host.invalid/acme/private.git', {
        dir,
      }).catch((error: unknown) => error);

      expect((thrown as Error).message).toMatch(
        /git fetch failed .*failed in the repository(?!\/)/
      );
      expect((thrown as Error).message).not.toContain('.partial');
    });

    it('should make an ssh that nothing configured fail rather than ask', async () => {
      const { command, log } = fakeSsh();

      vi.stubEnv('PATH', `${dirname(command)}${delimiter}${process.env.PATH ?? ''}`);

      await expect(
        installExtension('git+ssh://git@host.invalid/acme/private.git', { dir })
      ).rejects.toThrow(/git fetch failed/);

      expect(readFileSync(log, 'utf-8')).toMatch(/^-o BatchMode=yes /);
    });
  }
);

/**
 * Git prints its own spelling of a path, and that is the one thing a scratch-directory rewrite
 * cannot be tested on by writing the spelling by hand (SIG-1080): Git for Windows prints
 * `C:/Users/...`, forward-slashed, and a test that wrote that form itself would pass whatever git
 * printed. So git is made to print where it is. A transport is a shell command to git
 * (`GIT_SSH_COMMAND`, and `sh` ships with Git for Windows as well), and this one runs git again to
 * say where it was started -- no `ssh` stub, which is a POSIX script, so this runs on every job,
 * the Windows ones included, where the ssh tests above are skipped.
 */
describe.skipIf(whichSync('git') === undefined)(
  'what git itself prints of the scratch repository',
  () => {
    it('should not name the scratch directory in what git says of where it was run', async () => {
      vi.stubEnv('GIT_SSH', undefined);
      vi.stubEnv('GIT_SSH_COMMAND', 'echo "at=$(git rev-parse --show-toplevel)" >&2; exit 255 #');
      // the caller's own configuration is nothing this is about, and is not read
      vi.stubEnv('GIT_CONFIG_GLOBAL', join(box, 'no-global-config'));
      vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

      const thrown = await installExtension('git+ssh://git@host.invalid/acme/private.git', {
        dir,
      }).catch((error: unknown) => error);
      const said = (thrown as Error).message;

      // git did print where it was, and it was put as the repository: without that the other two
      // lines would hold of a git that said nothing at all
      expect(said).toMatch(/git fetch failed .*at=the repository(?!\/)/s);
      expect(said).not.toContain('.partial');
      expect(left()).toEqual([]);
    });
  }
);

describe('the extensions command, for a git source', () => {
  /** Runs `host extensions <argv>`. */
  function run(...argv: string[]): ReturnType<typeof runCommand> {
    return runCommand({
      argv: ['extensions', ...argv],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });
  }

  it('should install from GitHub, say where from with the ref, and not warn that nothing was verified', async () => {
    const bytes = tgz(
      sigilPkg('@acme/ext', '1.0.0').map((m) => ({
        ...m,
        path: m.path.replace(/^package\//, 'acme-ext-aaaaaaa/'),
      }))
    );

    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/commits/v1') ? answer(SHA) : answer(bytes)
    );

    const ran = await run('install', 'acme/ext#v1');

    expect(ran.out).toBe(`Installed ext ${SHA} (sigil) from github:acme/ext#v1\n`);
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);

    const listed = await run('list');

    expect(listed.out).toContain('github:acme/ext#v1');
    expect(listed.out).not.toContain('unverified');

    const json = JSON.parse((await run('list', '--json')).out);

    expect(json.extensions[0]).toMatchObject({ source: 'github:acme/ext#v1', version: SHA });
  });

  it('should print an ssh address with its user and a query as ?…, for a record written by another version', async () => {
    mkdirSync(join(dir, 'ext'), { recursive: true });
    mkdirSync(join(dir, 'ext', 'abc'));
    writeFileSync(
      join(dir, 'ext', 'extension.json'),
      JSON.stringify({
        format: 1,
        kind: 'sigil',
        linked: false,
        name: 'ext',
        path: 'abc',
        source: {
          ref: 'v1',
          type: 'git',
          url: 'git+ssh://git@host.example/a/b.git?token=hunter2',
        },
        version: 'abc',
      })
    );

    const listed = await run('list');

    expect(listed.out).toContain('git+ssh://git@host.example/a/b.git?…#v1');
    expect(listed.out).not.toContain('hunter2');
  });

  it('should show a commit as its first 12 digits in the table, and all of them in --json', async () => {
    const commits = {
      a: '0123456789abcdef0123456789abcdef01234567',
      c: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      d: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      // not a commit as sigil writes one, so it is shown as it is
      e: 'cafebabecafebabecafebabecafebabecafebabe.1',
    };

    for (const [mount, version] of Object.entries(commits)) {
      mkdirSync(join(dir, mount, version), { recursive: true });
      writeFileSync(
        join(dir, mount, 'extension.json'),
        JSON.stringify({
          format: 1,
          kind: 'sigil',
          linked: false,
          name: mount,
          path: version,
          // `d` is an npm package whose version happens to be forty hex digits
          source:
            mount === 'd' ? { spec: mount, type: 'npm' } : { type: 'git', url: 'github:acme/ext' },
          version,
        })
      );
    }

    const table = (await run('list')).out;

    expect(table).toContain('0123456789ab  ');
    expect(table).toContain('fedcba987654  ');
    expect(table).not.toContain(commits.a.slice(0, 13));
    expect(table).not.toContain(commits.c.slice(0, 13));
    // not a git record, so what it says is what it is
    expect(table).toContain(commits.d);
    expect(table).toContain(commits.e);

    const json = JSON.parse((await run('list', '--json')).out) as {
      extensions: { mount: string; version: string }[];
    };

    expect(
      Object.fromEntries(json.extensions.map(({ mount, version }) => [mount, version]))
    ).toEqual(commits);
  });

  it('should describe the sources it takes, git among them', async () => {
    const ran = await run('install', '--help');

    expect(ran.out).toContain('git repository');
  });
});
