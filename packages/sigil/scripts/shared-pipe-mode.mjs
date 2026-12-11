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
 *   or not anything exits: libuv clears `O_NONBLOCK` on an inherited descriptor 0 to 2 in
 *   the child's setup (`uv__process_child_init`, `src/unix/process.c`), and the file is
 *   the parent's too.
 *
 * A writer that finds its file blocking again sits in `write()` once the pipe is full, and
 * does nothing until the reader reads: no timer, no tick, nothing written to a side channel.
 *
 * Six runs of the same processes, each in a directory of its own. A tester spawns `outer`
 * with its stdout a pipe it reads the stream's read-ahead of and no more; `outer` spawns
 * `inner` with the same stdout; the writer is `inner` in the first three and `outer` in the
 * rest. The writer opens its stdout, writes until `write()` returns `false`, and a timer
 * then says it ran. The first two are what SIG-1097's grandchild does, and the rest are
 * the same hazard reached the other way round.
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
 * about eighteen seconds, and what it started is ended, and its directories removed, when it
 * finishes or is interrupted.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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

/** Fills once `go` exists. */
const whenGo = (dir) => `
  const wait = setInterval(() => {
    if (!fs.existsSync(${file(dir, 'go')})) return;
    clearInterval(wait);
    ${fill(dir)}
  }, 5);
`;

/** A writer that has opened its stdout by the time it says so, and writes once `go` exists. */
const early = (dir) => `
  const fs = require('node:fs');
  ${says(dir)}
  process.stdout;
  fs.writeFileSync(${file(dir, 'opened')}, '');
  ${whenGo(dir)}
`;

/** A writer that opens its stdout only when `process.ppid` is no longer the process that started it. */
const late = (dir) => `
  const fs = require('node:fs');
  ${says(dir)}
  while (process.ppid === OUTER) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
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
      ${start(early(dir))}.unref();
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
  for (const { dir, pids } of left.splice(0)) {
    for (const pid of pids()) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
};
process.on('exit', clean);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => process.exit(128));
}

for (const trial of trials) {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-shared-pipe-'));
  const tester = spawn(process.execPath, ['-e', trial.outer(dir)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const written = () =>
    existsSync(join(dir, 'pid')) ? [Number(readFileSync(join(dir, 'pid'), 'utf8'))] : [];
  // the writer, and everything the tester started that it does not name, by the group it is
  // in: the tester's descendants are killed through the tester's own pid
  left.push({ dir, pids: () => [tester.pid, ...written()] });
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
