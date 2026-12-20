/**
 * Runs a workload full screen over a terminal that only counts, and says what
 * each frame cost.
 *
 * Two ways, because they answer different questions. `measureFrames()` steps
 * the data and paints a frame, one after the other, as fast as it can: that is
 * the frame's own cost -- time, bytes, allocation -- with nothing else in it,
 * and it is the same frames in the same order every run. `measurePaced()` hands
 * the clock back to the renderer and feeds it at a rate, which is the question
 * "does it keep up at 60", and is the one an event loop's other work can move.
 *
 * The terminal writes nowhere. A test terminal would parse every byte into a
 * screen model inside the frame that wrote it, and that parse would be timed as
 * the frame's; this one adds the length and returns.
 */

import { runApp } from '@ttylabs/sigil/app';
import { createTerminal } from '@ttylabs/sigil/terminal';
import { PassThrough } from 'node:stream';
import { getHeapStatistics } from 'node:v8';

/**
 * @typedef {object} Workload
 * @property {() => import('@ttylabs/sigil/element').Element} App - The root, taking no props.
 * @property {() => void | Promise<void>} step - Moves the data on by one reading.
 * @property {() => unknown} [produce] - The first half of `step()`: takes the next reading,
 *   and writes nothing to the screen.
 * @property {(reading: any) => void} [apply] - The second half: writes a reading to what is
 *   on screen. `step()` is `apply(produce())`. A workload that has both can be measured
 *   with `timeWrites`.
 * @property {readonly (string)[]} [sheets] - Its stylesheets.
 * @property {(handle: { app: import('@ttylabs/sigil/app').App, stdin: import('node:stream').PassThrough }) => void | Promise<void>} [ready] -
 *   Called once the app has mounted, before the first frame is measured, with what a
 *   workload needs to be driven from outside: the app, and the stdin a key is typed into.
 *   A workload that has to be brought to a state first -- a conversation that is long
 *   before the measuring starts -- does it here.
 */

/**
 * @typedef {object} Frame
 * @property {number} ms - How long `frame()` took, by `performance.now()`.
 * @property {number} bytes - What it wrote, in UTF-8 bytes.
 * @property {number | undefined} allocated - What it allocated, where V8 says
 *   (`total_allocated_bytes`, which Node 26 reports and earlier ones do not).
 * @property {import('@ttylabs/sigil/renderer').FrameStats | undefined} stats - The
 *   renderer's own account of the frame.
 */

/**
 * A terminal of a given size whose output is counted and dropped.
 *
 * @param {{ columns: number, rows: number, colorLevel?: 0 | 1 | 2 | 3 }} size
 * @returns {{ terminal: import('@ttylabs/sigil/terminal').Terminal, readonly bytes: number,
 *   stdin: import('node:stream').PassThrough }}
 */
export function countingTerminal({ columns, rows, colorLevel = 3 }) {
  let bytes = 0;
  const stdout = {
    columns,
    isTTY: true,
    on() {},
    removeListener() {},
    rows,
    write(/** @type {string} */ chunk) {
      bytes += Buffer.byteLength(chunk);
      return true;
    },
  };
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode() {
      return stdin;
    },
  });
  // a stub rather than `process`, so the terminal puts no exit or signal
  // handler on the real one -- the same stub `createTestTerminal()` uses
  const proc = { listenerCount: () => 0, on() {}, removeListener() {} };
  const terminal = createTerminal({
    colorLevel,
    env: {},
    isTTY: true,
    proc,
    stderr: stdout,
    stdin,
    stdout,
  });
  return {
    get bytes() {
      return bytes;
    },
    stdin,
    terminal,
  };
}

/**
 * Mounts a workload with `runApp()`, as an app is run.
 *
 * @param {Workload} workload
 * @param {{ columns: number, rows: number, frameMs?: number }} opts
 */
function start(workload, opts) {
  const sink = countingTerminal(opts);
  const app = runApp(workload.App, {
    console: false,
    detect: false,
    frameMs: opts.frameMs,
    gatherStats: true,
    now: () => performance.now(),
    sheets: workload.sheets,
    terminal: sink.terminal,
  });
  if (!app.running) {
    throw new Error('The workload did not start');
  }
  return { app, sink };
}

/** Lets a reading that resolves on a microtask -- the monitor's sampler -- land. */
async function settle() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
  }
}

/** What V8 has allocated so far, or `undefined` where it does not say. */
const allocated = () => getHeapStatistics().total_allocated_bytes;

/**
 * Steps the data and paints, frame after frame, and records each frame.
 *
 * The first frame is the mount and is left out, as are `warmup` more: they are
 * the JIT's and the first layout's, and a steady state is the question.
 *
 * @param {Workload} workload
 * `timeWrites` moves the start of the timer, and is off by default, which is the
 * budget's (SIG-290): the reading is taken and written before the clock starts, and
 * the effects that write schedules run before it as well, so `ms` is the frame alone.
 * With it, the reading is still taken outside, and the clock starts at the write of it:
 * the write, the effects it runs and the frame are inside, which is what an update costs
 * a framework whose state changes run their effects on their own schedule. It needs a
 * workload with `produce` and `apply`.
 *
 * @param {{ columns?: number, rows?: number, frames?: number, warmup?: number, timeWrites?: boolean }} [opts]
 * @returns {Promise<{ frames: Frame[], first: Frame, mounted: { bytes: number,
 *   stats: import('@ttylabs/sigil/renderer').FrameStats | undefined } }>} `mounted`
 *   is what `runApp()` wrote before it returned: the alternate screen, the modes,
 *   and the first frame, which paints every cell.
 */
export async function measureFrames(workload, opts = {}) {
  const columns = opts.columns ?? 200;
  const rows = opts.rows ?? 60;
  const count = opts.frames ?? 300;
  const warmup = opts.warmup ?? 30;
  // a frame period nobody reaches, so the renderer's own timer never paints a
  // frame in between: every frame here is one this loop asked for
  const { app, sink } = start(workload, { columns, frameMs: 60_000, rows });
  const view = app.view;
  const mounted = { bytes: sink.bytes, stats: view.stats };

  /** @type {Frame[]} */
  const frames = [];
  const timeWrites = opts.timeWrites ?? false;
  if (timeWrites && (workload.produce === undefined || workload.apply === undefined)) {
    throw new Error('timeWrites needs a workload with produce() and apply()');
  }
  const once = async () => {
    const reading = timeWrites ? await workload.produce?.() : undefined;
    if (!timeWrites) {
      await workload.step();
      await settle();
    }
    const bytes = sink.bytes;
    const before = allocated();
    const t0 = performance.now();
    if (timeWrites) {
      workload.apply?.(reading);
      await settle();
    }
    view.frame();
    const ms = performance.now() - t0;
    const after = allocated();
    return {
      allocated: before === undefined || after === undefined ? undefined : after - before,
      bytes: sink.bytes - bytes,
      ms,
      stats: view.stats,
    };
  };

  try {
    await workload.ready?.({ app, stdin: sink.stdin });
    const first = await once();
    for (let i = 0; i < warmup; i++) {
      await once();
    }
    for (let i = 0; i < count; i++) {
      frames.push(await once());
    }
    return { first, frames, mounted };
  } finally {
    app.exit(0);
    await app.exited;
  }
}

/**
 * Runs a workload on the renderer's own clock for a while, fed at a rate.
 *
 * @param {Workload} workload
 * @param {{ columns?: number, rows?: number, fps: number, seconds?: number, warmup?: number }} opts -
 *   `warmup` is seconds fed at the same rate before anything is counted (SIG-1256). A chart
 *   keeps a screen's width of readings and draws them from the right edge, so once its
 *   history is full every reading shifts the whole row -- but one that drew them from the
 *   left wrote a column a reading until then, and a run that starts empty measured that
 *   fill and called it the workload. The monitor keeps 120 readings and the stress charts 200,
 *   which is nearly seven seconds at 30 a second.
 * @returns {Promise<{ painted: number, fed: number, seconds: number, durations: number[],
 *   bytes: number, utilization: number }>}
 */
export async function measurePaced(workload, opts) {
  const columns = opts.columns ?? 200;
  const rows = opts.rows ?? 60;
  const seconds = opts.seconds ?? 5;
  const warmup = opts.warmup ?? 0;
  const period = 1000 / opts.fps;
  const { app, sink } = start(workload, { columns, frameMs: period, rows });

  /** @type {number[]} */
  const durations = [];
  let painted = 0;
  let fed = 0;
  // `onFrame` hands each frame the stats of the one before it
  app.view.onFrame((stats) => {
    if (stats?.painted) {
      painted++;
      durations.push(stats.duration);
    }
  });

  const feed = setInterval(() => {
    fed++;
    void workload.step();
  }, period);
  if (warmup > 0) {
    await new Promise((resolve) => setTimeout(resolve, warmup * 1000));
    // what the warm-up painted is not what is being measured
    painted = 0;
    fed = 0;
    durations.length = 0;
  }
  const bytes = sink.bytes;
  const elu = performance.eventLoopUtilization();
  const t0 = performance.now();
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  clearInterval(feed);
  const elapsed = (performance.now() - t0) / 1000;
  const utilization = performance.eventLoopUtilization(elu).utilization;
  const written = sink.bytes - bytes;
  app.exit(0);
  await app.exited;
  return { bytes: written, durations, fed, painted, seconds: elapsed, utilization };
}

/**
 * A percentile of some numbers, by the nearest rank.
 *
 * @param {readonly number[]} values
 * @param {number} p - From 0 to 100.
 */
export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return Number.NaN;
  }
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}
