import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Makes `dir` the top of a repository, which is where the walk for an app's package manager
 * stops, and returns it (SIG-1150).
 *
 * A test that expects what an app with nothing to read gets -- `npm` -- passes only while
 * nothing above its temp directory holds a lockfile, and on Windows the temp directory is
 * under the profile, which is where one is. Planting the boundary is a ceiling the test sets
 * for itself, and it is the same rule an app's author has rather than a seam beside it.
 *
 * It is a ceiling only while no workspace root -- a `pnpm-workspace.yaml`, or a `package.json`
 * with `workspaces` -- is above the temp directory short of home: the walk goes past a `.git`
 * with one above it, which is how a submodule or a clone inside a workspace finds it. So a
 * `TMPDIR` inside a workspace breaks it. `runtime-range-followups.test.ts` mocks home to the
 * temp directory, which closes that; a test that spawns the toolchain cannot mock `node:os` and
 * relies on the `.git` alone.
 *
 * @param dir - The directory, made if it is not there.
 * @param how - `directory` for a `.git` directory, `file` for what a worktree and a
 *   submodule have in its place.
 * @returns `dir`.
 */
export function bounded(dir: string, how: 'directory' | 'file' = 'directory'): string {
  mkdirSync(dir, { recursive: true });
  if (how === 'file') {
    writeFileSync(join(dir, '.git'), 'gitdir: ../elsewhere\n');
  } else {
    mkdirSync(join(dir, '.git'), { recursive: true });
  }
  return dir;
}
