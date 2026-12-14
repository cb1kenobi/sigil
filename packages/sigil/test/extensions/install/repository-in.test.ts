import { whichSync } from '../../../src/which.js';
import { tempDir } from '../../temp.js';
import { built, git, repositoryIn } from './helpers.js';
import * as childProcess from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Every `git` the helpers spawn, so a test can count what `repositoryIn()` costs. */
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();

  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});

/**
 * What a test repository costs (SIG-1205).
 *
 * Every installer case that runs `git` makes one of these first, and on a Windows runner that
 * stalls a spawn takes about three seconds, so the number of spawns is the cost. `init
 * --initial-branch=main` is one of them where `init` and `symbolic-ref` were two.
 *
 * `GIT_CONFIG_COUNT` is how a test says what the user's own config says. `git()` sets
 * `GIT_CONFIG_GLOBAL` to nothing, so a file named there would be ignored and the test would pass
 * whatever the helper did; the three `GIT_CONFIG_*` variables below are read after the files and
 * before `-c`, so they reach the `init` the way a `~/.gitconfig` would.
 */
describe.skipIf(whichSync('git') === undefined)('repositoryIn()', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** The arguments of each `git` spawned while `run` ran, without the identity flags. */
  function spawned(run: () => void): string[][] {
    const spy = vi.mocked(childProcess.execFileSync);

    spy.mockClear();
    run();

    return spy.mock.calls.map(([, args]) =>
      (args as string[]).filter((arg) => arg !== '-c').slice(3)
    );
  }

  it('should make its repository with four git spawns', () => {
    const box = tempDir('sigil-repository-in-');
    const calls = spawned(() => {
      repositoryIn(box, 'ext', built('ext', '1.0.0'));
    });

    expect(calls.map(([command]) => command)).toEqual(['init', 'add', 'commit', 'rev-parse']);
  });

  it('should be on main whatever init.defaultBranch says', () => {
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', 'init.defaultBranch');
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'trunk');

    const box = tempDir('sigil-repository-in-');
    const { at } = repositoryIn(box, 'ext', built('ext', '1.0.0'));

    // the environment really does say `trunk`: a plain `init` (no flag) is on it
    git(box, 'init', '--quiet', 'plain');
    expect(git(box, '-C', 'plain', 'symbolic-ref', 'HEAD')).toBe('refs/heads/trunk');
    expect(git(at, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main');
    expect(git(at, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
  });
});
