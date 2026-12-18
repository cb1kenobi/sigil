/**
 * Time to first frame: how long from just before a process is started on a
 * pseudo-terminal until the terminal has been written the first frame of a full-screen
 * app, and how much memory the process peaks at.
 *
 * sigil's `runApp()` and Ink's `alternateScreen` both want a terminal, and a pipe is
 * not one, so this is the one scenario that needs a pty: `@ttylabs/pty`, which is
 * node-pty under node and is what sigil's own terminal element runs a shell with. A
 * pty adds its own cost to every contender alike (starting the process behind it, and
 * the terminal's line discipline), which is in the figure and is the same for each.
 *
 * Time is read in this process, from before `spawn()` to the first chunk whose
 * visible text holds the frame's heading. Memory comes from separate runs that load
 * `lib/rss-preload.mjs`, never from a timed one, as the spawn harness reads it. Bytes
 * are everything the process wrote to the terminal before it ended: the frame, what
 * puts the terminal into the alternate screen and what takes it out again.
 */
import { summarize } from '../../lib/stats.mjs';
import { COLOR_ENV } from './rounds.mjs';
import { FIRST_FRAME, stripControl } from './scenario.mjs';
import { spawn } from '@ttylabs/pty';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const preload = pathToFileURL(
  fileURLToPath(new URL('../../lib/rss-preload.mjs', import.meta.url))
).href;

/**
 * What the shell that runs the suite must not decide: Ink draws only to the end when
 * it thinks it is in CI (it reads `CI` and `CONTINUOUS_INTEGRATION`), which is a
 * different mode from the one the contender is labelled with, and colour is pinned as
 * the frame scenarios pin it.
 */
const PINNED_ENV = { ...COLOR_ENV, CI: undefined, CONTINUOUS_INTEGRATION: undefined };

/** The sequence that enters the alternate screen, written so that no control character is in source. */
const ENTER_ALTERNATE = `${String.fromCharCode(0x1b)}[?1049h`;

/**
 * @typedef {object} FirstFrameContender
 * @property {string} name - What the result calls it.
 * @property {string} script - The fixture, an absolute path.
 * @property {Record<string, string>} [env] - Laid over this process's environment.
 */

/**
 * Runs a fixture on a pty once.
 *
 * @param {FirstFrameContender} contender
 * @param {{ rss?: boolean, timeoutMs?: number }} [options] - `rss` reads the child's peak
 *   memory, which needs the preload and so is not a run to take a time from.
 * @returns {Promise<{ ms: number | undefined, bytes: number, rss: number | undefined, alternate: boolean }>}
 */
export async function runOnce(contender, { rss = false, timeoutMs = 20_000 } = {}) {
  const dir = rss ? mkdtempSync(join(tmpdir(), 'sigil-bench-tui-rss-')) : undefined;
  const file = dir === undefined ? undefined : join(dir, 'rss');
  const env = { ...PINNED_ENV, ...contender.env };
  if (file !== undefined) {
    const inherited = process.env.NODE_OPTIONS;
    env.NODE_OPTIONS = `${inherited ? `${inherited} ` : ''}--import=${preload}`;
    env.SIGIL_BENCH_RSS_FILE = file;
    env.SIGIL_BENCH_RSS_PARENT = String(process.pid);
  }
  try {
    const decoder = new TextDecoder();
    let seen = '';
    let bytes = 0;
    let alternate = false;
    /** @type {number | undefined} */
    let ms;
    const t0 = performance.now();
    const pty = spawn(process.execPath, [contender.script], {
      cols: FIRST_FRAME.columns,
      env,
      rows: FIRST_FRAME.rows,
    });
    // @ttylabs/pty hands over bytes, whichever backend reads the terminal (node-pty's
    // strings are encoded before they arrive), so `length` is what the process wrote in
    // bytes, as the frame scenarios count it with `Buffer.byteLength`
    pty.onData((data) => {
      bytes += data.length;
      const text = decoder.decode(data, { stream: true });
      alternate ||= text.includes(ENTER_ALTERNATE);
      if (ms === undefined) {
        seen += text;
        if (stripControl(seen).includes(FIRST_FRAME.marker)) {
          ms = performance.now() - t0;
        }
      }
    });
    const timer = setTimeout(() => pty.kill(), timeoutMs);
    const { code, signal } = await pty.exited;
    clearTimeout(timer);
    if (code !== 0) {
      throw new Error(
        `${contender.name} exited ${code ?? signal} on a pty; it wrote ${JSON.stringify(stripControl(seen).slice(-500))}`
      );
    }
    if (!rss && ms === undefined) {
      throw new Error(`${contender.name} never wrote "${FIRST_FRAME.marker}" to the terminal`);
    }
    let peak;
    if (file !== undefined) {
      try {
        peak = Number(readFileSync(file, 'utf8'));
      } catch {
        peak = undefined;
      }
    }
    return { ms, bytes, rss: peak, alternate };
  } finally {
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

/**
 * Rotates a list so that round `r` starts at a different contender each time.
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
 * Times the first frame of several contenders, interleaved, and reads their peak memory.
 *
 * @param {object} options
 * @param {FirstFrameContender[]} options.contenders
 * @param {number} [options.rounds] - Timed rounds. Default 10.
 * @param {number} [options.runs] - Runs of each contender in a round. Default 3.
 * @param {number} [options.warmup] - Rounds first, not recorded. Default 1.
 * @param {number} [options.rssRuns] - Runs of each that read memory. Default 3.
 */
export async function measureFirstFrame({
  contenders,
  rounds = 10,
  runs = 3,
  warmup = 1,
  rssRuns = 3,
}) {
  for (let round = 0; round < warmup; round++) {
    for (const contender of rotate(contenders, round)) {
      await runOnce(contender);
    }
  }
  /** @type {Map<string, number[][]>} */
  const times = new Map(contenders.map((c) => [c.name, []]));
  /** @type {Map<string, number[]>} */
  const written = new Map(contenders.map((c) => [c.name, []]));
  for (let round = 0; round < rounds; round++) {
    for (const c of contenders) {
      times.get(c.name)?.push([]);
    }
    for (let run = 0; run < runs; run++) {
      for (const contender of rotate(contenders, round + run)) {
        const { ms, bytes } = await runOnce(contender);
        times.get(contender.name)?.[round].push(/** @type {number} */ (ms));
        written.get(contender.name)?.push(bytes);
      }
    }
  }
  /** @type {Map<string, number[]>} */
  const memory = new Map(contenders.map((c) => [c.name, []]));
  for (let run = 0; run < rssRuns; run++) {
    for (const contender of rotate(contenders, run)) {
      const { rss } = await runOnce(contender, { rss: true });
      if (rss !== undefined) {
        memory.get(contender.name)?.push(rss);
      }
    }
  }
  return contenders.map(({ name }) => {
    const perRound = times.get(name) ?? [];
    const peaks = memory.get(name) ?? [];
    return {
      name,
      timing: summarize(perRound.flat()),
      rounds: perRound.map((round) => summarize(round).median),
      bytes: summarize(written.get(name) ?? []),
      ...(peaks.length > 0 ? { rss: summarize(peaks) } : {}),
    };
  });
}
