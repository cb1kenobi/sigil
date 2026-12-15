import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
 * `TMPDIR` inside a workspace breaks a test that planted only this. `capped()` is the ceiling
 * that case cannot pass, and it names no manager. `runtime-range-followups.test.ts` mocks home
 * to the temp directory instead, which closes it without a workspace root of the app's own.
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

/**
 * Makes `dir` a workspace root that names no package manager, and returns it (SIG-1179).
 *
 * A `.git` stops the walk unless a workspace root sits above it, short of home. A
 * `package.json` with `workspaces` stops the walk whatever is above, and an empty list is
 * not a manager: there is no lockfile and no `pnpm-workspace.yaml`, so the answer stays
 * `npm`. A `pnpm-workspace.yaml` would name pnpm, which is why the ceiling is this field.
 * A manifest already there keeps every other field. A `workspaces` it already has is left
 * alone, because that one may be the answer a test planted.
 *
 * @param dir - The directory, made if it is not there.
 * @returns `dir`.
 */
export function capped(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'package.json');
  const parsed: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected ${file} to be a JSON object`);
  }
  const manifest = parsed as Record<string, unknown>;
  if (!Object.hasOwn(manifest, 'workspaces')) {
    manifest.workspaces = [];
  }
  writeFileSync(file, `${JSON.stringify(manifest)}\n`);
  return dir;
}
