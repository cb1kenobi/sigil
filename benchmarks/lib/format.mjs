/**
 * JSON as the repository's formatter leaves it.
 *
 * `JSON.stringify(value, null, 2)` and oxfmt disagree about short arrays, which oxfmt puts on one
 * line (an object stays as it was laid out, `objectWrap: preserve`), so a file written the first way fails `pnpm check`'s format step the moment
 * it is committed (SIG-1342). `benchmarks/baseline/` is committed on purpose, so the file
 * `bench:baseline` writes is run through the formatter that checks it, and recording a baseline
 * and committing it is one step. AGENTS.md records why this and not an ignore entry.
 */
import { REPOSITORY } from './build-check.mjs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/**
 * The name the formatter is told the text is from. It only has to be a `.json` file below the
 * configuration, so that the JSON override in `.oxfmtrc.json` applies as it does to a committed
 * baseline; the text arrives on stdin and no such file is read or written.
 */
const AS_FILE = join(REPOSITORY, 'benchmarks', 'baseline', 'run.json');

/**
 * The repository's oxfmt, which is a devDependency of the root and not of this directory: the
 * benchmarks are a pnpm root of their own, but they cannot run without the repository around
 * them, since they time its `dist/` directories.
 *
 * @returns {string} The path of its executable script.
 * @throws {Error} Saying to install the repository's dependencies, when it is not there.
 */
function oxfmtPath() {
  try {
    const manifest = createRequire(join(REPOSITORY, 'package.json')).resolve('oxfmt/package.json');
    return join(dirname(manifest), 'bin', 'oxfmt');
  } catch (error) {
    throw new Error(
      'oxfmt is not installed: run pnpm install at the repository root, which is what formats the baseline',
      { cause: error }
    );
  }
}

/**
 * Formats JSON text with the repository's formatter and its `.oxfmtrc.json`.
 *
 * @param {string} text - JSON.
 * @returns {string} The same JSON, as oxfmt leaves it.
 * @throws {Error} When oxfmt is missing, or exits non-zero, with what it said.
 */
export function formatJson(text) {
  const result = spawnSync(
    process.execPath,
    [oxfmtPath(), '--config', join(REPOSITORY, '.oxfmtrc.json'), `--stdin-filepath=${AS_FILE}`],
    { input: text, encoding: 'utf8', maxBuffer: 1 << 30 }
  );
  if (result.error) {
    throw new Error(`oxfmt did not run: ${result.error.message}`, { cause: result.error });
  }
  if (result.status !== 0) {
    const how =
      result.status === null ? `was stopped by ${result.signal}` : `exited ${result.status}`;
    throw new Error(`oxfmt ${how}: ${result.stderr.trim() || result.stdout.trim()}`);
  }
  return result.stdout;
}

/**
 * A value as the JSON file the formatter would leave: indented, one trailing newline.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function formatValue(value) {
  return formatJson(`${JSON.stringify(value, null, 2)}\n`);
}
