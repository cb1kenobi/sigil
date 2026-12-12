import { writeExecutable } from '../../sigil/test/executable.ts';
import { tempDir } from './temp.ts';
import { readWorkflow, runBlocks } from './workflow.ts';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `scripts/check-release.mjs` is what the publish workflow's `build` job asks
 * before it installs anything: would this release publish all of the packages,
 * or only some of them. The decision is a pure function over an injected
 * registry lookup, so most of this never touches a registry; the one test that
 * runs the script as the workflow does puts a fake `npm` first on `PATH`.
 *
 * What is deliberately not here is a test against the real registry -- the
 * suite reaches for no network (`test/setup.ts`), and an answer that changed
 * the day a package was published would be a failure nobody caused.
 */
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const script = resolve(repo, 'scripts/check-release.mjs');

interface Pkg {
  dir?: string;
  name: string;
  version: string;
}

interface SpawnResult {
  error?: Error;
  status: number | null;
  stderr?: string;
  stdout?: string;
}

const mod = (await import(pathToFileURL(script).href)) as {
  checkRelease(input: {
    exists: (name: string, version: string) => boolean;
    packages: Pkg[];
    prerelease: boolean;
  }): { errors: string[]; notes: string[] };
  npmExists(
    name: string,
    version: string,
    options?: { spawn?: (cmd: string, args: string[], opts: unknown) => SpawnResult }
  ): boolean;
  publishedPackages(repo: string): Pkg[];
};

/** What the workspace publishes, read the way `the root build filter` reads it, not the script's way. */
function workspacePackages(): Pkg[] {
  const dir = join(repo, 'packages');
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => JSON.parse(readFileSync(join(dir, entry.name, 'package.json'), 'utf8')))
    .filter((manifest) => manifest.private !== true)
    .map(({ name, version }) => ({ name, version }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

const set = (names: string[], version = '1.0.0'): Pkg[] => names.map((name) => ({ name, version }));
const seven = set(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
const is =
  (...present: string[]) =>
  (name: string) =>
    present.includes(name);

describe('the packages a release publishes', () => {
  it('should be every non-private package in the workspace', () => {
    const expected = workspacePackages();
    // otherwise both sides are empty and equal
    expect(expected.length).toBeGreaterThan(1);
    expect(expected.map((p) => p.name)).toContain('@ttylabs/sigil');

    expect(
      mod
        .publishedPackages(repo)
        .map(({ name, version }) => ({ name, version }))
        .toSorted((a, b) => a.name.localeCompare(b.name))
    ).toStrictEqual(expected);
  });

  it('should leave out a private package and name each one by its manifest', () => {
    const root = tempDir('sigil-release-list-');
    for (const [dir, manifest] of Object.entries({
      alpha: { name: '@x/alpha', version: '1.2.3' },
      site: { name: 'site', version: '0.0.0', private: true },
      beta: { name: '@x/beta-renamed', version: '1.2.3' },
    })) {
      mkdirSync(join(root, 'packages', dir), { recursive: true });
      writeFileSync(join(root, 'packages', dir, 'package.json'), JSON.stringify(manifest));
    }
    // a file beside the package directories is not a package
    writeFileSync(join(root, 'packages', 'README.md'), '');

    expect(mod.publishedPackages(root)).toStrictEqual([
      { dir: 'alpha', name: '@x/alpha', version: '1.2.3' },
      { dir: 'beta', name: '@x/beta-renamed', version: '1.2.3' },
    ]);
  });
});

describe('a release that may go ahead', () => {
  it('should be allowed when none of the packages is on the registry', () => {
    const { errors, notes } = mod.checkRelease({
      packages: seven,
      prerelease: false,
      exists: is(),
    });

    expect(errors).toStrictEqual([]);
    expect(notes.join('\n')).toContain('fresh release');
  });

  it('should be allowed when all of them are, which is a re-run', () => {
    const { errors, notes } = mod.checkRelease({
      packages: seven,
      prerelease: false,
      exists: is('a', 'b', 'c', 'd', 'e', 'f', 'g'),
    });

    expect(errors).toStrictEqual([]);
    expect(notes.join('\n')).toContain('no-op');
  });
});

describe('a partial release', () => {
  it('should be refused, naming the packages that already exist', () => {
    // the shape of the defect: the runtime and the toolchain are published and
    // the other five are not
    const { errors } = mod.checkRelease({
      packages: seven,
      prerelease: false,
      exists: is('a', 'b'),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('only part of the 7 packages');
    expect(errors[0]).toContain('a@1.0.0, b@1.0.0 are already on npm');
    expect(errors[0]).toContain('c@1.0.0, d@1.0.0, e@1.0.0, f@1.0.0, g@1.0.0 are not');
  });

  it('should be refused when one package alone is missing, and when one alone exists', () => {
    for (const present of [['a', 'b', 'c', 'd', 'e', 'f'], ['g']]) {
      const { errors } = mod.checkRelease({
        packages: seven,
        prerelease: false,
        exists: is(...present),
      });

      expect(errors, present.join()).toHaveLength(1);
      for (const name of present) expect(errors[0]).toContain(`${name}@1.0.0`);
    }
  });

  it('should be refused for a single package with the sentence in the singular', () => {
    const { errors } = mod.checkRelease({
      packages: set(['a', 'b']),
      prerelease: false,
      exists: is('a'),
    });

    expect(errors[0]).toContain('a@1.0.0 is already on npm, and b@1.0.0 is not');
  });

  it('should not ask the registry about a name other than the one at its version', () => {
    const asked: string[] = [];
    mod.checkRelease({
      packages: [{ name: 'a', version: '2.0.0' }],
      prerelease: false,
      exists: (name, version) => {
        asked.push(`${name}@${version}`);
        return false;
      },
    });

    expect(asked).toStrictEqual(['a@2.0.0']);
  });

  it('should let a lookup that cannot answer fail the check rather than read as absent', () => {
    expect(() =>
      mod.checkRelease({
        packages: seven,
        prerelease: false,
        exists: () => {
          throw new Error('getaddrinfo ENOTFOUND registry.npmjs.org');
        },
      })
    ).toThrow(/ENOTFOUND/);
  });
});

describe('the dist-tag and the version', () => {
  it('should refuse a prerelease version on a release not marked as a prerelease', () => {
    const { errors } = mod.checkRelease({
      packages: set(['a', 'b'], '1.0.0-rc.1'),
      prerelease: false,
      exists: is(),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('tagged latest');
    expect(errors[0]).toContain('a@1.0.0-rc.1, b@1.0.0-rc.1 are a prerelease version');
  });

  it('should refuse a release version on a release marked as a prerelease', () => {
    const { errors } = mod.checkRelease({
      packages: set(['a']),
      prerelease: true,
      exists: is(),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('tagged next');
    expect(errors[0]).toContain('a@1.0.0 is not a prerelease version');
  });

  it('should accept each version on the release that matches it', () => {
    for (const [version, prerelease] of [
      ['1.0.0', false],
      ['1.0.0+build.5', false],
      ['1.0.0-rc.1', true],
      ['1.0.0-0', true],
      ['1.0.0-rc.1+build.5', true],
    ] as const) {
      const { errors } = mod.checkRelease({
        packages: set(['a'], version),
        prerelease,
        exists: is(),
      });

      expect(errors, version).toStrictEqual([]);
    }
  });

  it('should refuse a version that is not semver', () => {
    for (const version of ['1.0', 'v1.0.0', '', 'latest']) {
      const { errors } = mod.checkRelease({
        packages: set(['a'], version),
        prerelease: false,
        exists: is(),
      });

      expect(errors[0], version).toContain('not a semver version');
    }
  });

  it('should not ask the registry about a version that is not one', () => {
    // `name@latest` is a dist-tag and would answer "exists"; and a lookup that
    // failed would replace the reason with "could not check"
    const { errors } = mod.checkRelease({
      packages: set(['a'], 'latest'),
      prerelease: false,
      exists: () => {
        throw new Error('asked');
      },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('not a semver version');
  });

  it('should report both a partial set and a wrong tag, not only the first', () => {
    const { errors } = mod.checkRelease({
      packages: set(['a', 'b'], '1.0.0-rc.1'),
      prerelease: false,
      exists: is('a'),
    });

    expect(errors).toHaveLength(2);
  });
});

describe('asking npm', () => {
  const answer = (result: SpawnResult) => () => result;

  it('should read `npm view` printing the version as a version that exists', () => {
    expect(
      mod.npmExists('@x/a', '1.0.0', {
        spawn: answer({ status: 0, stdout: '"1.0.0"\n', stderr: 'npm notice New major version' }),
      })
    ).toBe(true);
  });

  it('should read an E404 as a version that does not exist, from either stream', () => {
    // npm has put its error JSON on stdout and its `npm error code` line on
    // stderr; either is the registry saying no such version
    expect(
      mod.npmExists('@x/a', '1.0.0', {
        spawn: answer({
          status: 1,
          stdout: '{\n  "error": {\n    "code": "E404"\n  }\n}\n',
          stderr: '',
        }),
      })
    ).toBe(false);
    expect(
      mod.npmExists('@x/a', '1.0.0', {
        spawn: answer({ status: 1, stdout: '', stderr: 'npm error code E404\n' }),
      })
    ).toBe(false);
  });

  it('should read an exit 0 that printed nothing as a version that does not exist', () => {
    expect(mod.npmExists('@x/a', '1.0.0', { spawn: answer({ status: 0, stdout: '' }) })).toBe(
      false
    );
  });

  it('should throw on any other failure, which is not an answer', () => {
    for (const result of [
      { status: 1, stdout: '', stderr: 'npm error code ENOTFOUND\nnpm error network\n' },
      { status: 1, stdout: '', stderr: 'npm error code E503\n' },
      { status: null, stdout: '', stderr: '' },
      { status: null, error: new Error('spawn npm ENOENT') },
    ]) {
      expect(() => mod.npmExists('@x/a', '1.0.0', { spawn: answer(result) })).toThrow();
    }
  });

  it('should ask for exactly the name and version, on the registry publish uses', () => {
    const calls: string[][] = [];
    mod.npmExists('@x/a', '1.2.3', {
      spawn: (_cmd, args) => {
        calls.push(args);
        return { status: 0, stdout: '"1.2.3"' };
      },
    });

    expect(calls).toStrictEqual([
      ['view', '@x/a@1.2.3', 'version', '--json', '--registry', 'https://registry.npmjs.org/'],
    ]);
  });
});

describe('the script, run as the workflow runs it', () => {
  // `npm` here is a shell script that answers from a file, which is a program
  // only a POSIX `PATH` lookup finds
  describe.skipIf(process.platform === 'win32')('with a fake npm', () => {
    const published = workspacePackages();
    const ahead = published[0]?.version.includes('-') === true;

    function run(present: string[], env: Record<string, string | undefined> = {}) {
      const dir = tempDir('sigil-release-npm-');
      writeFileSync(join(dir, 'present.txt'), present.map((entry) => `${entry}\n`).join(''));
      const npm = join(dir, 'npm');
      // through `writeExecutable()`, which never holds the stub open for writing in
      // this process: Linux refuses to exec a file a forked sibling still has a
      // writer on (SIG-482)
      writeExecutable(
        npm,
        [
          '#!/bin/sh',
          `if [ "$FAKE_NPM_DOWN" = 1 ]; then echo "npm error code ENOTFOUND" >&2; exit 1; fi`,
          `if grep -qxF "$2" "${join(dir, 'present.txt')}"; then echo "\\"$2\\""; exit 0; fi`,
          'echo \'{"error":{"code":"E404"}}\'; echo "npm error code E404" >&2; exit 1',
          '',
        ].join('\n')
      );
      return spawnSync(process.execPath, [script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${dir}${delimiter}${process.env.PATH}`,
          RELEASE_PRERELEASE: String(ahead),
          ...env,
        },
      });
    }

    const all = published.map(({ name, version }) => `${name}@${version}`);

    it('should exit 0 for a fresh release and for a re-run', () => {
      expect(run([]).status).toBe(0);
      expect(run(all).status).toBe(0);
    });

    it('should exit 1 for a partial set, naming what already exists', () => {
      const result = run(all.slice(0, 1));

      expect(result.status).toBe(1);
      expect(result.stdout).toContain(`::error::a release would publish only part of the`);
      expect(result.stdout).toContain(`${all[0]} is already on npm`);
    });

    it('should exit 1 when npm could not be reached, rather than call it a fresh release', () => {
      const result = run([], { FAKE_NPM_DOWN: '1' });

      expect(result.status).toBe(1);
      expect(result.stdout).toContain('could not check the release against npm');
      expect(result.stdout).toContain('ENOTFOUND');
    });

    it('should exit 1 when the release flag disagrees with the versions', () => {
      const result = run([], { RELEASE_PRERELEASE: String(!ahead) });

      expect(result.status).toBe(1);
      expect(result.stdout).toContain(
        ahead ? 'not marked as a prerelease' : 'marked as a prerelease'
      );
    });

    it('should refuse, and not do nothing, when run through a symlink', () => {
      // `process.argv[1]` keeps the link and `import.meta.url` does not, and a
      // script that decides it was imported prints nothing and exits 0
      const dir = tempDir('sigil-release-link-');
      const link = join(dir, 'check-release.mjs');
      symlinkSync(script, link);
      const result = spawnSync(process.execPath, [link], {
        encoding: 'utf8',
        env: { ...process.env, RELEASE_PRERELEASE: 'bogus' },
      });

      expect(result.status).toBe(1);
      expect(result.stdout).toContain('RELEASE_PRERELEASE');
    });

    it.each([undefined, '', 'yes'])('should exit 1 when RELEASE_PRERELEASE is %j', (flag) => {
      const result = run([], { RELEASE_PRERELEASE: flag });

      expect(result.status).toBe(1);
      expect(result.stdout).toContain('RELEASE_PRERELEASE');
    });
  });
});

describe('the publish workflow', () => {
  const text = readFileSync(resolve(repo, '.github/workflows/publish.yml'), 'utf8');
  const jobs = readWorkflow(text).jobs;
  const buildSteps = jobs.get('build')?.steps ?? [];
  const names = buildSteps.map((s) => s.name);
  const step = buildSteps.find((s) => s.name === 'Check the release against the registry');

  it('should run the check in the build job, before the install', () => {
    expect(step).toBeDefined();
    expect(runBlocks(step?.lines ?? []).map((block) => block.trim())).toStrictEqual([
      'node scripts/check-release.mjs',
    ]);
    expect(names.indexOf('Check the release against the registry')).toBeLessThan(
      names.indexOf('Install dependencies')
    );
  });

  it('should hand the script the release flag through env, not an expression in the script', () => {
    expect(step?.lines).toContain(
      '          RELEASE_PRERELEASE: ${{ github.event.release.prerelease }}'
    );
  });

  it('should not run in the publish job, where a half-finished release is finished', () => {
    // re-running the failed `publish` job has to publish what is missing; the
    // same check there would refuse the half-published set it exists to finish
    expect((jobs.get('publish')?.lines ?? []).join('\n')).not.toContain('check-release');
  });

  it('should not read the registry with the token', () => {
    expect((step?.lines ?? []).join('\n')).not.toContain('secrets.');
  });
});
