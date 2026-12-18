/**
 * What a result says about the machine that produced it.
 *
 * A benchmark number is meaningless without it: the same code is twice as slow
 * on a laptop on battery, and a loaded machine moves the time and not the
 * bytes. So the load average is read before the run and after it, and the
 * report can say a result was taken on a busy machine rather than hide it.
 */
import { arch, availableParallelism, cpus, loadavg, platform, release, totalmem } from 'node:os';

/**
 * @typedef {object} Machine
 * @property {string} os - `process.platform`: `darwin`, `linux`, `win32`.
 * @property {string} release - The kernel release.
 * @property {string} arch - The CPU architecture.
 * @property {string} cpu - The model of the first core.
 * @property {number} cores - Logical cores available to this process.
 * @property {number} memoryBytes - Total memory.
 * @property {string} node - `process.version`.
 * @property {{ before: number[], after: number[] }} load - The 1, 5 and 15 minute
 *   load averages before the run and after it. Windows has no load average and
 *   reports zeros, which is what `os.loadavg()` says there.
 */

/**
 * The 1, 5 and 15 minute load averages, rounded to two places.
 *
 * @returns {number[]} The three averages.
 */
export function loadAverage() {
  return loadavg().map((value) => Math.round(value * 100) / 100);
}

/**
 * Describes this machine. The `after` load is the same as the `before` until
 * `finishMachine()` is called, so a block that was never finished is still a
 * valid one.
 *
 * @returns {Machine} The machine, with the load as it is now.
 */
export function describeMachine() {
  const load = loadAverage();
  return {
    os: platform(),
    release: release(),
    arch: arch(),
    cpu: cpus()[0]?.model ?? 'unknown',
    cores: availableParallelism(),
    memoryBytes: totalmem(),
    node: process.version,
    load: { before: load, after: load },
  };
}

/**
 * The same machine with the load as it is at the end of the run.
 *
 * @param {Machine} machine - What `describeMachine()` returned at the start.
 * @returns {Machine} A copy with `load.after` read now.
 */
export function finishMachine(machine) {
  return { ...machine, load: { before: machine.load.before, after: loadAverage() } };
}
