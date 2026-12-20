/**
 * What a result says about the machine that produced it.
 *
 * A benchmark number is meaningless without it: the same code is twice as slow
 * on a laptop on battery, and a loaded machine moves the time and not the
 * bytes. So the load average is read before the run and after it, and the
 * report can say a result was taken on a busy machine rather than hide it.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { arch, availableParallelism, cpus, loadavg, platform, release, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';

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
 * @typedef {object} Revision
 * @property {string | null} commit - `git rev-parse HEAD` of the checkout the benchmarks
 *   ran in, or `null` when it is not a git checkout or git is not installed.
 * @property {boolean} dirty - Whether the working tree differs from that commit. The
 *   runtime is measured from `dist/`, which is built from the working tree, so a result
 *   taken with `dirty: true` is not reproducible from the commit alone. `dist/` is
 *   ignored by git, so `false` does not say it was built from this commit: a stale
 *   build reads as clean. `false` is also what is reported when git cannot say.
 */

/**
 * Which checkout was measured. sigil is reached by a link, so its version is
 * the unreleased `0.0.1` of whatever is checked out and says nothing about
 * which code that was; the commit does.
 *
 * @returns {Revision}
 */
export function describeRevision() {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  // `--no-optional-locks` so that asking never takes the index lock, and no `GIT_DIR` so
  // that the answer is about this checkout whatever the environment says
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  const git = (/** @type {string[]} */ ...args) =>
    spawnSync('git', ['--no-optional-locks', ...args], {
      cwd,
      env,
      encoding: 'utf8',
      windowsHide: true,
    });
  const head = git('rev-parse', 'HEAD');
  if (head.status !== 0) {
    return { commit: null, dirty: false };
  }
  const status = git('status', '--porcelain');
  return { commit: head.stdout.trim(), dirty: status.status === 0 && status.stdout.trim() !== '' };
}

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

/**
 * Eight hex digits that say which hardware a run came from, and nothing else. It is a hash of
 * what the machine block already says (OS, architecture, CPU, cores, memory), so it reveals
 * nothing the file does not and cannot be tested against a guessed host name. The host name is
 * left out on purpose: names carry their owner's, and a hash of a short guessable string is
 * not a secret. Two identical machines therefore share a hash, which is right for a number
 * that is about the hardware, and a second run on one day is refused by name.
 *
 * @param {Machine} machine - The block a result carries.
 * @returns {string} Eight lower case hex digits.
 */
export function hostHash(machine) {
  const { os, arch, cpu, cores, memoryBytes } = machine;
  return createHash('sha256')
    .update([os, arch, cpu, cores, memoryBytes].join('\0'))
    .digest('hex')
    .slice(0, 8);
}
