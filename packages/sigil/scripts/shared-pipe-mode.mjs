/**
 * Measures whether a node process that exits makes a pipe it shares with another process
 * blocking (SIG-1099), on the machine it is run on.
 *
 * A pipe's blocking mode belongs to the open file, which every process holding the pipe
 * shares. A node process records the mode of descriptors 0 to 2 as it starts and puts it
 * back as it exits (`ResetStdio()` in node's `src/node.cc`, run from `atexit`), so a
 * process that opened its stdout -- libuv makes the file non-blocking when it does -- and
 * then sees a node process sharing the file exit finds the file blocking again. Its next
 * write to a full pipe then sits in `write()` and the process does nothing until the
 * reader reads: no timer, no tick, nothing written to a side channel.
 *
 * Four runs of the same three processes, each in a directory of its own. A tester spawns
 * `outer` with its stdout a pipe it reads 64 KiB of and no more; `outer` spawns `inner`
 * with the same stdout; the writer is `inner`, or `outer` in the last. The writer opens
 * its stdout, writes until `write()` returns `false`, and a timer then says it ran.
 *
 * - `stays`: nobody exits first. The writer's `write()` returns `false` and its timer runs.
 * - `outer exits before inner opens stdout`: it returns, which is what SIG-1097's grandchild
 *   waits for.
 * - `outer exits after inner opens stdout`: it blocks.
 * - `inner exits after outer opens stdout`: the other direction. The writer is `outer`,
 *   and it blocks.
 *
 * Each prints what it saw; none is an assertion, so that it can be run on a platform nobody
 * has measured. Run `node scripts/shared-pipe-mode.mjs` from `packages/sigil`; it takes
 * about twelve seconds and leaves nothing behind.
 */
import { execFileSync, spawn } from 'node:child_process';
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

/** Writes until `write()` returns `false`, and then says so and lets a timer say it runs. */
const fill = (dir) => `
  fs.writeFileSync(${file(dir, 'pid')}, String(process.pid));
  const chunk = 'x'.repeat(1024);
  let writes = 0;
  while (process.stdout.write(chunk)) writes++;
  fs.writeFileSync(${file(dir, 'returned')}, String(writes));
  setTimeout(() => { fs.writeFileSync(${file(dir, 'timer')}, ''); process.exit(0); }, 50);
`;

/** `go` is written, by whoever decides when the writer starts. */
const goes = (dir) => `fs.existsSync(${file(dir, 'go')})`;

/** A writer that has opened its stdout by the time it says so, and writes once `go` exists. */
const early = (dir) => `
  const fs = require('node:fs');
  process.stdout;
  fs.writeFileSync(${file(dir, 'opened')}, '');
  const wait = setInterval(() => { if (!${goes(dir)}) return; clearInterval(wait); ${fill(dir)} }, 5);
`;

/** A writer that opens its stdout only when `process.ppid` is no longer the process that started it. */
const late = (dir) => `
  const fs = require('node:fs');
  while (process.ppid === OUTER) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
  process.stdout;
  ${fill(dir)}
`;

/** Starts a process from source, with this process's stdout, and not waiting for it. */
const start = (source) =>
  `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(source)}.replace('OUTER', process.pid)], { stdio: 'inherit' })`;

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
    // `outer` is the writer: it opens its stdout after `inner` has started and before
    // `inner` leaves, and writes once `inner` has gone
    name: 'inner exits after outer opens stdout',
    outer: (dir) => `
      const fs = require('node:fs');
      ${start('process.stdout; setTimeout(() => process.exit(0), 900)')}
        .on('exit', () => fs.writeFileSync(${file(dir, 'go')}, ''));
      setTimeout(() => process.stdout, 300);
      const wait = setInterval(() => { if (!${goes(dir)}) return; clearInterval(wait); ${fill(dir)} }, 5);`,
  },
];

let trialDir = '';
for (const trial of trials) {
  trialDir = mkdtempSync(join(tmpdir(), 'sigil-shared-pipe-'));
  // the pipe fills because nothing here reads more than the stream's own read-ahead
  const tester = spawn(process.execPath, ['-e', trial.outer(trialDir)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  tester.stdout.pause();
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));

  const seen = new Set(readdirSync(trialDir));
  const verdict = seen.has('returned')
    ? `write() returned false after ${readFileSync(join(trialDir, 'returned'), 'utf8')} writes, and the timer ${seen.has('timer') ? 'ran' : 'did not run'}`
    : seen.has('pid')
      ? 'write() has not returned: the writer is blocked'
      : 'the writer never started';
  console.log(`${trial.name.padEnd(40)} ${verdict}`);

  const pid = existsSync(join(trialDir, 'pid')) ? readFileSync(join(trialDir, 'pid'), 'utf8') : '';
  for (const target of [pid, String(tester.pid)]) {
    if (target !== '') {
      try {
        execFileSync('kill', ['-9', target], { stdio: 'ignore' });
      } catch {
        // already gone
      }
    }
  }
  rmSync(trialDir, { recursive: true, force: true });
}
process.exit(0);
