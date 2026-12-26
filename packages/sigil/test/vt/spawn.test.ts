import { createEmulator, type Emulator } from '../../src/vt/emulator.js';
import { deliverFromChild, type EmulatorChild, spawnInEmulator } from '../../src/vt/spawn.js';
import { whichSync } from '../../src/which.js';
import { bunPty } from '../bun-pty.js';
import { copyExecutable, writeExecutable } from '../executable.js';
import { twoTurns } from '../turns.js';
import { floodParent, seenExit } from './flood.js';
import { HOLDS_PIPES } from './grandchild.js';
import { stallScenario } from './stall-host.js';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A program run into an emulator over pipes: what it sees, what reaches the
 * screen, and what reaches it. The children are `node -e` scripts, which is the
 * one program every platform the suite runs on has.
 */

const execFileAsync = promisify(execFile);

const bun = bunPty(whichSync('bun'));

const bunHost = join(dirname(fileURLToPath(import.meta.url)), 'bun-stall-host.ts');
const bunQuietHost = join(dirname(fileURLToPath(import.meta.url)), 'bun-quiet-host.ts');

const bunThrowingHost = join(dirname(fileURLToPath(import.meta.url)), 'bun-throwing-host.ts');

const running: EmulatorChild[] = [];

/** What each child in `running` resolves when its `close` has been emitted, which is when its hooks on the process are let go. */
const closes = new Map<EmulatorChild, Promise<void>>();

/** Holds a child to be ended, and to be waited for, once its test is over. */
function track(child: EmulatorChild): void {
  running.push(child);
  closes.set(child, new Promise((resolve) => child.process.once('close', () => resolve())));
}

/**
 * Ends the host's end of a child's pipes, which is what takes down a grandchild that never stops
 * writing and that kill() cannot reach (SIG-1247).
 *
 * `kill()` signals a process group on POSIX and the child alone on Windows, which has no group, so a
 * `detached` grandchild that never stops writing outlives it there and holds the pipes, and `close`
 * waits for the pipes: it never comes. The grandchild's next write to a pipe nobody reads fails and
 * ends it. A grandchild that is only waiting, as the `CHATTER_MS` ones are, is not ended by this and
 * is waited for as before.
 */
function endPipes(child: EmulatorChild): void {
  child.process.stdout?.destroy();
  child.process.stderr?.destroy();
}

afterEach(async () => {
  const children = running.splice(0);
  for (const child of children) {
    child.kill();
  }
  // `exited` can be reported before `close`, when a grandchild held the pipes, and the hooks
  // on the process are let go on `close`: a test that began before that would find them
  // already there and see a child add none (SIG-886)
  await Promise.all(children.map((child) => closes.get(child)));
  for (const child of children) {
    closes.delete(child);
  }
  // and they come off two turns after that, so that a late signal is not lost (SIG-1449)
  await twoTurns();
  // a Windows grandchild is not in a group `kill()` signals, since there is none there, so it runs to
  // the end of its own life, which is `CHATTER_MS` for the longest, and `close` waits for it: one test pays
  // the whole of it (SIG-833)
}, 30_000);

/** How long `bun-quiet-host.ts` is given: it takes about 2.6 s, and a host that never finishes is a hang. */
const QUIET_HOST_MS = 20_000;

/**
 * Runs `bun-quiet-host.ts` and hands back what it printed. A host that does not finish in
 * `QUIET_HOST_MS` is killed with the group of the child it started, and the failure says how far
 * it got, which is what it was waiting for (SIG-1202): a bare timeout said nothing about
 * whether the child's exit or `exited` never came.
 */
async function runQuietHost(): Promise<string> {
  try {
    const { stdout } = await execFileAsync(bun.bun!, [bunQuietHost, process.execPath], {
      killSignal: 'SIGKILL',
      timeout: QUIET_HOST_MS,
    });
    return stdout;
  } catch (error) {
    const { stderr = '', killed } = error as { stderr?: string; killed?: boolean };
    const trace = stderr.split('\n').filter(Boolean);
    const pid = Number(/^child (\d+)$/m.exec(stderr)?.[1]);
    // only a host that was killed left its child behind; one that failed by itself took it down, and
    // a pid read from output is not one to signal for a group that is already gone
    if (killed && pid > 0 && process.platform !== 'win32') {
      try {
        // the host was killed with nothing to take its child down, and the grandchild writes for ever
        process.kill(-pid, 'SIGKILL');
      } catch {
        // nobody is left in it
      }
    }
    if (!killed) {
      throw error;
    }
    const waitingFor = trace.includes('exited')
      ? "the host's `close` and its last write, which follow `exited`"
      : trace.includes('exit')
        ? '`exited` to resolve, which is the cap (2 s, and 500 ms more where the loop is starved)'
        : trace.some((line) => line.startsWith('child '))
          ? "the child's `exit` event, which the grandchild's flood is held back for"
          : 'the child to be started';
    throw new Error(
      `the Bun host was killed after ${QUIET_HOST_MS} ms still waiting for ${waitingFor}; it reached [${trace.join(', ')}]`
    );
  }
}

/** Runs a script to the end and hands back the screen it left. */
async function run(
  script: string,
  options: { cols?: number; rows?: number } = {}
): Promise<{ code: number | null; vt: Emulator }> {
  const vt = createEmulator({ cols: options.cols ?? 40, rows: options.rows ?? 6 });
  const child = spawnInEmulator(vt, process.execPath, ['-e', script]);
  track(child);
  const { code } = await child.exited;
  return { code, vt };
}

/** How long a grandchild that holds the pipes lives, which is longer than the wait for the exit. */
const CHATTER_MS = 15_000;

/** The real time a host is given to report an exit once the clock is at the cap. */
const REPORT_WAIT_MS = 8000;

/** How long the cap test waits, with the host held, for the grandchild to be stopped on a full pipe. */
const FULL_WAIT_MS = 5000;

/** The real timer, taken before a test fakes the one the host reads its grace by. */
const realTimeout = globalThis.setTimeout;

/**
 * Two immediates of the caller's own, queued after the host's two: the queue is first in, first
 * out, so by the time these have run the host's yield has too, and a give-up it decided on has
 * resolved `exited`. A count of turns of the loop rather than a length of time, so a slow
 * runner cannot make a negative assertion come out early.
 */
const afterHostYield = (): Promise<void> =>
  new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

/**
 * Waits in real time for `exited` to have been reported, up to a cap that is generous because
 * how long a yield takes is the machine's. A host that never reports fails here by the cap and
 * does not hang the suite.
 */
async function untilReported(reported: () => boolean, what: string): Promise<void> {
  const limit = performance.now() + REPORT_WAIT_MS;
  while (!reported()) {
    if (performance.now() > limit) {
      throw new Error(`not reported ${REPORT_WAIT_MS} ms after ${what}`);
    }
    await new Promise((resolve) => realTimeout(resolve, 5));
  }
}

describe('spawnInEmulator', () => {
  it('should show what the child wrote, with a line feed starting a line at the left', async () => {
    // a pipe has no line discipline, so a bare LF would draw a staircase
    const { code, vt } = await run(`process.stdout.write('one\\ntwo\\nthree\\n')`);

    expect(code).toBe(0);
    expect(vt.text().slice(0, 3)).toEqual(['one', 'two', 'three']);
  });

  it('should not add a carriage return where one is already there, even across two reads', async () => {
    const vt = createEmulator({ cols: 20, rows: 4 });
    const written: string[] = [];
    const write = vt.write.bind(vt);
    vt.write = (data) => {
      written.push(typeof data === 'string' ? data : new TextDecoder().decode(data));
      write(data);
    };
    const child = spawnInEmulator(vt, process.execPath, [
      '-e',
      `process.stdout.write('a\\r'); setTimeout(() => process.stdout.write('\\nb\\n'), 80)`,
    ]);
    track(child);
    await child.exited;

    expect(written.join('')).toBe('a\r\nb\r\n');
  });

  it('should put the child on a terminal type and a size, and ask for colour', async () => {
    const { vt } = await run(
      `console.log([process.env.TERM, process.env.COLORTERM, process.env.COLUMNS, process.env.LINES, process.env.FORCE_COLOR].join(' '))`,
      { cols: 33, rows: 7 }
    );

    expect(vt.text()[0]).toBe('xterm-256color truecolor 33 7 3');
  });

  it('should keep a multi-byte character the pipe delivered in two reads', async () => {
    const { vt } = await run(
      `process.stdout.write(Buffer.from([0xe4, 0xb8])); setTimeout(() => process.stdout.write(Buffer.from([0xad])), 80)`
    );

    expect(vt.text()[0]).toBe(String.fromCodePoint(0x4e2d));
  });

  it('should draw the escape sequences it wrote, not log them', async () => {
    const { vt } = await run(`process.stdout.write('hello\\x1b[2Dxx\\x1b[1;1H\\x1b[2Kagain')`);

    expect(vt.text()[0]).toBe('again');
  });

  it('should write what is sent to it to the child, and answer what the child asks the terminal', async () => {
    const vt = createEmulator({ cols: 40, rows: 6 });
    const child = spawnInEmulator(vt, process.execPath, [
      '-e',
      // asks for the cursor position, prints what came back, then prints the next thing it is sent
      `process.stdout.write('hi\\x1b[6n');
       let n = 0;
       process.stdin.on('data', (d) => {
         process.stdout.write('\\r\\n' + JSON.stringify(String(d)));
         if (++n === 2) process.exit(0);
       });`,
    ]);
    track(child);

    // the reply to the position query is the first thing the child reads
    const until = async (words: string): Promise<void> => {
      const deadline = Date.now() + 5000;
      while (!vt.text().join('\n').includes(words)) {
        if (Date.now() > deadline) {
          throw new Error(`Never saw ${words}: ${JSON.stringify(vt.text())}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    await until('[1;3R');
    child.write('typed');
    await child.exited;

    expect(vt.text().join('\n')).toContain('typed');
  });

  // the grandchildren below are started with `HOLDS_PIPES`: on Windows one that a node parent starts and
  // does not `detach` dies with it and the pipes close with the child, which is why these were skipped
  // there (SIG-833)
  it('should report an exit although a grandchild still holds its pipes, and let go of them', async () => {
    // it lives for a few seconds and no longer: the assertions below are about the
    // order of events, so how long it takes does not matter as long as it outlasts
    // the grace, and nothing is left running afterwards
    const grandchild = `setTimeout(() => {}, 3000)`;
    const vt = createEmulator({ cols: 40, rows: 6 });
    const child = spawnInEmulator(vt, process.execPath, [
      '-e',
      `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { ${HOLDS_PIPES}stdio: 'inherit' }).unref(); process.stdout.write('parent done')`,
    ]);
    track(child);
    let closed = false;
    child.process.once('close', () => {
      closed = true;
    });
    const { code } = await child.exited;

    // reported while the pipes were still open, which is what the grace is for
    expect(code).toBe(0);
    expect(closed).toBe(false);
    expect(vt.text()[0]).toBe('parent done');
    // and given up, so a host process is not kept alive for a descendant's sake
    for (const stream of [child.process.stdout, child.process.stderr]) {
      const handle = (stream as unknown as { _handle?: { hasRef?: () => boolean } })._handle;
      expect(handle?.hasRef?.() ?? false).toBe(false);
    }
  });

  // SIG-1055: this used to have a grandchild write a letter every 100 ms and compare the
  // whole against the 250 ms grace, which left 150 ms of timer slack. A host whose event
  // loop was held for that long went round to its timers before its pipes, gave up with the
  // letters still unread, and failed as `expected 'go' to be 'go abcd'`. Now nothing
  // waits on a clock: the grandchild writes what the test sends it, over a socket of its
  // own because the parent's stdin is closed when the parent exits, and the grace's timer
  // and the clock it measures the cap by are faked, so how long a gap lasted is a number
  // the test chose rather than a thing the machine measured
  it('should wait for a child that has exited while its pipes are still producing output', async () => {
    const vt = createEmulator({ cols: 40, rows: 6 });
    // the real timer, for waiting on a real process while the clock the grace reads is fake
    const realSetTimeout = globalThis.setTimeout;
    const waitFor = async (ready: () => boolean): Promise<void> => {
      const giveUp = performance.now() + 4000;
      while (!ready()) {
        if (performance.now() > giveUp) {
          throw new Error(`never ready: ${JSON.stringify(vt.text()[0])}`);
        }
        await new Promise((resolve) => realSetTimeout(resolve, 5));
      }
    };
    // every connection is kept, so one accepted as the test fails is still let go of
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      // a hang-up from the grandchild while the test is ending is not what it is about
      socket.on('error', () => {});
      sockets.push(socket);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      // the grandchild says it is running on a pipe of its own before the parent leaves,
      // so how long node takes to start is not what is being timed. It puts on its stdout
      // whatever the test sends it, which is how a letter arrives when the test says and
      // not when a timer does, and it ends when the test lets go of the socket
      const { port } = server.address() as AddressInfo;
      const grandchild = `const fs = require('node:fs'); require('node:net').connect(${port}, '127.0.0.1', () => fs.writeSync(3, 'x')).on('data', (chunk) => process.stdout.write(chunk))`;
      const child = spawnInEmulator(vt, process.execPath, [
        '-e',
        `const g = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { ${HOLDS_PIPES}stdio: ['ignore', 'inherit', 'inherit', 'pipe'] });
         g.unref(); g.stdio[3].once('data', () => { g.stdio[3].unref(); process.stdout.write('go '); });`,
      ]);
      track(child);
      let reported = false;
      void child.exited.then(() => {
        reported = true;
      });
      let gone = false;
      child.process.once('exit', () => {
        gone = true;
      });
      // the parent has left and its words are on the screen: from here only the grace holds
      // `exited` back, and it is the fake clock that decides when it is over
      await waitFor(() => gone && vt.text()[0] === 'go' && sockets.length > 0);

      // each gap is under the grace and the four together are over it: the grace that began
      // when the parent left would have ended during the second, so each read has to begin
      // it again
      for (const letter of ['a', 'b', 'c', 'd']) {
        sockets[0]?.write(letter);
        await waitFor(() => vt.text()[0]?.endsWith(letter) ?? false);
        await vi.advanceTimersByTimeAsync(200);
        expect(reported).toBe(false);
      }
      await vi.advanceTimersByTimeAsync(250);
      // reported a turn or two of the real loop after the grace, which looks at its pipes first
      await waitFor(() => reported);

      expect(vt.text()[0]).toBe('go abcd');
    } finally {
      vi.useRealTimers();
      for (const socket of sockets) {
        socket.destroy();
      }
      server.close();
    }
  });

  // SIG-1065: the product half of SIG-1055. A host whose loop is held for longer than the
  // grace after the child exits wakes to its timers before it polls its pipes, so the grace
  // ended with what a grandchild wrote meanwhile still in the pipe, unread. The scenario is
  // `stallScenario()`'s, which Bun runs as well
  it('should deliver what a grandchild wrote while the host was stalled past the grace', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-vt-stall-'));
    try {
      const { text } = await stallScenario(
        { execPath: process.execPath, dir, stallMs: 400 },
        track
      );

      expect(text).toBe('tail');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // SIG-1072: the same stall, held past the cap itself. The grace's timer then woke with
  // 2 s gone since the exit, and the cap check gave up before it yielded, so the pipe was
  // not read: the one case the yield did not cover. The wait is the point -- the loop is
  // really held for longer than `DRAIN_CAP_MS`, since a faked clock would not stop the
  // timers from having been due the whole time
  it('should deliver what a grandchild wrote while the host was stalled past the cap', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-vt-stall-'));
    try {
      const { text } = await stallScenario(
        { execPath: process.execPath, dir, stallMs: 2200 },
        track
      );

      expect(text).toBe('tail');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  // SIG-1079: a host stalled past the cap and the 500 ms after it still reads **both** pipes. The
  // read that ends a starved wait must not be the first one after the stall: that destroyed the
  // pipes after one chunk of one of them and lost the other's, with no flood at all
  it('should deliver what a grandchild wrote to both pipes while the host was stalled well past the cap', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-vt-stall-'));
    try {
      const { text } = await stallScenario(
        { execPath: process.execPath, dir, stallMs: 3000, stderr: 'ERR' },
        track
      );

      expect(text).toContain('tail');
      expect(text).toContain('ERR');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  // SIG-1072: Bun reads a pipe later in its loop than Node does, which is why the grace
  // yields twice, and until now that was a probe and not a test. The host here is a Bun
  // process running `stallScenario()`, once with the stall of the test above it and once
  // past the cap. `bunPty()` is the rule every Bun-gated test follows: skipped where
  // there is none, except on CI, where a missing `bun` fails it and so cannot go quiet
  describe.skipIf(bun.skip)('with a Bun host', () => {
    it('should have a bun to run the host with', () => {
      expect(bun.bun, 'no bun here, so the Bun host cannot be run').toBeDefined();
    });

    for (const [name, stallMs] of [
      ['the grace', 400],
      ['the cap', 2200],
    ] as const) {
      it(`should deliver what a grandchild wrote while the host was stalled past ${name}`, async () => {
        const dir = mkdtempSync(join(tmpdir(), 'sigil-vt-stall-'));
        try {
          const { stdout } = await execFileAsync(
            bun.bun!,
            [bunHost, process.execPath, dir, String(stallMs)],
            { timeout: 15_000 }
          );

          expect(JSON.parse(stdout)).toEqual({ runtime: 'bun', text: 'tail' });
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }, 20_000);
    }

    // SIG-1518: a throw out of a `data` listener stops Bun reading that pipe
    it('should go on reading both pipes when a listener throws with no onError', async () => {
      const { stdout } = await execFileAsync(bun.bun!, [bunThrowingHost, process.execPath], {
        timeout: 15_000,
      });

      expect(JSON.parse(stdout)).toEqual({
        runtime: 'bun',
        lines: ['err0', 'err1', 'err2', 'out0', 'out1', 'out2'],
        uncaught: true,
        code: 0,
      });
    }, 20_000);

    // SIG-1079: the cap under Bun for a pipe that never goes quiet. Without the fix `exited`
    // arrived 5 to 44 s late on 1.4.4 (about one run in three was on time, so this fails on
    // most runs of the defect and passes on every run of the fix): Bun's reads of a busy pipe
    // starve its timers and immediates, and what awaits `exited` is not run until they stop.
    // The wait ends 500 ms past the cap, from a read, and the pipes are closed so that the
    // child's `close` follows and its hooks on the process are let go -- a paused pipe ended
    // the wait and never did that
    it('should report the exit at the cap under a Bun host although the pipes never go quiet', async () => {
      const stdout = await runQuietHost();
      const result = JSON.parse(stdout) as Record<string, unknown>;

      expect(result.runtime).toBe('bun');
      expect(result.read, 'the grandchild never wrote, so the pipe was never busy').toBe(true);
      expect(result.waited).toBeGreaterThanOrEqual(1900);
      expect(result.waited).toBeLessThan(5000);
      expect(result.closed, 'the child never closed').toBe(true);
      expect(result.left, 'the hooks were left on the process').toBe(0);
    }, 40_000);
  });

  // SIG-1079: the same grandchild under Node on a real clock. Node's cap timer is late there
  // too -- the reads of a flooded pipe are slow enough to hold it past the cap -- and a read
  // that finds it 500 ms late ends the wait and closes the pipes, so the wait is bounded and
  // the child still closes. The stub emulator counts what it was written
  it('should report the exit and then close although the pipes never go quiet, on a real clock', async () => {
    let reads = 0;
    const vt = {
      cols: 80,
      rows: 6,
      write: () => {
        reads++;
      },
      on: () => () => {},
    } as unknown as Emulator;
    // the grandchild is up before its parent leaves and floods only once this host has the exit
    // (SIG-1144, SIG-1202): `flood.ts`
    const child = spawnInEmulator(vt, process.execPath, ['-e', floodParent(process.execPath)]);
    track(child);
    let exitedAt = 0;
    child.process.once('exit', () => {
      exitedAt = performance.now();
      seenExit(child.process);
    });
    await child.exited;
    const waited = performance.now() - exitedAt;
    child.kill();
    // which of the two ends the wait is a race. A read that finds the cap 500 ms past closes the
    // pipes itself, and that is left to bring the `close` on its own. The timer at the cap gives up and
    // leaves them flowing, as it is meant to: on POSIX `kill()` then takes the flood down with its
    // group, and on Windows nothing does, so the test ends the pipes there. 3 of 210 runs at a load of
    // two busy loops beside three of these, and 4 of 90 of this test itself, waited for a `close` that
    // never came (SIG-1247). Only there: on POSIX the `close` after `kill()` is the check that the
    // group kill still reaches the grandchild, and ending the pipes here would pass without it
    if (process.platform === 'win32' && !child.process.stdout?.destroyed) {
      endPipes(child);
    }

    expect(reads).toBeGreaterThan(0);
    expect(waited).toBeGreaterThanOrEqual(1900);
    // the cap is 2,000 ms and the wait ends about 500 ms past it, so 2,500 is the design's nominal
    // own ceiling and this is twice that (SIG-1144): 2,004 to 2,500 at a load average of 17
    // to 49, and 2,069 to 3,924 on a Windows runner under two busy loops, bar one run at 5,295 that had
    // the floods of three hung runs beside it (SIG-1247). It is a bound on a hang, which the test's
    // timeout is the other end of
    expect(waited).toBeLessThan(5000);
    // `afterEach` waits for the close, which is the assertion that it comes
    await closes.get(child);
  }, 20_000);

  // SIG-1065: the figure itself, which the test above only brackets between 200 and 250 ms.
  // The clock is faked, so 249 ms is not 250 whatever the machine was doing
  it('should report the exit 250 ms after the pipes went quiet, and not before', async () => {
    const vt = createEmulator({ cols: 40, rows: 6 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      // the grandchild outlives the wait for the report, so it is the grace that ends it and
      // not the grandchild closing the pipes
      const child = spawnInEmulator(vt, process.execPath, [
        '-e',
        `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${CHATTER_MS})'], { ${HOLDS_PIPES}stdio: 'inherit' }).unref(); process.stdout.write('done')`,
      ]);
      track(child);
      let reported = false;
      void child.exited.then(() => {
        reported = true;
      });
      let gone = false;
      child.process.once('exit', () => {
        gone = true;
      });
      const giveUp = performance.now() + 4000;
      while (!(gone && vt.text()[0] === 'done')) {
        if (performance.now() > giveUp) {
          throw new Error(`never ready: ${JSON.stringify(vt.text()[0])}`);
        }
        await new Promise((resolve) => realTimeout(resolve, 5));
      }

      await vi.advanceTimersByTimeAsync(249);
      // had the host's grace ended early its yield would have been queued by now, and a
      // give-up from it has landed once the host's turns have run
      await afterHostYield();
      expect(reported).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await untilReported(() => reported, '250 ms of quiet');
      expect(reported).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  }, 20_000);

  // SIG-1065: a pipe that never goes quiet is still given up on, and the yield that reads
  // what a stalled loop left behind is not a way to wait past the cap. The grandchild writes
  // for as long as it lives, as fast as the pipe takes it and no faster, so it costs the
  // machine nothing while it waits; the host is held first so that the pipe is full when the
  // grace ends, which is what a yield would find. A pipe that is empty at that yield makes the
  // host give up there, which fails the first negative step, so the hold is not a length of time:
  // it ends when the grandchild has said it is stopped on a full pipe, a file it writes only
  // once the host has been held and the pipe has refused it twice across a turn of its own loop.
  // The wait is synchronous, so the host reads nothing in it and the full pipe is still full when
  // the clock moves. The emulator is a stub that counts what it was written, because what is
  // being measured is the grace
  //
  // Not on Windows (SIG-833): a node process's stdout pipe is written with blocking writes there,
  // so a grandchild that has filled the pipe is stopped in `write()` and its loop ticks no more --
  // it can never say it is full, and `holdUntilFull()` gives up. Nor does its grandchild's wait for
  // its parent work there: `process.ppid` keeps the pid of a parent that has gone, so a version that
  // runs on Windows has to ask `process.kill(outer, 0)` (a run got as far as `never ready`, SIG-833).
  // The cap itself is measured on Windows by the real-clock test above
  it.skipIf(process.platform === 'win32')(
    'should report the exit at the cap although the pipes never go quiet',
    async () => {
      let reads = 0;
      const vt = {
        cols: 80,
        rows: 6,
        write: () => {
          reads++;
        },
        on: () => () => {},
      } as unknown as Emulator;
      const realSetTimeout = globalThis.setTimeout;
      const pause = (ms: number): Promise<void> =>
        new Promise((resolve) => realSetTimeout(resolve, ms));
      const dir = mkdtempSync(join(tmpdir(), 'sigil-vt-full-'));
      const armed = join(dir, 'armed');
      const full = join(dir, 'full');
      // Holds the host's loop, with nothing awaited, until the grandchild says its pipe is full,
      // or fails by the cap rather than hanging. Atomics.wait is a synchronous sleep, so no read
      // can drain the pipe and no timer can run while this does.
      const holdUntilFull = (): void => {
        writeFileSync(armed, '');
        const slot = new Int32Array(new SharedArrayBuffer(4));
        const limit = performance.now() + FULL_WAIT_MS;
        while (!existsSync(full)) {
          if (performance.now() > limit) {
            throw new Error(`the pipe was not full ${FULL_WAIT_MS} ms after the host was held`);
          }
          Atomics.wait(slot, 0, 0, 2);
        }
      };
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        // a lifetime, like the other grandchildren: once the cap gives up the pipes are still read,
        // so nothing slows it, and left alone it would write at full speed through every later test
        // Once the host has been held (`armed` exists), a tick that finds a write still waiting for
        // its drain, and then does again after a turn of the loop in which the pipe was offered the
        // rest, has found the pipe full with nothing having read it since: that is `full`.
        //
        // It does not start writing until its parent has gone, which is when `process.ppid` is no
        // longer `outer`, the pid the parent gives it. A pipe's blocking mode belongs to the open file the two processes share, and a node that
        // exits puts back the mode it started with: the parent's exit, landing after this process
        // opened its stdout, made it block, and a process blocked in `write()` on a full pipe ticks no
        // more -- so it could never say so. It is already so when the parent was quick, and the wait
        // is then no wait at all.
        const chatter = [
          `const fs = require('node:fs');`,
          `while (process.ppid === outer) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);`,
          `const b = 'x'.repeat(4096); const go = () => { while (process.stdout.write(b)); };`,
          `process.stdout.on('drain', go); go();`,
          `let stuck = 0;`,
          `setInterval(() => {`,
          `  stuck = fs.existsSync(${JSON.stringify(armed)}) && process.stdout.writableNeedDrain ? stuck + 1 : 0;`,
          `  if (stuck === 2) fs.writeFileSync(${JSON.stringify(full)}, '');`,
          `}, 5);`,
          `setTimeout(() => process.exit(0), ${CHATTER_MS});`,
        ].join('\n');
        const child = spawnInEmulator(vt, process.execPath, [
          '-e',
          `require('node:child_process').spawn(process.execPath, ['-e', 'const outer = ' + process.pid + ';\\n' + ${JSON.stringify(chatter)}], { stdio: 'inherit' }).unref()`,
        ]);
        track(child);
        let reported = false;
        void child.exited.then(() => {
          reported = true;
        });
        let gone = false;
        child.process.once('exit', () => {
          gone = true;
        });
        const giveUp = performance.now() + 4000;
        while (!(gone && reads > 0)) {
          if (performance.now() > giveUp) {
            throw new Error('never ready');
          }
          await pause(5);
        }

        // the pipe fills while the host is away, and the clock is then moved to the cap with
        // the pipe unread: the synchronous advance runs the grace's timer without a turn of
        // the real loop in between, which is what the async one would give it
        holdUntilFull();
        // moving the clock carries the grace's timer with it, so it fires 1999 ms after the last
        // read: one short of the cap, which is not given up, and the yield reads the full pipe and
        // restarts the grace with 1 ms of the cap left -- the cap is 2000 and not anything less
        vi.setSystemTime(Date.now() + 1749);
        vi.advanceTimersByTime(250);
        await afterHostYield();
        expect(reported).toBe(false);
        vi.advanceTimersByTime(1);
        // the give-up comes a yield after the timer, and how long that takes is the machine's.
        // The grandchild outlives the wait, so a host that ignored the cap fails here rather
        // than being let off by the grandchild ending
        await untilReported(() => reported, 'the cap');
        expect(reported).toBe(true);
      } finally {
        vi.useRealTimers();
        rmSync(dir, { recursive: true, force: true });
      }
    },
    20_000
  );

  it('should decode each pipe on its own, so one cannot finish a character the other began', async () => {
    const { vt } = await run(
      `process.stdout.write(Buffer.from([0xe4, 0xb8]));
       setTimeout(() => process.stderr.write('E'), 60);
       setTimeout(() => process.stdout.write(Buffer.from([0xad])), 140);`
    );

    expect(vt.text()[0]).toContain(String.fromCodePoint(0x4e2d));
    expect(vt.text()[0]).not.toContain(String.fromCodePoint(0xfffd));
  });

  it('should report the exit code', async () => {
    expect((await run(`process.exit(3)`)).code).toBe(3);
  });

  it.skipIf(process.platform === 'win32')('should end the child with SIGHUP', async () => {
    const vt = createEmulator();
    const child = spawnInEmulator(vt, process.execPath, ['-e', `setInterval(() => {}, 1000)`]);
    track(child);
    child.kill();

    expect(await child.exited).toEqual({ code: null, signal: 'SIGHUP' });
  });

  it('should say on the screen when the program could not be started', async () => {
    const vt = createEmulator({ cols: 60, rows: 4 });
    const child = spawnInEmulator(vt, 'sigil-no-such-program-for-vt');
    track(child);
    const exit = await child.exited;

    expect(exit.signal).toBeNull();
    expect(vt.text().join('\n')).toContain('ENOENT');
  });

  it('should take kill(), resize() and write() for a program that was not found', async () => {
    const vt = createEmulator({ cols: 60, rows: 4 });
    const child = spawnInEmulator(vt, 'sigil-no-such-program-for-vt');
    track(child);

    // never let through: on Node 22 and 24 a signal for a child that has no pid
    // goes to the process group of the one asking, which here is the test run
    const signalled = vi.spyOn(child.process, 'kill').mockReturnValue(false);
    child.write('early');
    child.resize(10, 10);
    child.kill();
    expect(await child.exited).toEqual({ code: null, signal: null });
    child.resize(11, 11);
    child.kill();

    expect(signalled).not.toHaveBeenCalled();
    expect(child.process.pid).toBeUndefined();
  });

  it('should take a write to a child that has gone without throwing', async () => {
    const vt = createEmulator();
    const child = spawnInEmulator(vt, process.execPath, ['-e', '0']);
    track(child);
    await child.exited;

    expect(() => child.write('late')).not.toThrow();
    expect(() => child.resize(10, 10)).not.toThrow();
    expect(() => child.kill()).not.toThrow();
  });
});

/** Whether a process is still there. A signal of `0` asks without sending anything. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits for a condition, which a process ending is: the kernel answers when it is ready. */
async function until(what: string, condition: () => boolean, ms = 5000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`Never saw ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * A script that starts a grandchild, which sleeps in the same process group, and says its pid.
 *
 * The grandchild's stdio is `ignore`: it holds no pipe, so nothing but a signal to
 * its group can reach it, which is the case `kill()` has to answer.
 */
const LEADER = `
  const g = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  process.stdout.write('grandchild ' + g.pid + ';');
  setInterval(() => {}, 1000);
`;

/** Reads the grandchild's pid off the screen the leader drew. */
async function grandchildOf(vt: Emulator): Promise<number> {
  let pid = 0;
  await until('the grandchild', () => {
    pid = Number(/grandchild (\d+);/.exec(vt.text().join(''))?.[1] ?? 0);
    return pid > 0;
  });
  return pid;
}

describe.skipIf(process.platform === 'win32')(
  'spawnInEmulator() and a child that started one',
  () => {
    it('should end what the child started along with the child', async () => {
      const vt = createEmulator({ cols: 60, rows: 4 });
      const child = spawnInEmulator(vt, process.execPath, ['-e', LEADER]);
      track(child);
      const grandchild = await grandchildOf(vt);
      try {
        expect(alive(grandchild)).toBe(true);

        child.kill();
        expect(await child.exited).toEqual({ code: null, signal: 'SIGHUP' });

        await until('the grandchild to end', () => !alive(grandchild));
      } finally {
        if (alive(grandchild)) {
          process.kill(grandchild, 'SIGKILL');
        }
      }
    });

    it('should still reach what the child started after the child has gone', async () => {
      // the leader exits and the grandchild holds the pipes, which is what `npm test` leaves
      const vt = createEmulator({ cols: 60, rows: 4 });
      const child = spawnInEmulator(vt, process.execPath, [
        '-e',
        `const g = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
       process.stdout.write('grandchild ' + g.pid + ';');
       setTimeout(() => process.exit(0), 50);`,
      ]);
      track(child);
      const grandchild = await grandchildOf(vt);
      try {
        expect((await child.exited).code).toBe(0);
        expect(alive(grandchild)).toBe(true);

        child.kill();

        await until('the grandchild to end', () => !alive(grandchild));
      } finally {
        if (alive(grandchild)) {
          process.kill(grandchild, 'SIGKILL');
        }
      }
    });

    it('should keep its hooks on the process until the pipes have closed, not only until the child has exited', async () => {
      // SIG-886: `exited` is reported on a grace once the child has gone, while a grandchild
      // still holds its pipes -- the group is still held, and `close` is what lets it go
      const events = ['exit', 'SIGHUP', 'SIGINT', 'SIGTERM'] as const;
      const before = events.map((event) => process.listenerCount(event));
      const vt = createEmulator({ cols: 60, rows: 4 });
      const child = spawnInEmulator(vt, process.execPath, [
        '-e',
        `const g = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
       process.stdout.write('grandchild ' + g.pid + ';');
       setTimeout(() => process.exit(0), 50);`,
      ]);
      track(child);
      const grandchild = await grandchildOf(vt);
      try {
        expect((await child.exited).code).toBe(0);
        expect(events.map((event) => process.listenerCount(event))).not.toEqual(before);
      } finally {
        if (alive(grandchild)) {
          process.kill(grandchild, 'SIGKILL');
        }
      }
      await closes.get(child);
      await twoTurns();

      expect(events.map((event) => process.listenerCount(event))).toEqual(before);
    });

    it('should leave nothing on the process once its children have gone', async () => {
      const events = ['exit', 'SIGHUP', 'SIGINT', 'SIGTERM'] as const;
      const before = events.map((event) => process.listenerCount(event));
      const vt = createEmulator();
      const child = spawnInEmulator(vt, process.execPath, ['-e', `setInterval(() => {}, 1000)`]);
      track(child);

      expect(events.map((event) => process.listenerCount(event))).not.toEqual(before);
      child.kill();
      await child.exited;
      await twoTurns();

      expect(events.map((event) => process.listenerCount(event))).toEqual(before);
    });
  }
);

/**
 * A host of its own, which starts a leader through the built `vt` and ends in a way the test picks.
 *
 * It is a process because the thing asked is what happens to a child when the host is
 * gone, which a suite cannot ask of itself.
 */
describe.skipIf(process.platform === 'win32')('a host that ends with a child running', () => {
  const dist = new URL('../../dist/vt.mjs', import.meta.url).href;

  /** Runs a host that is set up as `setup` says and ends as `ending` says, and reports how it ended and whether the grandchild lives. */
  async function host(
    setup: string,
    ending: string,
    sendSigterm = false
  ): Promise<{
    code: number | null;
    grandchild: number;
    signal: NodeJS.Signals | null;
  }> {
    const source = `
      const { createEmulator, spawnInEmulator } = await import(${JSON.stringify(dist)});
      ${setup}
      const vt = createEmulator({ cols: 60, rows: 4 });
      spawnInEmulator(vt, process.execPath, ['-e', ${JSON.stringify(LEADER)}]);
      const timer = setInterval(() => {
        const m = /grandchild (\\d+);/.exec(vt.text().join(''));
        if (m) {
          clearInterval(timer);
          process.stdout.write('ready ' + m[1] + '\\n');
          ${ending}
        }
      }, 10);
    `;
    const proc = spawn(process.execPath, ['--input-type=module', '-e', source], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let said = '';
    proc.stdout.on('data', (chunk: Buffer) => (said += chunk.toString()));
    const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      proc.once('close', (code, signal) => resolve({ code, signal }))
    );
    await until('the host to be ready', () => /ready \d+\n/.test(said), 10_000);
    const grandchild = Number(/ready (\d+)/.exec(said)?.[1]);
    try {
      if (sendSigterm) {
        proc.kill('SIGTERM');
      }
      const ended = await closed;
      await until('the grandchild to end', () => !alive(grandchild));
      return { ...ended, grandchild };
    } finally {
      proc.kill('SIGKILL');
      if (alive(grandchild)) {
        process.kill(grandchild, 'SIGKILL');
      }
    }
  }

  it('should end what the child started when the host exits', async () => {
    const ended = await host('', `process.exit(5);`);

    expect(ended.code).toBe(5);
  });

  it('should end what the child started when the host is sent SIGTERM, and still die of it', async () => {
    const ended = await host('', `setInterval(() => {}, 1000);`, true);

    expect(ended.signal).toBe('SIGTERM');
  });

  it('should leave a host that handles SIGTERM to handle it, and not raise it again', async () => {
    // the host counts what it was sent and ends a moment later, so a signal raised a
    // second time over a listener of its own is a second call and a different code
    const ended = await host(
      `let calls = 0; process.on('SIGTERM', () => { calls++; setTimeout(() => process.exit(70 + calls), 300); });`,
      `setInterval(() => {}, 1000);`,
      true
    );

    expect(ended).toMatchObject({ code: 71, signal: null });
  });
});

describe('spawnInEmulator() and where a name is looked for (SIG-1425)', () => {
  const windows = process.platform === 'win32';
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sigil-vt-which-'));
  });

  afterEach(() => {
    rmSync(dir, { force: true, maxRetries: 10, recursive: true, retryDelay: 200 });
  });

  /**
   * A program in `at` that says it ran: a shell script, or on Windows a copy of node,
   * which is told what to print by the arguments every case passes.
   */
  function plant(at: string, name = 'sigil-planted'): void {
    if (windows) {
      copyExecutable(process.execPath, join(at, `${name}.exe`));
    } else {
      writeExecutable(join(at, name), '#!/bin/sh\necho planted-ran\n');
    }
  }

  async function screenOf(command: string, env: Record<string, string>): Promise<string> {
    const vt = createEmulator({ cols: 80, rows: 4 });
    const child = spawnInEmulator(vt, command, ['-e', `console.log('planted-ran')`], {
      cwd: dir,
      env,
    });
    track(child);
    await child.exited;
    return vt.text().join('\n');
  }

  it('should not run a program in the working directory', async () => {
    plant(dir);

    // a relative PATH entry is how a POSIX child would reach it; Windows looks there first
    const screen = await screenOf('sigil-planted', { PATH: '.' });

    expect(screen).toContain('ENOENT');
    expect(screen).not.toContain('planted-ran');
  });

  it('should run a program found on the PATH of the child', async () => {
    plant(dir);

    expect(await screenOf('sigil-planted', { PATH: dir })).toContain('planted-ran');
  });

  it('should run a name that is a path, from the working directory', async () => {
    plant(dir);

    expect(await screenOf(`.${sep}sigil-planted`, { PATH: '' })).toContain('planted-ran');
  });

  // looked up, a file that may not be run would read as one that is not there
  it.skipIf(windows)('should say why a path could not be run, as Node does', async () => {
    writeFileSync(join(dir, 'plain'), '', { mode: 0o644 });

    expect(await screenOf(`.${sep}plain`, { PATH: '' })).toContain('EACCES');
  });

  it('should hand the child the name it was given, not the path it was found at', async () => {
    const vt = createEmulator({ cols: 200, rows: 4 });
    const name = basename(process.execPath, '.exe');
    const child = spawnInEmulator(vt, name, ['-e', 'console.log(process.argv0)'], {
      env: { PATH: [dirname(process.execPath), dir].join(delimiter) },
    });
    track(child);
    await child.exited;

    expect(vt.text()[0]).toBe(name);
  });

  // a batch file is one Node refuses to start, and its own search does not try the name
  it.runIf(windows)('should run an .exe past a .cmd earlier on the PATH', async () => {
    const shims = mkdtempSync(join(dir, 'shims-'));
    writeFileSync(join(shims, 'sigil-planted.cmd'), '@echo shim-ran\r\n');
    plant(dir);

    expect(await screenOf('sigil-planted', { PATH: [shims, dir].join(delimiter) })).toContain(
      'planted-ran'
    );
  });
});

describe('spawnInEmulator() and a listener that throws (SIG-1518)', () => {
  /** A line on stdout, then stderr, three times over, spaced so that they arrive in several reads. */
  const script = `let i = 0;
const timer = setInterval(() => {
  const stream = i % 2 ? process.stderr : process.stdout;
  stream.write((i % 2 ? 'err' : 'out') + (i >> 1) + '\\n');
  if (++i === 6) clearInterval(timer);
}, 100);`;
  const lines = ['err0', 'err1', 'err2', 'out0', 'out1', 'out2'];

  /** An emulator whose `change` listener throws every time. */
  function throwing(): Emulator {
    const vt = createEmulator({ cols: 40, rows: 8 });
    let thrown = 0;
    vt.on('change', () => {
      throw new Error(`boom ${++thrown}`);
    });
    return vt;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw nothing back into its caller, with no onError (SIG-1526)', async () => {
    const queued: (() => void)[] = [];
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((callback) => {
      queued.push(callback);
    });
    const fail = (): never => {
      throw new Error('boom');
    };

    expect(() => deliverFromChild(fail, 'x', undefined, 'Error in test')).not.toThrow();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toThrow('boom');
  });

  it('should hand each error to onError, and go on reading both pipes and report the exit', async () => {
    const vt = throwing();
    const errors: string[] = [];
    const child = spawnInEmulator(vt, process.execPath, ['-e', script], {
      onError: (error) => errors.push((error as Error).message),
    });
    track(child);

    expect(await child.exited).toEqual({ code: 0, signal: null });
    expect(vt.text().filter(Boolean).sort()).toEqual(lines);
    expect(errors.length).toBeGreaterThan(1);
    expect(errors[0]).toBe('boom 1');
  });

  it('should leave the error an uncaught exception with no onError, thrown outside the pipe', async () => {
    const vt = throwing();
    const thrown: string[] = [];
    const real = globalThis.queueMicrotask;
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((callback) => {
      real(() => {
        try {
          callback();
        } catch (error) {
          thrown.push((error as Error).message);
        }
      });
    });
    const child = spawnInEmulator(vt, process.execPath, ['-e', script]);
    track(child);

    expect(await child.exited).toEqual({ code: 0, signal: null });
    expect(vt.text().filter(Boolean).sort()).toEqual(lines);
    expect(thrown.length).toBeGreaterThan(1);
    expect(thrown[0]).toBe('boom 1');
  });

  it('should write both errors and set the exit code when onError throws', async () => {
    const written: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    const exitCode = process.exitCode;
    try {
      const vt = throwing();
      const child = spawnInEmulator(vt, process.execPath, ['-e', script], {
        onError: () => {
          throw new Error('handler');
        },
      });
      track(child);
      await child.exited;

      expect(written.join('')).toContain('Error in emulator: boom 1');
      expect(written.join('')).toContain('Error in emulator error handler: handler');
      expect(process.exitCode).toBe(1);
      expect(vt.text().filter(Boolean).sort()).toEqual(lines);
    } finally {
      process.exitCode = exitCode;
    }
  });

  it('should hand over what a listener threw at the line saying a program is missing', async () => {
    const vt = throwing();
    const errors: unknown[] = [];
    const child = spawnInEmulator(vt, 'sigil-no-such-program', [], {
      onError: (error) => errors.push(error),
    });
    track(child);

    expect(await child.exited).toEqual({ code: null, signal: null });
    expect(vt.text().join('')).toContain('ENOENT');
    expect(errors).toHaveLength(1);
  });
});
