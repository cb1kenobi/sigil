#!/usr/bin/env node

/**
 * Whether a pull request needs the package test matrix: nine node-and-OS jobs
 * of the whole vitest suite over `packages/*`.
 *
 * Reads the changed paths from stdin, one per line, and prints
 * `packages=true` or `packages=false`, the form `$GITHUB_OUTPUT` takes.
 *
 * The matrix can be skipped only when every changed file is under `website/`,
 * which no package imports. The package suite still reads parts of the site, in
 * one of two ways, and each read belongs to one of them (SIG-1482):
 *
 * - A test that reads named files has them in `PACKAGE_READS`, so that a change
 *   to one of them runs the matrix.
 * - A test that reads whatever is under `website/` (every source, every
 *   markdown file, every tsconfig) would put the whole site in that list, so the
 *   `check` job, which runs on every PR, runs it instead.
 *
 * `packages/cli/test/ci-scope.test.ts` lists every package test file that names
 * the site or asks git for the tracked files, and fails on a new one.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Website files the package suite reads. A trailing `/` is a directory. */
export const PACKAGE_READS = [
  // `command-surface.test.ts` checks the generated reference pages.
  'website/src/reference/',
  // `recordings.test.ts` replays the casts, and `readme.test.ts` draws the README's picture from them.
  'website/public/recordings/',
  // `readme.test.ts` checks that the README's logos are there.
  'website/public/brand/',
  // `cli.test.ts` checks that every manifest pins its dependencies.
  'website/package.json',
  // `cli.test.ts` checks the build hash through turbo's dry run.
  'website/turbo.json',
  // `agents.test.ts` checks the site's address against what `sigil new` writes.
  'website/src/lib/site.ts',
  // `recordings.test.ts` runs the home page's app and compares its recording.
  'website/src/content/home/hero-app.mjs',
  'website/public/home/hero.cast',
];

function readByPackages(file) {
  return PACKAGE_READS.some((read) => (read.endsWith('/') ? file.startsWith(read) : file === read));
}

/** Whether any of `files` is something the package suite tests. */
export function needsPackageSuite(files) {
  return files.some((file) => !file.startsWith('website/') || readByPackages(file));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = readFileSync(0, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  process.stdout.write(`packages=${needsPackageSuite(files)}\n`);
}
