/**
 * Putting an archive's entries on disk, and a directory's contents back in order.
 */

import { isInside } from '../../paths.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { withoutScratch } from './store.js';
import type { TarEntry } from './tar.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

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

    // strictly inside: the directory itself is not a file the archive may write
    if (!isInside(into, target)) {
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
      // the directory is a scratch one, which the person never named (SIG-1073)
      const said = withoutScratch((error as Error).message, into, 'the package');

      throw new CLIError(
        `Could not extract "${escapeControls(entry.path)}": ${escapeControls(said)}`,
        {
          cause: error,
        }
      );
    }
  }
}
