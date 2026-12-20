/**
 * Whether the packages the benchmarks link to were built from the source that is checked out.
 *
 * The benchmarks import `@ttylabs/sigil` through a link, so what they time is `dist/`, and
 * `dist/` is ignored by git: after a branch switch or an edit it can be older than the source
 * it is called, and nothing says so. A number from a stale build is a number about code that is
 * not there. The check is a comparison of modification times: the newest file under `src/`
 * against the newest file under `dist/`. AGENTS.md records why that and not a hash.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The packages `package.json` links, which are the ones whose `dist/` a suite reads. */
export const LINKED_PACKAGES = ['cli', 'pty', 'sigil'];

/** The repository root, one above `benchmarks/`. */
export const REPOSITORY = fileURLToPath(new URL('../..', import.meta.url));

/**
 * @typedef {object} Newest
 * @property {number} time - Modification time in milliseconds, `0` when there is no file.
 * @property {string} file - The file with that time, relative to the directory that was walked.
 */

/**
 * The most recently modified file below a directory.
 *
 * @param {string} dir - Where to look; a directory that is not there has no file.
 * @returns {Newest} The newest file, or a time of `0`.
 */
export function newestFile(dir) {
  /** @type {Newest} */
  let newest = { time: 0, file: '' };
  /** @param {string} current */
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        const time = statSync(path).mtimeMs;
        if (time > newest.time) {
          newest = { time, file: relative(dir, path) };
        }
      }
    }
  };
  if (existsSync(dir)) {
    walk(dir);
  }
  return newest;
}

/**
 * @param {number} time
 * @returns {string} `2026-12-20 04:05:45` in UTC.
 */
function stamp(time) {
  return new Date(time).toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * What is wrong with the builds, one message each, or nothing when they are current.
 *
 * @param {object} [options]
 * @param {string} [options.root] - The repository root.
 * @param {string[]} [options.packages] - Package directories under `packages/`.
 * @returns {string[]} The problems. Empty when every `dist/` is at least as new as its `src/`.
 */
export function staleBuilds({ root = REPOSITORY, packages = LINKED_PACKAGES } = {}) {
  /** @type {string[]} */
  const problems = [];
  for (const name of packages) {
    // shown with forward slashes on every platform, as `displayPath()` does
    const dir = `packages/${name}`;
    const src = newestFile(join(root, 'packages', name, 'src'));
    const dist = newestFile(join(root, 'packages', name, 'dist'));
    if (dist.time === 0) {
      problems.push(`${dir}/dist is missing or empty`);
    } else if (dist.time < src.time) {
      problems.push(
        `${dir}/dist is older than ${dir}/src: ${src.file} changed ${stamp(src.time)} UTC, and the newest file built is ${dist.file}, ${stamp(dist.time)} UTC`
      );
    }
  }
  return problems;
}

/**
 * Refuses a stale build, telling the reader the one thing to do about it.
 *
 * @param {Parameters<typeof staleBuilds>[0]} [options]
 * @throws {Error} When a linked package's `dist/` is missing or older than its `src/`.
 */
export function assertBuildsCurrent(options) {
  const problems = staleBuilds(options);
  if (problems.length > 0) {
    throw new Error(
      `Refusing to benchmark a stale build:\n  ${problems.join('\n  ')}\nRun \`pnpm build\` at the repository root and then run the benchmarks again. If that changes nothing and this comes back, delete the dist directory named above and run \`pnpm build\` again: turbo restores the build from its cache with fresh times, and does not rewrite a file whose content it finds unchanged.`
    );
  }
}
