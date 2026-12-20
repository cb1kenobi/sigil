#!/usr/bin/env node

/**
 * The free space on the volumes a self-hosted runner's job works in, printed,
 * written to the job summary, and warned about below a floor (SIG-1313).
 *
 * `node scripts/runner-disk.mjs <path>...` asks `df` about each path, prints one
 * line per volume, appends a table to the file `$GITHUB_STEP_SUMMARY` names when
 * it is set, and prints a `::warning::` workflow command for each volume with
 * less than `MIN_FREE_GIB` free. Two paths on one volume are one line: the
 * workspace and `$RUNNER_TEMP` are on the same one on the Mac mini, and a
 * warning for each would be the same warning twice.
 *
 * It never fails. The step that runs it is a report, and a job that went red
 * because `df` printed something this did not expect would be a worse failure
 * than the full disk it was written to find: a path `df` refuses, output it
 * cannot read, and a summary file it cannot write each become a line saying so,
 * and the exit code is 0 regardless. A volume it could not read is not a volume
 * with enough room, so it is never silent about one either.
 *
 * `df -Pk` is the POSIX form, which prints one line per file system however long
 * its name, in 1 KiB blocks, and so reads the same on macOS and on Linux.
 * Windows has no self-hosted runner here, and its `df` is not the same program;
 * the workflow step does not run there.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Below this many GiB free, a volume is warned about. */
export const MIN_FREE_GIB = 20;

const KIB_PER_GIB = 1024 * 1024;

/**
 * One volume out of `df -Pk <path>`'s output, or `undefined` when it is not in
 * the shape that prints. The header is skipped by position and the numbers are
 * read from the right of the line, because a file system name may hold a space
 * (`map auto_home`) and so may a mount point, and neither can be split on one.
 *
 * @param {string} text
 * @returns {{ filesystem: string, totalKiB: number, availableKiB: number, mount: string } | undefined}
 */
export function parseDf(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length !== 2) {
    return undefined;
  }
  const match = /^(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+(\S.*)$/.exec(lines[1]);
  if (!match) {
    return undefined;
  }
  return {
    filesystem: match[1],
    totalKiB: Number(match[2]),
    availableKiB: Number(match[4]),
    mount: match[6],
  };
}

/**
 * What to say about each path, as data: one entry per volume, with the paths
 * that are on it, and one per path `df` could not answer for.
 *
 * @param {string[]} paths
 * @param {(path: string) => string} df the text `df -Pk <path>` prints, or a throw
 */
export function inspect(paths, df) {
  /** @type {{ paths: string[], filesystem: string, mount: string, totalKiB: number, availableKiB: number }[]} */
  const volumes = [];
  /** @type {{ path: string, reason: string }[]} */
  const unreadable = [];
  for (const path of paths) {
    let parsed;
    try {
      parsed = parseDf(df(path));
    } catch (error) {
      unreadable.push({ path, reason: error instanceof Error ? error.message : String(error) });
      continue;
    }
    if (!parsed) {
      unreadable.push({ path, reason: 'df printed something this could not read' });
      continue;
    }
    const known = volumes.find(
      (volume) => volume.filesystem === parsed.filesystem && volume.mount === parsed.mount
    );
    if (known) {
      known.paths.push(path);
    } else {
      volumes.push({ ...parsed, paths: [path] });
    }
  }
  return { volumes, unreadable };
}

const gib = (kib) => (kib / KIB_PER_GIB).toFixed(1);

/**
 * The lines to print, the table for the job summary, and the warnings, for what
 * `inspect()` found.
 *
 * @param {ReturnType<typeof inspect>} found
 * @param {string} [runner] `$RUNNER_NAME`, which says which of a machine's runners it was
 */
export function report({ volumes, unreadable }, runner) {
  const lines = [];
  const warnings = [];
  const rows = [];
  for (const volume of volumes) {
    const free = gib(volume.availableKiB);
    const where = volume.paths.join(', ');
    const low = volume.availableKiB < MIN_FREE_GIB * KIB_PER_GIB;
    lines.push(
      `${free} GiB free of ${gib(volume.totalKiB)} GiB on ${volume.mount} (${volume.filesystem}) for ${where}`
    );
    rows.push(
      `| ${where} | ${volume.mount} | ${free} | ${gib(volume.totalKiB)} | ${low ? 'low' : 'ok'} |`
    );
    if (low) {
      warnings.push(
        `::warning title=Low disk space on the runner::${free} GiB free on ${volume.mount}, ` +
          `below ${MIN_FREE_GIB} GiB. See "A self-hosted runner's disk" in packages/sigil/src/testing/AGENTS.md.`
      );
    }
  }
  for (const { path, reason } of unreadable) {
    lines.push(`could not read the free space for ${path}: ${reason}`);
    rows.push(`| ${path} | ? | ? | ? | unreadable: ${reason.replace(/\|/g, '/').split('\n')[0]} |`);
  }
  const summary = [
    `### Free disk space${runner ? ` on ${runner}` : ''}`,
    '',
    '| Path | Volume | Free (GiB) | Total (GiB) | |',
    '| --- | --- | ---: | ---: | --- |',
    ...rows,
    '',
  ].join('\n');
  return { lines, warnings, summary };
}

/** `df -Pk <path>`, with a limit, so that a hung network volume cannot hold the job. */
function runDf(path) {
  try {
    return execFileSync('df', ['-Pk', path], {
      encoding: 'utf8',
      timeout: 30_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    // the message of a failed child is its command line, and what df said is what is useful
    const said = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
    throw new Error(said || (error instanceof Error ? error.message : String(error)));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const paths = process.argv.slice(2).filter((path) => path !== '');
    const { lines, warnings, summary } = report(inspect(paths, runDf), process.env.RUNNER_NAME);
    if (paths.length === 0) {
      lines.push('no path was given, so there is nothing to measure');
    }
    for (const line of lines) {
      process.stdout.write(`${line}\n`);
    }
    for (const warning of warnings) {
      process.stdout.write(`${warning}\n`);
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      try {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
      } catch (error) {
        process.stdout.write(
          `could not write the job summary: ${error instanceof Error ? error.message : error}\n`
        );
      }
    }
  } catch (error) {
    // a report must not fail the job it reports on
    process.stdout.write(`runner-disk failed: ${error instanceof Error ? error.message : error}\n`);
  }
}
