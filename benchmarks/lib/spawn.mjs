/**
 * The spawn harness: how long a command takes from `spawn()` to exit, and how
 * much memory it peaks at, for several commands taken in turns.
 *
 * What it measures and what it deliberately does not:
 *
 * - **Time** is the wall clock from just before `spawn()` to the child's
 *   `close`, so it includes process creation, node's own startup and the
 *   child's exit, and it is the same for every command. Standard input and
 *   output are `ignore`d, so no command pays to fill a pipe the others do not.
 * - **Interleaved.** Every round runs every command, in an order that rotates,
 *   so a machine that slows down half way through slows every command and not
 *   whichever was listed last. Warmup rounds run first and are discarded.
 * - **Memory is read from separate runs.** Reading it from a timed run would
 *   mean changing the child, and the child's startup is the thing being timed.
 *   So after the timed rounds each command runs `rssRuns` more times with
 *   `rss-preload.mjs` loaded, which writes the kernel's peak RSS for the child
 *   at exit. Those runs are never timed. It is the peak of **that process**:
 *   a command that spawns grandchildren does not have theirs counted, and a
 *   command that is not node cannot be asked, so it has no `rss`.
 * - **No shell.** `command` and `args` are handed to the operating system as
 *   they are. A suite that wants node runs `process.execPath` with a script,
 *   which is also the only form that works the same on Windows, where a `.cmd`
 *   shim needs a shell and a shell is a different program to time.
 *
 * Zero dependencies, because a suite's competitor must not be able to change
 * how it is measured.
 */
import { summarize } from './stats.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const preload = pathToFileURL(fileURLToPath(new URL('./rss-preload.mjs', import.meta.url))).href;

/**
 * @typedef {import('./stats.mjs').Summary} Summary
 *
 * @typedef {object} SpawnCommand
 * @property {string} name - What the result calls it. Unique in one call.
 * @property {string} command - The program, as `child_process.spawn` takes it.
 * @property {string[]} [args] - Its arguments.
 * @property {Record<string, string | undefined>} [env] - Merged over `process.env`.
 *   `undefined` removes a variable, which is how a suite clears `NODE_ENV`.
 * @property {string} [cwd] - Where it runs.
 * @property {number} [expectExit] - The exit code that means it worked. Default 0.
 *
 * @typedef {object} SpawnOptions
 * @property {SpawnCommand[]} commands - What to measure, in the order they are listed.
 * @property {number} [rounds] - Timed rounds. Default 10.
 * @property {number} [runs] - Timed runs of each command per round. Default 3.
 * @property {number} [warmup] - Rounds first, not recorded. Default 2.
 * @property {number} [rssRuns] - Runs of each command that read peak memory. Default 3;
 *   0 turns memory off.
 * @property {number} [timeoutMs] - Kills and fails a run that takes this long. Default 60000.
 *
 * @typedef {object} SpawnMeasurement
 * @property {string} name - The command's name.
 * @property {Summary} timing - Every timed run, in milliseconds.
 * @property {number[]} rounds - The median of each round, in milliseconds.
 * @property {Summary} [rss] - Peak resident set size in bytes, when it could be read.
 */

/**
 * Environment for a child: this process's, with `overrides` laid over it.
 *
 * @param {Record<string, string | undefined> | undefined} overrides
 * @returns {Record<string, string>}
 */
function childEnv(overrides) {
  /** @type {Record<string, string | undefined>} */
  const env = { ...process.env, ...overrides };
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) {
      delete env[key];
    }
  }
  return /** @type {Record<string, string>} */ (env);
}

/**
 * Runs a command once and waits for it.
 *
 * @param {SpawnCommand} spec - What to run.
 * @param {object} [options]
 * @param {Record<string, string>} [options.env] - Laid over the command's own `env`.
 * @param {number} [options.timeoutMs] - Default 60000.
 * @param {'ignore' | 'pipe'} [options.stdio] - `pipe` captures what the child wrote,
 *   which is for the failure message and for tests; a timed run is always `ignore`.
 * @returns {Promise<{ ms: number, code: number | null, signal: NodeJS.Signals | null, stdout: string, stderr: string }>}
 */
export function runOnce(spec, { env, timeoutMs = 60_000, stdio = 'ignore' } = {}) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const child = spawn(spec.command, spec.args ?? [], {
      cwd: spec.cwd,
      env: childEnv({ ...spec.env, ...env }),
      stdio: ['ignore', stdio, stdio],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => (stdout += chunk));
    child.stderr?.on('data', (chunk) => (stderr += chunk));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${spec.name} did not exit within ${timeoutMs} ms`));
    }, timeoutMs);
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ ms: performance.now() - start, code, signal, stdout, stderr });
    });
  });
}

/**
 * One timed run, which throws when the command did not exit the way it was
 * expected to: a command that fails fast would otherwise be the fastest.
 *
 * @param {SpawnCommand} spec
 * @param {number} timeoutMs
 * @returns {Promise<number>} Milliseconds.
 */
async function timedRun(spec, timeoutMs) {
  const { ms, code, signal } = await runOnce(spec, { timeoutMs });
  if (code !== (spec.expectExit ?? 0)) {
    // run it once more with the output kept, because a failure that says
    // only "exit 1" is one the author has to reproduce by hand
    const again = await runOnce(spec, { timeoutMs, stdio: 'pipe' });
    throw new Error(
      `${spec.name} exited ${code ?? signal} where ${spec.expectExit ?? 0} was expected: ` +
        `${spec.command} ${(spec.args ?? []).join(' ')}\n${again.stderr.trim().slice(-2000)}`
    );
  }
  return ms;
}

/**
 * The peak RSS of one run of a command, in bytes.
 *
 * @param {SpawnCommand} spec
 * @param {number} timeoutMs
 * @returns {Promise<number | undefined>} `undefined` when the child did not write one,
 *   which is a program that is not node.
 */
async function rssRun(spec, timeoutMs) {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-rss-'));
  const file = join(dir, 'rss');
  try {
    const inherited = childEnv(spec.env).NODE_OPTIONS;
    const nodeOptions = `${inherited ? `${inherited} ` : ''}--import=${preload}`;
    const { code } = await runOnce(spec, {
      timeoutMs,
      env: { NODE_OPTIONS: nodeOptions, SIGIL_BENCH_RSS_FILE: file },
    });
    if (code !== (spec.expectExit ?? 0)) {
      throw new Error(
        `${spec.name} exited ${code} on a memory run where it was expected to exit 0`
      );
    }
    try {
      return Number(readFileSync(file, 'utf8'));
    } catch {
      return undefined;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Rotates a list so that round `r` starts at a different command each time.
 *
 * @template T
 * @param {T[]} list
 * @param {number} offset
 * @returns {T[]}
 */
function rotate(list, offset) {
  const start = offset % list.length;
  return [...list.slice(start), ...list.slice(0, start)];
}

/**
 * Times several commands, interleaved, and reads their peak memory.
 *
 * @param {SpawnOptions} options
 * @returns {Promise<SpawnMeasurement[]>} One measurement per command, in the order given.
 */
export async function measureSpawn({
  commands,
  rounds = 10,
  runs = 3,
  warmup = 2,
  rssRuns = 3,
  timeoutMs = 60_000,
}) {
  if (commands.length === 0) {
    throw new RangeError('measureSpawn needs at least one command');
  }
  if (new Set(commands.map((spec) => spec.name)).size !== commands.length) {
    throw new RangeError('Every command needs its own name');
  }
  for (const [label, value, min] of [
    ['rounds', rounds, 1],
    ['runs', runs, 1],
    ['warmup', warmup, 0],
    ['rssRuns', rssRuns, 0],
  ]) {
    if (!Number.isInteger(value) || value < min) {
      throw new RangeError(`${label} must be an integer of at least ${min}`);
    }
  }

  for (let round = 0; round < warmup; round++) {
    for (const spec of rotate(commands, round)) {
      await timedRun(spec, timeoutMs);
    }
  }

  /** @type {Map<string, number[][]>} */
  const samples = new Map(commands.map((spec) => [spec.name, []]));
  for (let round = 0; round < rounds; round++) {
    for (const spec of commands) {
      samples.get(spec.name)?.push([]);
    }
    for (let run = 0; run < runs; run++) {
      for (const spec of rotate(commands, round + run)) {
        const ms = await timedRun(spec, timeoutMs);
        samples.get(spec.name)?.[round].push(ms);
      }
    }
  }

  /** @type {Map<string, number[]>} */
  const memory = new Map(commands.map((spec) => [spec.name, []]));
  for (let run = 0; run < rssRuns; run++) {
    for (const spec of rotate(commands, run)) {
      const bytes = await rssRun(spec, timeoutMs);
      if (bytes !== undefined) {
        memory.get(spec.name)?.push(bytes);
      }
    }
  }

  return commands.map(({ name }) => {
    const perRound = samples.get(name) ?? [];
    const bytes = memory.get(name) ?? [];
    return {
      name,
      timing: summarize(perRound.flat()),
      rounds: perRound.map((round) => summarize(round).median),
      ...(bytes.length > 0 ? { rss: summarize(bytes) } : {}),
    };
  });
}
