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
 * Six runs of the same processes, each in a directory of its own. A tester spawns `outer`,
 * under a shell that outlives it, with its stdout a pipe it reads the stream's read-ahead of
 * and no more (a tester that left would be read to the end by node, which is what the
 * shell is there to prevent: see `onPipe()`); `outer` spawns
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
 * interrupted.
 *
 * Two more runs take an argument (SIG-1102), and say what the first does not:
 *
 * - `--terminal` runs the same six with the writer's stdout a terminal in place of a pipe: a
 *   pty made by `Bun.spawn({ terminal })`, so it is run by `bun scripts/shared-pipe-mode.mjs
 *   --terminal` and is not run under node. A terminal is read by nothing while a trial runs,
 *   which is what a pipe nobody reads is, and a seventh trial is a reader instead of a writer.
 * - `--read` is the other side of the pipe: a node process that reads its own stdin as a pipe,
 *   spawns a child with `stdio: 'inherit'` or without, and is then sent bytes. SIG-1180 added the
 *   mixes the docs tell an app to use, `['ignore', 'inherit', 'inherit']` (over a shell pipe and a
 *   socketpair) and `['pipe', 'inherit', 'inherit']`, which leave descriptor 0 to a child of its
 *   own and are expected not to stall. `'inherit'` clears `O_NONBLOCK` on a shared stdin as it
 *   does on a shared stdout, and what a blocking file does to libuv's read loop is what this looks
 *   at: whether the process's own event loop keeps running (a timer every 20 ms) once the bytes
 *   have been read and nothing more has come.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.platform === 'win32') {
  console.log('not run: there is no shared pipe mode to measure on Windows');
  process.exit(0);
}

/** The width a trial's name is padded to, so that the verdicts line up. */
const NAME_WIDTH = 64;

/** How long a trial is given before a writer that has said nothing is called blocked. */
const WAIT_MS = 3000;

/** The path of one of a trial's marker files, as source text. */
const file = (dir, name) => JSON.stringify(join(dir, name));

/**
 * Replaces one of a trial's counter files, as source text. `writeFileSync()` empties a file
 * before it writes, and a read in between is `''`, which `Number()` makes `0`: a control
 * trial would report a stall that did not happen. A rename is never seen half done.
 */
const put = (dir, name, value) =>
  `fs.writeFileSync(${file(dir, `${name}.tmp`)}, String(${value})); fs.renameSync(${file(dir, `${name}.tmp`)}, ${file(dir, name)});`;

/** Says which process is the writer, so that the trial can end it. */
const says = (dir) => `fs.writeFileSync(${file(dir, 'pid')}, String(process.pid));`;

/** Writes until `write()` returns `false`, and then says so and lets a timer say it runs. */
const fill = (dir) => `
  const chunk = 'x'.repeat(1024);
  let writes = 0;
  // a terminal's write() never returns false, so the count is what says it has stopped
  while (process.stdout.write(chunk)) { ${put(dir, 'count', '++writes')} }
  ${put(dir, 'returned', 'writes')}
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A number a trial wrote to one of its files, or 0 before it has. */
const number = (dir, name) => {
  try {
    return Number(readFileSync(join(dir, name), 'utf8'));
  } catch {
    return 0;
  }
};

/**
 * What a trial's directory says about its writer, given its count of writes half a second ago.
 * A writer that has not returned is blocked only if the count has stood still since: one that
 * is still writing is merely slow, which is what a loaded runner makes of a fast one.
 */
const verdictOf = (dir, before) => {
  const seen = new Set(readdirSync(dir));
  if (seen.has('returned')) {
    return `write() returned false after ${readFileSync(join(dir, 'returned'), 'utf8')} writes, and the timer ${seen.has('timer') ? 'ran' : 'did not run'}`;
  }
  const after = number(dir, 'count');
  if (after === 0) {
    return seen.has('pid') ? 'the writer never wrote' : 'the writer never started';
  }
  return after === before
    ? `write() has not returned and the count stood at ${after} writes: the writer is blocked`
    : `write() has not returned, but the writer was still writing (${before} then ${after} writes)`;
};

/** Runs `outer` with a pipe for its stdout that nothing reads past the stream's read-ahead. */
const onPipe = async (dir, source) => {
  // under a shell that outlives `outer`. When a spawned child exits, node resumes whatever
  // of its `stdio: 'pipe'` streams is not flowing and reads it to the end (`flushStdio()` in
  // `lib/internal/child_process.js`), `pause()` or not -- so a tester that left was a pipe somebody
  // had begun to read, and the trials where it leaves (2, 3) measured a writer against a
  // reader instead of against a pipe nobody reads. A writer that is quicker than the reader
  // returns `false` and one that is slower never does, in either mode of the file.
  const tester = spawn('sh', ['-c', '"$0" -e "$1"; sleep 30', process.execPath, source], {
    stdio: ['ignore', 'pipe', 'inherit'],
    // a group of its own, which is how `clean()` reaches `inner` as well as the writer
    detached: true,
  });
  left.push({ dir, group: tester.pid });
  // the pipe fills because nothing here reads more than the stream's own read-ahead
  tester.stdout.pause();
  await sleep(WAIT_MS - 500);
  const before = number(dir, 'count');
  await sleep(500);
  return verdictOf(dir, before);
};

/**
 * Runs `outer` on a pty that nothing reads while the trial runs. The first chunk the pty
 * delivers holds this process in its callback until the trial is over, and the verdict is
 * taken there, before the callback returns and the pty is read again.
 */
const onTerminal = async (dir, source) => {
  const started = Date.now();
  let verdict;
  // under a shell that outlives `outer`: the pty is hung up when its session leader exits, and
  // a trial where `outer` leaves would then be measuring a hung-up terminal
  const tester = Bun.spawn(
    ['sh', '-c', '"$0" -e "$1"; sleep 30', Bun.which('node') ?? 'node', source],
    {
      terminal: {
        cols: 80,
        rows: 24,
        data() {
          if (verdict === undefined) {
            Atomics.wait(
              new Int32Array(new SharedArrayBuffer(4)),
              0,
              0,
              Math.max(0, WAIT_MS - (Date.now() - started))
            );
            // write() on a terminal never returns `false`, so a held pty is told from a fast
            // writer by the count standing still: the writer is in write(2), and nothing here
            // has read the pty since the first chunk
            const before = number(dir, 'count');
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
            const after = number(dir, 'count');
            // a first chunk is not a first write: a writer that never started (no `node`, or a
            // throw before its first write) delivers the shell's error, and counts nothing
            verdict =
              after === 0
                ? 'the writer never wrote'
                : after === before
                  ? `the writer stopped after ${after} writes: it is blocked in write()`
                  : `the writer was still writing (${before} then ${after} writes)`;
          }
        },
      },
    }
  );
  // a pty's child is a session leader, so its group is its own
  left.push({ dir, group: tester.pid });
  await sleep(WAIT_MS + 1500);
  return verdict ?? 'the pty delivered nothing';
};

/** Reads its stdin and ticks every 20 ms, with a child spawned as `spawned` says, if any. */
const reader = (dir, spawned) => `
  const fs = require('node:fs');
  let bytes = 0;
  let ticks = 0;
  process.stdin.on('data', (chunk) => {
    bytes += chunk.length;
    ${put(dir, 'bytes', 'bytes')}
  });
  setInterval(() => { ${put(dir, 'ticks', '++ticks')} }, 20);
  ${
    spawned
      ? `require('node:child_process').spawn('/bin/sleep', ['30'], { stdio: ${JSON.stringify(spawned)} }).unref();`
      : ''
  }
`;

/**
 * What a reader's directory says: bytes arrive a second in, and one more three seconds in.
 * It is sampled twice with nothing arriving, which says whether the loop runs while the
 * pipe is empty, and again once the extra byte has been read and a tick has been waited for.
 *
 * The two samples are timed from the first read and the extra byte from the spawn, so a reader
 * that starts late can read that byte inside the window that was meant to be quiet, and a byte
 * that restarts a stalled loop would then read as a loop that ran. Such a trial is called
 * inconclusive rather than given a verdict.
 */
const observe = async (dir, bytes) => {
  const sample = () => ({ bytes: number(dir, 'bytes'), ticks: number(dir, 'ticks') });
  // the first sample is taken once what was written has been read, which a busy runner
  // delivers late, and not at a time
  for (let waited = 0; waited < 4000 && number(dir, 'bytes') < bytes; waited += 20) {
    await sleep(20);
  }
  await sleep(200);
  const first = sample();
  await sleep(800);
  const second = sample();
  // a runner that is busy delivers the extra byte late, so it is waited for and not timed
  for (let waited = 0; waited < 4000 && number(dir, 'bytes') <= first.bytes; waited += 20) {
    await sleep(20);
  }
  // a runner that is busy runs the next tick late, so it is given two seconds to run one at all
  for (let waited = 0; waited < 2000 && number(dir, 'ticks') <= second.ticks; waited += 20) {
    await sleep(20);
  }
  const third = sample();
  if (first.bytes > bytes || second.bytes !== first.bytes) {
    return `inconclusive: the extra byte came inside the window meant to be quiet (${first.bytes} then ${second.bytes} read)`;
  }
  return first.bytes === 0
    ? 'nothing was read'
    : `read ${first.bytes}; the loop ${second.ticks > first.ticks ? 'ran' : 'did not run'} while nothing more came, and ${third.ticks > second.ticks ? 'ran' : 'did not run'} after one more byte (${third.bytes} read)`;
};

/** `--read`: what a reader of a stdin it shares sees, once the file has been made blocking. */
const readTrials = [
  { name: 'no child', bytes: 65536 },
  { name: "child with stdio 'ignore'", spawned: 'ignore', bytes: 65536 },
  {
    name: "child with stdio ['ignore', 'inherit', 'inherit']",
    spawned: ['ignore', 'inherit', 'inherit'],
    bytes: 65536,
  },
  {
    name: "child with stdio ['ignore', 'inherit', 'inherit'], socketpair",
    spawned: ['ignore', 'inherit', 'inherit'],
    bytes: 65536,
    socket: true,
  },
  {
    name: "child with stdio ['pipe', 'inherit', 'inherit']",
    spawned: ['pipe', 'inherit', 'inherit'],
    bytes: 65536,
  },
  { name: "child with stdio 'inherit', 1 byte", spawned: 'inherit', bytes: 1 },
  { name: "child with stdio 'inherit', 65536 bytes", spawned: 'inherit', bytes: 65536 },
  {
    name: "child with stdio 'inherit', socketpair",
    spawned: 'inherit',
    bytes: 65536,
    socket: true,
  },
];

const read = async (trial) => {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-shared-pipe-'));
  const source = reader(dir, trial.spawned);
  let tester;
  if (trial.socket) {
    // what a parent that is itself node hands a child: a socketpair, written to from here
    tester = spawn(process.execPath, ['-e', source], {
      stdio: ['pipe', 'ignore', 'inherit'],
      detached: true,
    });
  } else {
    // a pipe the shell made, which is what a client that is not node hands one: one write of
    // `bytes` a second in, and one more byte two seconds after that
    tester = spawn(
      'sh',
      [
        '-c',
        '(sleep 1; dd if=/dev/zero bs="$2" count=1 2>/dev/null; sleep 2; printf x; sleep 30) | "$0" -e "$1"',
        process.execPath,
        source,
        String(trial.bytes),
      ],
      { stdio: ['ignore', 'ignore', 'inherit'], detached: true }
    );
  }
  left.push({ dir, group: tester.pid });
  if (trial.socket) {
    // the tester may be gone by then if the trial gave up, which is not an error here
    tester.stdin.on('error', () => {});
    setTimeout(() => tester.stdin.write(Buffer.alloc(trial.bytes)), 1000);
    setTimeout(() => tester.stdin.write('x'), 3000);
  }
  const verdict = await observe(dir, trial.bytes);
  console.log(`${trial.name.padEnd(NAME_WIDTH)} ${verdict}`);
  clean();
};

/** `--terminal`'s seventh trial: a reader whose stdin is a terminal, sent a long line. */
const readTerminal = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-shared-pipe-'));
  const source = `${reader(dir, 'inherit')}
    process.stdin.setRawMode(true);`;
  const tester = Bun.spawn([Bun.which('node') ?? 'node', '-e', source], {
    terminal: { cols: 80, rows: 24, data() {} },
  });
  left.push({ dir, group: tester.pid });
  setTimeout(() => tester.terminal.write(Buffer.alloc(65536, 120)), 1000);
  setTimeout(() => tester.terminal.write('x'), 3000);
  const verdict = await observe(dir, 65536);
  console.log(`${"reader on a terminal, 'inherit', 65536 bytes".padEnd(NAME_WIDTH)} ${verdict}`);
  clean();
};

const mode = process.argv[2] ?? '--pipe';
if (!['--pipe', '--terminal', '--read'].includes(mode)) {
  console.error('usage: shared-pipe-mode.mjs [--terminal | --read]');
  process.exit(2);
}
if (mode === '--terminal' && typeof Bun === 'undefined') {
  console.log('not run: --terminal makes a pty with Bun.spawn, so it is run by bun');
  process.exit(0);
}

if (mode === '--read') {
  for (const trial of readTrials) {
    await read(trial);
  }
} else {
  for (const trial of trials) {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-shared-pipe-'));
    const verdict = await (mode === '--terminal' ? onTerminal : onPipe)(dir, trial.outer(dir));
    console.log(`${trial.name.padEnd(NAME_WIDTH)} ${verdict}`);
    clean();
  }
  if (mode === '--terminal') {
    await readTerminal();
  }
}
// nothing is left holding the tester's pipes, but the exit is not left to say so
process.exit(0);
