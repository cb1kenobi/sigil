/**
 * Measures, on the machine it is run on, when a pipe that two processes share is made
 * blocking by a node process, and what that does to a writer (SIG-1099).
 *
 * A pipe's blocking mode belongs to the open file, which every process holding the pipe
 * shares, and node changes it in two places. Opening `process.stdout` makes the file
 * non-blocking. And the mode is put back to blocking by
 *
 * - a node process that **exits**: it records the mode of descriptors 0 to 2 as it starts
 *   and `ResetStdio()` (node's `src/node.cc`, run from `atexit`) restores what it recorded;
 * - a node process that **spawns** with `stdio: 'inherit'`, whatever it spawns and whether
 *   or not anything exits: libuv clears `O_NONBLOCK` on a descriptor it hands the child
 *   (`src/unix/process.c`: `uv__process_child_init` on the fork path, which is Linux's, and
 *   `uv__spawn_set_posix_spawn_file_actions` on the `posix_spawn` path macOS tries first), and
 *   the file is the parent's too. It reaches the parent's file when the parent's descriptor
 *   number is the child's slot or above it, which `'inherit'` is.
 *
 * A writer that finds its file blocking again sits in `write()` once the pipe is full, and
 * does nothing until the reader reads: no timer, no tick, nothing written to a side channel.
 *
 * Six runs of the same processes, each in a directory of its own. A tester spawns `outer`
 * with its stdout a pipe it reads the stream's read-ahead of and no more; `outer` spawns
 * `inner` with the same stdout; the writer is `inner` in the first three and `outer` in the
 * rest. The writer opens its stdout, writes until `write()` returns `false`, and a timer
 * then says it ran. The first three are SIG-1097's hazard, a writer whose file is made
 * blocking by another process leaving, and the rest are the other direction.
 *
 * 1. nobody exits: `write()` returns `false` and the timer runs.
 * 2. `outer` exits before `inner` opens stdout: it returns.
 * 3. `outer` exits after `inner` opens stdout: it blocks.
 * 4. `inner` exits after `outer` opened stdout, `outer` writing: it blocks.
 * 5. the same as 4 with `inner` still running: it returns, which is the control that says
 *    it was the exit in 4 and not the spawn.
 * 6. `outer` opens stdout and **then** spawns `inner` with `stdio: 'inherit'`, which stays
 *    running, `outer` writing: it blocks, with nobody having exited.
 *
 * Each prints what it saw; none is an assertion, so that it can be run on a platform nobody
 * has measured. Run `node scripts/shared-pipe-mode.mjs` from `packages/sigil`; it takes
 * about eighteen seconds, and what it started -- each trial is a process group of its own,
 * which is ended whole -- is ended, and its directories removed, when it finishes or is
 * interrupted. Only the write side is looked at: `'inherit'` clears the flag on a shared
 * stdin pipe too, and what a blocking read does to a reader was not examined.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.platform === 'win32') {
  console.log('not run: there is no shared pipe mode to measure on Windows');
  process.exit(0);
}

/** How long a trial is given before a writer that has said nothing is called blocked. */
const WAIT_MS = 3000;

/** The path of one of a trial's marker files, as source text. */
const file = (dir, name) => JSON.stringify(join(dir, name));

/** Says which process is the writer, so that the trial can end it. */
const says = (dir) => `fs.writeFileSync(${file(dir, 'pid')}, String(process.pid));`;

/** Writes until `write()` returns `false`, and then says so and lets a timer say it runs. */
const fill = (dir) => `
  const chunk = 'x'.repeat(1024);
  let writes = 0;
  while (process.stdout.write(chunk)) writes++;
  fs.writeFileSync(${file(dir, 'returned')}, String(writes));
  setTimeout(() => { fs.writeFileSync(${file(dir, 'timer')}, ''); process.exit(0); }, 50);
`;

/** Waits, as source text, until the process that started this one has gone. */
const PARENT_GONE =
  'while (process.ppid === OUTER) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);';

/** Fills once `go` exists, and once `before` has returned. */
const whenGo = (dir, before = '') => `
  const wait = setInterval(() => {
    if (!fs.existsSync(${file(dir, 'go')})) return;
    clearInterval(wait);
    ${before}
    ${fill(dir)}
  }, 5);
`;

/**
 * A writer that has opened its stdout by the time it says so, and writes once `go` exists --
 * and, with `orphaned`, once the process that started it has gone too. That process writes
 * `go` just before it exits, and its `ResetStdio()` runs later on the way out, so a writer
 * that started on `go` alone could fill before the reset and say it returned. Its parent's
 * number changes only once it has gone, which is after its `atexit` has run.
 */
const early = (dir, orphaned = false) => `
  const fs = require('node:fs');
  ${says(dir)}
  process.stdout;
  fs.writeFileSync(${file(dir, 'opened')}, '');
  ${whenGo(dir, orphaned ? PARENT_GONE : '')}
`;

/** A writer that opens its stdout only when `process.ppid` is no longer the process that started it. */
const late = (dir) => `
  const fs = require('node:fs');
  ${says(dir)}
  ${PARENT_GONE}
  process.stdout;
  ${fill(dir)}
`;

/** Starts a process from source, with this process's stdout, and not waiting for it. */
const start = (source) =>
  `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(source)}.replace('OUTER', process.pid)], { stdio: 'inherit' })`;

/** An `outer` that is the writer, with `inner` running `source`; it fills when `go` exists. */
const writes = (dir, before, source, after) => `
  const fs = require('node:fs');
  ${says(dir)}
  ${before}
  const inner = ${start(source)};
  ${after}
  ${whenGo(dir)}
`;

const trials = [
  {
    name: 'nobody exits',
    outer: (dir) => `
      const fs = require('node:fs');
      ${start(early(dir))}.unref();
      setTimeout(() => fs.writeFileSync(${file(dir, 'go')}, ''), 300);
      setTimeout(() => {}, 5000);`,
  },
  {
    name: 'outer exits before inner opens stdout',
    outer: (dir) => `
      ${start(late(dir))}.unref();
      setTimeout(() => process.exit(0), 300);`,
  },
  {
    name: 'outer exits after inner opens stdout',
    outer: (dir) => `
      const fs = require('node:fs');
      ${start(early(dir, true))}.unref();
      const wait = setInterval(() => {
        if (!fs.existsSync(${file(dir, 'opened')})) return;
        clearInterval(wait);
        setTimeout(() => { fs.writeFileSync(${file(dir, 'go')}, ''); process.exit(0); }, 100);
      }, 5);`,
  },
  {
    name: 'inner exits after outer opens stdout',
    outer: (dir) =>
      writes(
        dir,
        '',
        'process.stdout; setTimeout(() => process.exit(0), 900)',
        `setTimeout(() => process.stdout, 300);
         inner.on('exit', () => fs.writeFileSync(${file(dir, 'go')}, ''));`
      ),
  },
  {
    name: 'inner still running after outer opens stdout',
    outer: (dir) =>
      writes(
        dir,
        '',
        'setTimeout(() => {}, 30000)',
        `setTimeout(() => process.stdout, 300);
         setTimeout(() => fs.writeFileSync(${file(dir, 'go')}, ''), 1200);
         inner.unref();`
      ),
  },
  {
    name: 'outer opens stdout, then spawns inner',
    outer: (dir) =>
      writes(
        dir,
        'process.stdout;',
        'setTimeout(() => {}, 30000)',
        `setTimeout(() => fs.writeFileSync(${file(dir, 'go')}, ''), 1200);
         inner.unref();`
      ),
  },
];

const left = [];
const clean = () => {
  for (const { dir, group } of left.splice(0)) {
    try {
      // the whole group: `outer`, `inner`, and the writer whichever of them it is
      process.kill(-group, 'SIGKILL');
    } catch {
      // already gone
    }
    rmSync(dir, { recursive: true, force: true });
  }
};
process.on('exit', clean);
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  process.on(signal, () => process.exit(code));
}

for (const trial of trials) {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-shared-pipe-'));
  const tester = spawn(process.execPath, ['-e', trial.outer(dir)], {
    stdio: ['ignore', 'pipe', 'inherit'],
    // a group of its own, which is how `clean()` reaches `inner` as well as the writer
    detached: true,
  });
  left.push({ dir, group: tester.pid });
  // the pipe fills because nothing here reads more than the stream's own read-ahead
  tester.stdout.pause();
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));

  const seen = new Set(readdirSync(dir));
  const verdict = seen.has('returned')
    ? `write() returned false after ${readFileSync(join(dir, 'returned'), 'utf8')} writes, and the timer ${seen.has('timer') ? 'ran' : 'did not run'}`
    : seen.has('pid')
      ? 'write() has not returned: the writer is blocked'
      : 'the writer never started';
  console.log(`${trial.name.padEnd(46)} ${verdict}`);
  clean();
}
// nothing is left holding the tester's pipes, but the exit is not left to say so
process.exit(0);
