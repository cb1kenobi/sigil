import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/**
 * The name of the directory a target is written into before it replaces it: a sibling, so that
 * the swap is a `rename` inside one directory rather than a copy across devices, and a name
 * fixed by the target, so that what an interrupted run left behind is the next run's to remove
 * rather than a directory nobody can name.
 */
export function stagingOf(target: string): string {
  return join(dirname(target), `.${basename(target)}.staging`);
}

/**
 * Replaces each directory in `targets` with what `fill` wrote, and with nothing else, once
 * `fill` has finished.
 *
 * `fill` is handed an empty directory for each target, in order, and writes the whole of what
 * the target should hold into it. If it throws, every staging directory is removed and the
 * targets are exactly as they were: a run that fails partway, or is killed partway, leaves
 * the committed files alone. Emptying a target first and then writing into it is what this
 * replaces, and a machine that crashed in between left 84 tracked deletions behind (SIG-1363).
 *
 * The swap itself is a rename of the target aside, a rename of the staging directory into its
 * place and a removal of what was moved aside -- two renames per target, with nothing
 * written between them. A rename that throws puts back every target already moved. A kill inside
 * that window leaves a target missing but its replacement complete beside it, and the next run
 * writes both again.
 */
export async function replacing<T>(
  targets: readonly string[],
  fill: (staged: string[]) => Promise<T> | T
): Promise<T> {
  const staged = targets.map((target) => stagingOf(target));
  for (const dir of staged) {
    // left by a run that was killed, so that it cannot be mistaken for what this run wrote
    rmSync(dir, { force: true, recursive: true });
    mkdirSync(dir, { recursive: true });
  }

  let result: T;
  try {
    result = await fill(staged);
  } catch (error) {
    for (const dir of staged) {
      rmSync(dir, { force: true, recursive: true });
    }
    throw error;
  }

  const done: { target: string; old: string | undefined }[] = [];
  try {
    for (const [i, target] of targets.entries()) {
      const old = `${staged[i]}.old`;
      // left by a swap that was killed, and in the way of the rename below
      rmSync(old, { force: true, recursive: true });
      const moved = existsSync(target);
      if (moved) {
        renameSync(target, old);
      }
      done.push({ target, old: moved ? old : undefined });
      renameSync(staged[i], target);
    }
  } catch (error) {
    // a rename that fails (Windows refuses one while something holds a file open under the
    // directory) puts back every target already moved, so that the failure is not a deletion
    for (const { target, old } of done.toReversed()) {
      rmSync(target, { force: true, recursive: true });
      if (old) {
        renameSync(old, target);
      }
    }
    for (const dir of staged) {
      rmSync(dir, { force: true, recursive: true });
    }
    throw error;
  }
  for (const { old } of done) {
    if (old) {
      rmSync(old, { force: true, recursive: true });
    }
  }
  return result;
}
