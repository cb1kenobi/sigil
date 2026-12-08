/**
 * Putting an archive's entries on disk, and a directory's contents back in order.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import type { TarEntry } from './tar.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';

/**
 * Whether `target` is `dir` or somewhere under it.
 *
 * Asked of every path written, as well as of the archive's own paths -- a
 * pattern is a claim about what a path can say, and this is the claim about
 * where the write lands, which is the one that holds if the pattern is loosened
 * by somebody who did not know what it was for. `packages/cli`'s `isInside()` is
 * the same question; it is in the other package and this one cannot import it.
 *
 * @param dir - The directory.
 * @param target - The path.
 * @returns Whether the path is inside.
 */
export function isInside(dir: string, target: string): boolean {
  const rel = relative(dir, target);

  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * The leading directory an archive wraps everything in, if it does.
 *
 * npm's tarballs hold `package/...` and a GitHub one holds `<repo>-<sha>/...`,
 * and neither is part of what was published. It is taken off when **every**
 * entry sits under one directory and there is no `package.json` at the root --
 * the second half is what stops a package that really has a single top-level
 * directory from losing it.
 *
 * @param entries - What the archive holds.
 * @returns The directory's name, or `undefined` when there is nothing to strip.
 */
export function wrapper(entries: readonly TarEntry[]): string | undefined {
  const tops = new Set<string>();

  for (const entry of entries) {
    const [top, ...rest] = entry.path.split('/');

    // a file at the root is something the wrapper would have wrapped
    if (rest.length === 0 && entry.type === 'file') {
      return undefined;
    }

    tops.add(top!);
  }

  return tops.size === 1 ? [...tops][0] : undefined;
}

/**
 * Writes an archive's entries under a directory, with its wrapper removed.
 *
 * The mode is `0o755` for anything the archive made executable by anybody and
 * `0o644` for the rest, whatever the archive said: a setuid bit is not
 * something an extension is given, and write permission for a group is not
 * either. On Windows the bits mean nothing and are harmless.
 *
 * @param entries - What to write.
 * @param into - The directory, which exists and is empty.
 * @throws A `CLIError` when something cannot be written -- a file where a
 *   directory is needed, and the other way round.
 */
export function extractTo(entries: readonly TarEntry[], into: string): void {
  const strip = wrapper(entries);

  for (const entry of entries) {
    const segments = entry.path.split('/');

    if (strip !== undefined) {
      segments.shift();
    }

    if (segments.length === 0) {
      continue;
    }

    const target = join(into, ...segments);

    if (!isInside(into, target) || target === into) {
      throw new CLIError(
        `Refusing the archive: "${escapeControls(entry.path)}" would be written outside where it is extracted. Nothing was installed.`
      );
    }

    try {
      if (entry.type === 'directory') {
        mkdirSync(target, { recursive: true });
      } else {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, entry.data, { mode: entry.mode & 0o111 ? 0o755 : 0o644 });
      }
    } catch (error) {
      throw new CLIError(
        `Could not extract "${escapeControls(entry.path)}": ${escapeControls((error as Error).message)}`,
        { cause: error }
      );
    }
  }
}
