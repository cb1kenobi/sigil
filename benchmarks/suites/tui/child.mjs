/**
 * The process one contender of one scenario runs in:
 *
 *   node child.mjs <scenario> <sigil|ink> [--incremental] [--screen] [--frames N] [--warmup N]
 *
 * It runs the scenario and writes one line, `TUI_BENCH ` and a JSON value, which the
 * suite reads back: what each frame cost (`--screen` asks for the last screen instead,
 * for the correctness check to compare). A process of its own for every contender and
 * every round is what lets React's development and production builds both be measured,
 * since `NODE_ENV` is read when React loads, and what keeps one contender's heap and
 * JIT out of another's.
 *
 * Nothing is imported until it is asked for, so this process has loaded one side.
 */
import { MARK } from './scenario.mjs';
import { getHeapStatistics } from 'node:v8';

const [scenario, framework, ...flags] = process.argv.slice(2);
const flag = (name) => flags.includes(name);
const number = (name) => {
  const at = flags.indexOf(name);
  return at === -1 ? undefined : Number(flags[at + 1]);
};
const incremental = flag('--incremental');
const frames = number('--frames');
const warmup = number('--warmup');
const staticMs = number('--static-ms');

/**
 * Times a function by itself for about `timeMs`, after warming it up, and reads what
 * it allocates over one batch: reading V8's counter costs more than a small call.
 *
 * @param {() => string} fn - Returns what it rendered.
 * @param {number} timeMs
 * @param {number} warmupMs
 */
function timedLoop(fn, timeMs, warmupMs) {
  const until = (ms) => performance.now() + ms;
  let out = '';
  for (const end = until(warmupMs); performance.now() < end;) {
    out = fn();
  }
  const ms = [];
  for (const end = until(timeMs); performance.now() < end;) {
    const t0 = performance.now();
    out = fn();
    ms.push(performance.now() - t0);
  }
  const batch = 50;
  const before = getHeapStatistics().total_allocated_bytes;
  for (let i = 0; i < batch; i++) {
    out = fn();
  }
  const used = getHeapStatistics().total_allocated_bytes - before;
  return { ms, bytes: [Buffer.byteLength(out)], allocated: [used / batch] };
}

/** @returns {Promise<unknown>} */
async function main() {
  if (framework !== 'sigil' && framework !== 'ink') {
    throw new Error(`Unknown framework ${framework}`);
  }
  const side = framework === 'sigil' ? await import('./sigil.mjs') : await import('./ink.mjs');
  const opts = framework === 'ink' ? { incremental } : {};

  if (scenario === 'react-build') {
    // which build of React this process loaded: `NODE_ENV` is looked at when React loads, and
    // a contender run in the wrong one is a different contender. Only the development build
    // exports `act`, and the module cache cannot say, because node loads both files to read
    // the names a CommonJS module exports
    const { default: React } = await import('react');
    return typeof React.act === 'function' ? 'development' : 'production';
  }
  if (scenario === 'static') {
    const { renderStatic, staticScreen } =
      framework === 'sigil' ? await import('./sigil-static.mjs') : await import('./ink-static.mjs');
    return flag('--screen')
      ? staticScreen()
      : timedLoop(renderStatic, staticMs ?? 1000, Math.min(staticMs ?? 300, 300));
  }
  if (scenario === 'update') {
    return flag('--screen')
      ? side.updateScreen(3, opts)
      : side.measureUpdate({ ...opts, frames, warmup });
  }
  if (scenario === 'scroll') {
    return flag('--screen')
      ? side.scrollScreen(5, opts)
      : side.measureScroll({ ...opts, frames, warmup });
  }
  if (scenario === 'stress') {
    const stress =
      framework === 'sigil' ? await import('./sigil.mjs') : await import('./ink-stress.mjs');
    return flag('--screen')
      ? stress.stressScreen(2, opts)
      : stress.measureStress({ ...opts, frames, warmup });
  }
  throw new Error(`Unknown scenario ${scenario}`);
}

const output = `\n${MARK}${JSON.stringify(await main())}\n`;
// exit once the write has been flushed: a pipe takes a few tens of kilobytes at a time, and a
// process that exits first leaves the rest of the line unwritten. Ink leaves handles behind a
// frame loop, so the process ends itself and does not wait for them
process.stdout.write(output, () => process.exit(0));
