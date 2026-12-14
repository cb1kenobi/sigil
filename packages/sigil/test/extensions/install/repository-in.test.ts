import { whichSync } from '../../../src/which.js';
import { tempDir } from '../../temp.js';
import { built, GIT_TEST_TIMEOUT, git, repositoryIn } from './helpers.js';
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
 *
 * Both cases are given `GIT_TEST_TIMEOUT` (`helpers.ts`) rather than vitest's 10 s (SIG-1215). The
 * first is four `git` spawns and the second eight -- the same four, then `init`, two `symbolic-ref`
 * and a `rev-parse` -- where the `git.test.ts` cases that failed on a stalled Windows runner made
 * nine or ten (SIG-1167). This file has not failed: 63 Windows jobs between 2026-12-14 04:10 and
 * 10:19 UTC (20 runs) ran it, and the slowest case was the second at 4.1 s (node 26, run
 * 49216133268, with the whole file at 5.1 s), against a median of 0.56 s. Three times 4.1 s is past
 * 10 s, which is the rule SIG-1167 took a budget from, and the two cases have one shape, so the
 * budget is the block's and not one case's.
 */
describe.skipIf(whichSync('git') === undefined)(
  'repositoryIn()',
  { timeout: GIT_TEST_TIMEOUT },
  () => {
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
  }
);
