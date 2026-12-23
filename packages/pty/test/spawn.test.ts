import { spawn, type PtyExit } from '../src/index.js';
import {
  discardsUnreadOutput,
  endsReadAtHangup,
  nodeExit,
  spawnNode,
  watchHangup,
} from '../src/node.js';
import { events, fixture, knownPid, read, settled } from './helpers.js';
import { strip } from '@ttylabs/sigil/ansi';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const windows = process.platform === 'win32';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether a process is still running, asked the way that works on every platform. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: unknown) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Whether a process has ended, though this process has not been told: node-pty waits for
 * a child in a thread of its own and reports on the event loop, so while the loop is
 * blocked the child is gone, or briefly a zombie, which `alive()` cannot tell from a
 * running one. Only Linux can be asked, through `/proc`; elsewhere it is never so.
 */
function ended(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z';
  } catch (e: unknown) {
    return process.platform === 'linux' && (e as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

/**
 * How long node-pty gives a terminal to close by itself once the child has ended, before it
 * destroys the stream and reports the exit anyway (its `DESTROY_SOCKET_TIMEOUT_MS`).
 */
const NODE_PTY_CLOSE_WAIT_MS = 200;

/**
 * Runs a child that writes a line and ends, with the host blocked from the spawn until the
 * child has ended: the window SIG-1309 measured, held open rather than waited for.
 */
async function runWithHostAway(
  /** Where the host cannot be asked whether the child has ended, how long it is blocked for. */
  awayMs = 250,
  /** How many bytes it writes before its `END`. */
  size = 10
): Promise<{
  chunks: Uint8Array[];
  exit: PtyExit;
  atExit: string;
}> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  const chunks: Uint8Array[] = [];
  const backend = spawnNode(
    {
      args: [fixture('flood.mjs'), String(size)],
      cols: 80,
      command: process.execPath,
      cwd: undefined,
      env,
      rows: 24,
      verbatim: false,
    },
    (data) => {
      chunks.push(data);
    },
    (pid) => {
      // where the child cannot be asked, a quarter of a second (the default) is far longer than a node
      // takes to start and end, and on a machine too busy for that the test passes having
      // asked nothing, which is the one way it can be quiet and wrong. Not longer: macOS
      // throws unread output away about 650 ms after the child ends, before any hold
      // could exist, and a block that reached it would fail for that instead
      const pause = new Int32Array(new SharedArrayBuffer(4));
      const start = Date.now();
      while (
        process.platform === 'linux'
          ? !ended(pid) && Date.now() < start + 10_000
          : Date.now() < start + awayMs
      ) {
        Atomics.wait(pause, 0, 0, 5);
      }
    }
  );
  // nothing is handed over before the event loop reports something, as ever
  expect(chunks).toHaveLength(0);
  let atExit = '';
  const exit = await backend.exited.then((e) => {
    atExit = Buffer.concat(chunks).toString();
    return e;
  });
  return { atExit, chunks, exit };
}

describe('spawn() under Node', () => {
  it('should give the child a terminal of the size asked for, with TERM set and no stale size in its environment', async () => {
    const pty = spawn(process.execPath, [fixture('report.mjs')], {
      cols: 70,
      env: { COLORTERM: 'truecolor' },
      rows: 20,
    });
    const out = read(pty);
    await out.until('"term"');
    const [start] = events(out.text());

    expect(start).toMatchObject({
      colorterm: 'truecolor',
      cols: 70,
      rows: 20,
      stdin: true,
      stdout: true,
      term: 'xterm-256color',
    });
    pty.write('q');
    expect(settled(await pty.exited)).toStrictEqual({ code: 7, signal: null });
  });

  it('should drop an inherited COLUMNS and LINES, and keep one the caller passes', async () => {
    const before = { COLUMNS: process.env.COLUMNS, LINES: process.env.LINES };
    process.env.COLUMNS = '3';
    process.env.LINES = '4';
    try {
      const inherited = spawn(process.execPath, [fixture('report.mjs')]);
      const passed = spawn(process.execPath, [fixture('report.mjs')], { env: { COLUMNS: '5' } });
      const a = read(inherited);
      const b = read(passed);
      await Promise.all([a.until('"term"'), b.until('"term"')]);

      expect(events(a.text())[0]).toMatchObject({ cols: 80, columns: null, rows: 24 });
      expect(events(b.text())[0]).toMatchObject({ columns: '5' });
      inherited.write('q');
      passed.write('q');
      await Promise.all([inherited.exited, passed.exited]);
    } finally {
      for (const [key, value] of Object.entries(before)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it.each([undefined, ''])(
    'should keep TERM when the caller sets it to %j, as node-pty does whatever it is given',
    async (term) => {
      const pty = spawn(process.execPath, [fixture('report.mjs')], { env: { TERM: term } });
      const out = read(pty);
      await out.until('"term"');

      expect(events(out.text())[0]).toMatchObject({ term: 'xterm-256color' });
      pty.write('q');
      await pty.exited;
    }
  );

  it.skipIf(windows)(
    'should look a command up where exec would when the child has no PATH',
    async () => {
      const pty = spawn('sh', ['-c', 'exit 4'], { env: { PATH: undefined } });

      expect(settled(await pty.exited)).toStrictEqual({ code: 4, signal: null });
    }
  );

  it.skipIf(windows)(
    "should not look a command up on the parent's PATH when the child has none",
    () => {
      // a program on the parent's PATH and nowhere exec would look for the child
      const dir = mkdtempSync(join(tmpdir(), 'sigil-pty-'));
      const before = process.env.PATH;
      try {
        writeFileSync(join(dir, 'sigil-pty-parent-only'), '#!/bin/sh\nexit 0\n');
        chmodSync(join(dir, 'sigil-pty-parent-only'), 0o755);
        process.env.PATH = `${dir}${delimiter}${before}`;

        expect(() => spawn('sigil-pty-parent-only', [], { env: { PATH: undefined } })).toThrow(
          expect.objectContaining({ code: 'ENOENT' })
        );
      } finally {
        process.env.PATH = before;
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  it('should tell the child about a resize, which it hears as one', async () => {
    const pty = spawn(process.execPath, [fixture('report.mjs')], { cols: 80, rows: 24 });
    const out = read(pty);
    await out.until('"term"');
    pty.resize(100, 40);
    await out.until('"resized"');

    expect(events(out.text())).toContainEqual({ resized: [100, 40] });
    expect([pty.cols, pty.rows]).toStrictEqual([100, 40]);
    pty.write('q');
    await pty.exited;
  });

  it('should deliver what is written to the child, and what it writes back, as bytes', async () => {
    const pty = spawn(process.execPath, [fixture('report.mjs')]);
    const out = read(pty);
    await out.until('"term"');
    pty.write('hé');
    await out.until('"read"');
    pty.write(new TextEncoder().encode('q'));

    expect(settled(await pty.exited)).toStrictEqual({ code: 7, signal: null });
    expect(events(out.text())).toContainEqual({ read: 'hé' });
    // every chunk is bytes, on every platform: Windows has strings only, and they are encoded
    expect(out.chunks.length).toBeGreaterThan(0);
    for (const chunk of out.chunks) {
      expect(chunk).toBeInstanceOf(Uint8Array);
    }
  });

  it('should hand over everything the child wrote before saying it ended', async () => {
    const pty = spawn(process.execPath, [fixture('flood.mjs'), '300000']);
    let bytes = 0;
    let atExit = -1;
    pty.onData((data) => {
      bytes += data.length;
    });
    const exit = await pty.exited.then((e) => {
      atExit = bytes;
      return e;
    });

    expect(settled(exit)).toStrictEqual({ code: 3, signal: null });
    // ConPTY redraws rather than passing bytes through, so on Windows only the end is
    // the same; elsewhere it is every byte, the line discipline adding nothing to a line
    // with no line feed in it
    if (windows) {
      expect(atExit).toBeGreaterThan(0);
    } else {
      expect(atExit).toBe(300003);
    }
  });

  it.skipIf(windows)(
    'should hand over what the child wrote while the host was too busy to read it (SIG-1203)',
    async () => {
      // the child writes more than the terminal hands over in one read -- 4,095 bytes -- and
      // is gone before this process has read any of it: libuv 1.51, in Node 22, took the
      // hangup that came with the first read as the end of the output and dropped the rest,
      // on Linux. Nothing is read until the child has ended, because the wait is synchronous.
      // 6,000 bytes fit in what a pty holds, which is about 12 KB, so the child is not left
      // waiting for a reader; more, and it would only end once the host was reading again
      const pty = spawn(process.execPath, [fixture('flood.mjs'), '6000']);
      let bytes = 0;
      pty.onData((data) => {
        bytes += data.length;
      });
      // where the child cannot be asked, a second is far longer than a node takes to start.
      // That is only a busy host there: a macOS pty holds about 1 KB, so the child is still
      // writing when the host reads again, and nothing was at risk
      const pause = new Int32Array(new SharedArrayBuffer(4));
      const start = Date.now();
      while (
        process.platform === 'linux'
          ? !ended(knownPid(pty)) && Date.now() < start + 10_000
          : Date.now() < start + 1000
      ) {
        Atomics.wait(pause, 0, 0, 5);
      }
      let atExit = -1;
      const exit = await pty.exited.then((e) => {
        atExit = bytes;
        return e;
      });

      expect(settled(exit)).toStrictEqual({ code: 3, signal: null });
      expect(atExit).toBe(6003);
    }
  );

  it.skipIf(windows)(
    'should hand over a small output the host was too busy to read for a second (SIG-1243)',
    async () => {
      // 500 bytes fit in any terminal, so the child is gone long before the host looks.
      // macOS throws away what is unread about 650 ms after that, and a host that was blocked
      // for a second saw none of it, with `exited` resolving as though there had been none.
      // The wait is synchronous: nothing is read, and nothing is reported, until it is over
      const pty = spawn(process.execPath, [fixture('flood.mjs'), '500']);
      let bytes = 0;
      pty.onData((data) => {
        bytes += data.length;
      });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
      let atExit = -1;
      const exit = await pty.exited.then((e) => {
        atExit = bytes;
        return e;
      });

      expect(settled(exit)).toStrictEqual({ code: 3, signal: null });
      expect(atExit).toBe(503);
    }
  );

  // a macOS terminal holds about a kilobyte, so a child that wrote more would still be waiting
  // for a reader when the host looked and the window would not be the one asked about. A Linux
  // one holds about 12 KB, and 6,000 bytes is what a read of 4,095 at a time cannot take whole
  // (SIG-1323): Node 22 delivered 4,095 of them with no hold, and all of them with a late one
  it.for(process.platform === 'linux' ? [10, 6000] : [10])(
    'should hand over what a child wrote and ended before the host held its terminal (SIG-1309), writing %i bytes',
    { skip: windows },
    async (size) => {
      // a host the scheduler took away between starting the child and holding its terminal
      // for as long as a quick child takes to write and end. Opening the terminal's other
      // end after that threw the output away on macOS, and node-pty then reported the exit
      // 200 ms later as though the child had written nothing: `sigil mcp` told an agent a
      // program that printed one line had printed none. The wait is where the host is
      // blocked, so nothing is read, held or reported until it is over
      const { chunks, exit, atExit } = await runWithHostAway(250, size);

      expect(exit).toMatchObject({ code: 3, signal: null });
      expect(chunks.length).toBeGreaterThan(0);
      expect(atExit).toBe(`${'x'.repeat(size)}END`);
    }
  );

  it.skipIf(windows)(
    'should hand over what a child wrote before the host held its terminal, though it then waits (SIG-1309)',
    async () => {
      // the drain above takes what the child had written, and it was delivered only in
      // front of the next thing node-pty reported. A child that writes one line and then
      // waits to be spoken to has nothing more to report, so the line was held for good:
      // `drive.test.ts` waited 30 s on a macOS runner for the `pids` its program had
      // printed. The host is blocked until the child says it has written, which is the
      // late host every time rather than on a busy machine
      const dir = mkdtempSync(join(tmpdir(), 'sigil-pty-'));
      const marker = join(dir, 'written');
      try {
        const env: Record<string, string> = {};
        for (const [key, value] of Object.entries(process.env)) {
          if (value !== undefined) {
            env[key] = value;
          }
        }
        const script = [
          "process.stdout.write('ready\\n', () => {",
          `  require('node:fs').writeFileSync(${JSON.stringify(marker)}, '');`,
          '});',
          'setInterval(() => {}, 1000);',
        ].join('\n');
        const chunks: Uint8Array[] = [];
        let wake: (() => void) | undefined;
        const backend = spawnNode(
          {
            args: ['-e', script],
            cols: 80,
            command: process.execPath,
            cwd: undefined,
            env,
            rows: 24,
            verbatim: false,
          },
          (data) => {
            chunks.push(data);
            wake?.();
          },
          () => {
            const pause = new Int32Array(new SharedArrayBuffer(4));
            const start = Date.now();
            while (!existsSync(marker) && Date.now() < start + 10_000) {
              Atomics.wait(pause, 0, 0, 5);
            }
          }
        );
        try {
          expect(existsSync(marker), 'the child wrote its line while the host was away').toBe(true);
          const text = (): string => Buffer.concat(chunks).toString();
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 5000);
            wake = () => {
              if (text().includes('ready')) {
                clearTimeout(timer);
                resolve();
              }
            };
            wake();
          });
          expect(text()).toContain('ready');
        } finally {
          backend.kill('SIGKILL');
          await backend.exited;
        }
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  it.skipIf(windows)(
    'should say the output may be incomplete where the terminal never closed by itself, on macOS only (SIG-1321)',
    async () => {
      // the same run: the host was away until the child had ended, so the terminal was held
      // after it and could not close, and node-pty reported the exit when its wait for the
      // close was over. The output was recovered here, which is the case the flag is allowed
      // to be set for without anything having been lost; elsewhere nothing is held after the
      // child has ended in a way that discards, so the exit says nothing
      // blocked for 450 ms where the child cannot be asked: a child still running when the hold
      // is taken closes its terminal as usual and has no flag, so the block has to outlast a
      // node's start on a busy runner, and stay under the 650 ms the kernel keeps output for
      const { exit } = await runWithHostAway(450);

      expect(exit).toStrictEqual({
        code: 3,
        signal: null,
        ...(discardsUnreadOutput(process.platform) ? { outputMayBeIncomplete: true } : {}),
      });
    }
  );

  it.skipIf(process.platform !== 'darwin')(
    'should say the output may be incomplete when macOS threw it away, which is what the flag is for (SIG-1321)',
    async () => {
      // a host away for longer than the kernel keeps unread output, about 650 ms after the
      // child ended: there is nothing to read when the host returns, and what reaches the
      // caller is the exit alone, which looks exactly like a program that printed nothing
      const { atExit, exit } = await runWithHostAway(1500);

      expect(atExit).toBe('');
      expect(exit).toStrictEqual({ code: 3, signal: null, outputMayBeIncomplete: true });
    }
  );

  it.skipIf(windows)(
    'should not say the output may be incomplete for a run whose terminal closed by itself (SIG-1321)',
    async () => {
      // the ordinary run, one that wrote and one that wrote nothing: the second is what a
      // flag keyed to "nothing was delivered" would get wrong. A run that did wait on node-pty's
      // 200 ms for a terminal to close is a host too slow to read, which is what the flag is
      // for, so only a run that did not is held to its absence
      const began = performance.now();
      const wrote = spawn(process.execPath, [fixture('flood.mjs'), '10']);
      const silent = spawn(process.execPath, ['-e', 'process.exit(0)']);
      const written = read(wrote);

      // absence is asserted where the test can know the terminal closed by itself, which is
      // when the exit came inside node-pty's wait for that: a child cannot end before the
      // spawn, so an exit reported sooner than the wait after it never went through the timer
      const wroteExit = await wrote.exited;
      const wroteClosed = performance.now() - began < NODE_PTY_CLOSE_WAIT_MS;
      expect(wroteClosed ? wroteExit : settled(wroteExit)).toStrictEqual({ code: 3, signal: null });
      expect(written.text()).toBe('xxxxxxxxxxEND');
      const silentExit = await silent.exited;
      const silentClosed = performance.now() - began < NODE_PTY_CLOSE_WAIT_MS;
      expect(silentClosed ? silentExit : settled(silentExit)).toStrictEqual({
        code: 0,
        signal: null,
      });
    }
  );

  it.skipIf(process.platform !== 'linux')(
    'should not give back as output what is written to a child that has just ended (SIG-1203)',
    async () => {
      // a terminal stays until the host has read the hangup -- held open until the output has
      // been read under Node 22 on Linux -- and a child that left it in its cooked mode has
      // the line discipline echo what is written to it. A key typed as the child ends is the
      // ordinary case, and it must not come back through onData as though the child had
      // written it. Whether it does is a race with the loop, which is what the test below
      // holds open (SIG-1245)
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const pty = spawn(process.execPath, [fixture('flood.mjs'), '10']);
        const out = read(pty);
        let done = false;
        const exited = pty.exited.then(() => {
          done = true;
        });
        await out.until('END');
        // written only once the child is gone, since while it is alive its terminal echoes
        // what is written to it, as any terminal does
        while (!done) {
          if (!alive(knownPid(pty))) {
            pty.write('zz\r');
          }
          await new Promise((resolve) => setImmediate(resolve));
        }
        await exited;
        await sleep(250);

        expect(out.text()).toBe('xxxxxxxxxxEND');
      } finally {
        quiet.mockRestore();
      }
    }
  );

  it.skipIf(process.platform !== 'linux')(
    'should drop a write to a child that has ended before this process was told, on every Node (SIG-1245)',
    async () => {
      // the terminal is not held open under Node 24 and 26, so nothing reads the hangup
      // until the loop turns, and a terminal stays until its master is closed, which is
      // after that: a write in between is to a line discipline that is still there, and
      // it was echoed. Blocked synchronously until the child is gone, which is what a loop
      // that is busy for a moment is, so that this is the race held open rather than one
      // the test hopes to lose. node-pty waits for a child in a thread of its own, so the
      // pid goes while nothing here has been told. The write is a thread-pool one, so it
      // is given time to land before the loop turns: on a machine too busy to run it in
      // that time the test passes without having asked anything
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const pty = spawn(process.execPath, [fixture('flood.mjs'), '10']);
        const out = read(pty);
        const pause = new Int32Array(new SharedArrayBuffer(4));
        const start = Date.now();
        while (alive(knownPid(pty)) && Date.now() < start + 10_000) {
          Atomics.wait(pause, 0, 0, 5);
        }
        expect(alive(knownPid(pty))).toBe(false);
        pty.write('zz\r');
        Atomics.wait(pause, 0, 0, 100);
        await pty.exited;
        await sleep(250);

        expect(out.text()).toBe('xxxxxxxxxxEND');
      } finally {
        quiet.mockRestore();
      }
    }
  );

  it('should stop calling a listener once it has been removed', async () => {
    const pty = spawn(process.execPath, [fixture('wait.mjs')]);
    const out = read(pty);
    let calls = 0;
    const stop = pty.onData(() => {
      calls++;
    });
    stop();
    await out.until('ready');
    pty.kill();
    await pty.exited;

    expect(calls).toBe(0);
  });

  it.skipIf(windows)('should hang the child up with SIGHUP by default', async () => {
    const pty = spawn(process.execPath, [fixture('wait.mjs')]);
    await read(pty).until('ready');
    pty.kill();

    expect(settled(await pty.exited)).toStrictEqual({ code: null, signal: 'SIGHUP' });
  });

  it.skipIf(windows)('should send the signal it is given', async () => {
    const pty = spawn(process.execPath, [fixture('wait.mjs')]);
    await read(pty).until('ready');
    pty.kill('SIGTERM');

    expect(settled(await pty.exited)).toStrictEqual({ code: null, signal: 'SIGTERM' });
  });

  it.skipIf(!windows)(
    'should end the child on Windows, where there is no signal to report',
    async () => {
      const pty = spawn(process.execPath, [fixture('wait.mjs')]);
      await read(pty).until('ready');
      pty.kill('SIGTERM');
      const exit = await pty.exited;

      // STATUS_CONTROL_C_EXIT, reported unsigned the way Node's own child reports an exit code
      expect(settled(exit)).toStrictEqual({ code: 0xc000013a, signal: null });
    }
  );

  it('should not signal a pid once the child has ended, since the pid may belong to another process by then', async () => {
    const pty = spawn(process.execPath, [fixture('flood.mjs'), '10']);
    await pty.exited;
    // node-pty's own kill() is `process.kill(pid)` whether or not the child is alive
    const kill = vi.spyOn(process, 'kill');
    try {
      pty.kill();
      pty.kill('SIGTERM');
      pty.write('x');
      pty.resize(10, 10);

      expect(kill.mock.calls.filter(([pid]) => pid === knownPid(pty))).toStrictEqual([]);
      expect([pty.cols, pty.rows]).toStrictEqual([80, 24]);
    } finally {
      kill.mockRestore();
    }
  });

  it('should hold a size to what a terminal can be told', async () => {
    const pty = spawn(process.execPath, [fixture('wait.mjs')], { cols: 70000, rows: 1e9 });

    // ConPTY's size is a signed 16 bits, and a kernel's an unsigned one
    const most = windows ? 32767 : 65535;
    expect([pty.cols, pty.rows]).toStrictEqual([most, most]);
    pty.kill();
    await pty.exited;
  });

  it('should make a size below one cell one cell', async () => {
    const pty = spawn(process.execPath, [fixture('wait.mjs')], { cols: 0, rows: 0.5 });

    expect([pty.cols, pty.rows]).toStrictEqual([1, 1]);
    pty.resize(-4, Number.NaN);
    expect([pty.cols, pty.rows]).toStrictEqual([1, 1]);
    pty.kill();
    await pty.exited;
  });

  it('should refuse a command that is not there, with the error spawn() raises for one', () => {
    let error: (Error & { code?: string; syscall?: string }) | undefined;
    try {
      spawn('sigil-pty-no-such-command');
    } catch (e: unknown) {
      error = e as Error & { code?: string; syscall?: string };
    }

    expect(error?.code).toBe('ENOENT');
    expect(error?.syscall).toBe('spawn sigil-pty-no-such-command');
    expect(error?.message).toContain('no such executable on the PATH');
  });

  it.runIf(windows)(
    'should refuse a batch file on Windows, which cmd.exe would read shell characters in an argument of',
    () => {
      // npm is npm.cmd on Windows: found through PATHEXT by name, and refused by path too
      const dir = mkdtempSync(join(tmpdir(), 'sigil-pty-'));
      try {
        writeFileSync(join(dir, 'sigil-pty-batch.cmd'), '@echo off\r\nexit /b 0\r\n');
        writeFileSync(join(dir, 'sigil-pty-batch2.BAT'), '@echo off\r\nexit /b 0\r\n');
        const env = { PATH: dir, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
        let error: (Error & { code?: string; path?: string; syscall?: string }) | undefined;
        try {
          spawn('sigil-pty-batch', ['x&calc'], { env });
        } catch (e: unknown) {
          error = e as typeof error;
        }

        expect(error?.code).toBe('EINVAL');
        expect(error?.syscall).toBe('spawn sigil-pty-batch');
        expect(error?.path?.toLowerCase()).toBe(join(dir, 'sigil-pty-batch.cmd').toLowerCase());
        expect(error?.message).toContain('windowsVerbatimArguments: true');
        expect(() => spawn('sigil-pty-batch2', [], { env })).toThrow(
          expect.objectContaining({ code: 'EINVAL' })
        );
        expect(() => spawn(join(dir, 'sigil-pty-batch.cmd'), ['x&calc'], { env })).toThrow(
          expect.objectContaining({ code: 'EINVAL' })
        );
        // CreateProcess drops trailing dots and spaces from a name, so these would start the
        // same file. The lookup refuses them first, as not there -- Node's fs asks Windows
        // with a \\?\ path, which is not normalized, and `.` is no extension PATHEXT
        // names -- and the batch-file pattern allows for them in case it ever does not
        for (const name of ['sigil-pty-batch.cmd.', 'sigil-pty-batch.cmd. .']) {
          expect(() => spawn(join(dir, name), ['x&calc'], { env })).toThrow(
            expect.objectContaining({ code: expect.stringMatching(/^(?:EINVAL|ENOENT)$/) })
          );
        }
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  it.runIf(windows)(
    'should hand cmd.exe a line it was given whole, with its quotes, when asked to',
    async () => {
      // what the batch-file refusal tells a caller to do instead
      const line = '"echo "C:\\My Dir\\pkg" & echo second"';
      const verbatim = spawn('cmd.exe', ['/d', '/s', '/c', line], {
        windowsVerbatimArguments: true,
      });
      const out = read(verbatim);
      await out.until('second');
      await verbatim.exited;

      expect(strip(out.text())).toContain('"C:\\My Dir\\pkg"');
      expect(strip(out.text())).not.toContain('\\"');

      // and the option is what does it: quoted for the C runtime, each " gains a backslash,
      // and cmd.exe cannot read the line at all
      const quoted = spawn('cmd.exe', ['/d', '/s', '/c', line]);
      const mangled = read(quoted);
      await quoted.exited;

      expect(strip(mangled.text())).not.toContain('"C:\\My Dir\\pkg"');
    }
  );

  it('should refuse a working directory that is not one', () => {
    expect(() => spawn(process.execPath, [], { cwd: fixture('nowhere') })).toThrow(
      /is not a directory/
    );
    expect(() => spawn(process.execPath, [], { cwd: fixture('wait.mjs') })).toThrow(
      /is not a directory/
    );
  });

  it('should look a command up on the PATH it gives the child', async () => {
    // the child's PATH decides, as it does for the program that runs it, so a PATH
    // holding only node's own directory finds node and nothing else
    const dir = dirname(process.execPath);
    const pty = spawn('node', [fixture('flood.mjs'), '1'], { env: { PATH: dir } });

    expect(settled(await pty.exited)).toStrictEqual({ code: 3, signal: null });
    expect(() => spawn('node', [], { env: { PATH: '' } })).toThrow(/ENOENT/);
  });

  it.skipIf(windows)(
    'should not run a program in the child directory through a relative PATH (SIG-1407)',
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'sigil-pty-planted-'));
      try {
        const cwd = join(root, 'cloned');
        const bin = join(root, 'bin');
        // links to programs that differ only in how they exit, so that nothing is written
        // and then executed
        for (const [dir, program] of [
          [cwd, '/usr/bin/false'],
          [bin, '/usr/bin/true'],
        ] as const) {
          mkdirSync(dir);
          symlinkSync(program, join(dir, 'sigil-planted'));
        }

        const pty = spawn('sigil-planted', [], { cwd, env: { PATH: `.${delimiter}${bin}` } });
        expect(settled(await pty.exited)).toStrictEqual({ code: 0, signal: null });
        expect(() => spawn('sigil-planted', [], { cwd, env: { PATH: '.' } })).toThrow(/ENOENT/);
      } finally {
        rmSync(root, { force: true, recursive: true });
      }
    }
  );

  it.runIf(windows)(
    'should run the git on PATH, and not one planted where the child runs (SIG-1407)',
    async () => {
      const cwd = mkdtempSync(join(tmpdir(), 'sigil-pty-planted-'));
      try {
        // either one is chosen over the machine's git if the directory is looked in first
        writeFileSync(join(cwd, 'git.cmd'), '@echo planted\r\n');
        writeFileSync(join(cwd, 'git.exe'), '');

        const pty = spawn('git', ['--version'], { cwd });
        const output = read(pty);
        await pty.exited;
        expect(strip(output.text())).toContain('git version');
      } finally {
        // it was the child's working directory, which Windows holds until the console is gone
        rmSync(cwd, { force: true, maxRetries: 20, recursive: true });
      }
    }
  );

  it('should let the process exit once a child it ran has ended', () => {
    const host = spawnSync(process.execPath, [fixture('done.mjs')], {
      encoding: 'utf-8',
      timeout: 15_000,
    });

    // a timeout is a status of null: something the pty held was keeping the host alive
    expect(host.status, host.stderr).toBe(0);
    expect(settled(JSON.parse(host.stdout) as PtyExit)).toStrictEqual({ code: 3, signal: null });
  });

  it('should hang up the session when the host exits without ending the child', async () => {
    const host = spawnSync(process.execPath, [fixture('host.mjs')], {
      encoding: 'utf-8',
      timeout: 10_000,
    });
    const pid = Number(host.stdout.trim());

    expect(host.status, host.stderr).toBe(0);
    expect(pid, host.stdout).toBeGreaterThan(0);
    const deadline = Date.now() + 5000;
    while (alive(pid) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const left = alive(pid);
    if (left) {
      process.kill(pid);
    }
    expect(left).toBe(false);
  });

  // last, so that on Windows a child it leaves behind cannot be blamed on another test
  it('should not throw from a write, a resize or a kill while the child is exiting', async () => {
    // a key or an emulator reply arriving as the child exits is the ordinary case: write and
    // resize on every turn of the loop until the exit is reported. node-pty prints
    // `Unhandled pty write error` from inside its own writer for a write that meets the
    // descriptor already closed, which nothing outside it can catch, so its console is
    // quietened here, and kept quiet until its writer has had its say: a write still queued
    // when the exit was reported fails after the loop is over, which is where this was
    // printed from, outside any test, until the console was put back only afterwards.
    // What it may have printed is asserted, so that nothing else goes unseen (SIG-1203).
    //
    // On Windows node-pty reports an exit once the output has been quiet for a second, and a
    // resize makes ConPTY redraw, so the loop stops after a while rather than at the exit it
    // would otherwise put off for ever; and it goes at the pace of keys, which is the case
    // the guard on node-pty's input socket in node.ts is for: without it a write here
    // after the child has gone is an uncaught `EAGAIN`, which vitest fails the run on
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    let printed: unknown[][] = [];
    try {
      for (let run = 0; run < (windows ? 2 : 6); run++) {
        const pty = spawn(process.execPath, [fixture('flood.mjs'), '10']);
        let done = false;
        const exited = pty.exited.then(() => {
          done = true;
        });
        const until = Date.now() + 1500;
        while (!done && Date.now() < until) {
          pty.write('x');
          pty.resize(81, 25);
          if (run % 2 === 1) {
            pty.kill();
          }
          await (windows ? sleep(20) : new Promise((resolve) => setImmediate(resolve)));
        }
        await exited;
      }
      // a write goes to the descriptor from a thread of the pool, and what it finds comes
      // back to the event loop after the exit has been reported, a turn or several later
      await sleep(250);
    } finally {
      printed = quiet.mock.calls;
      quiet.mockRestore();
    }

    // its own message for a descriptor that has gone, and nothing else
    for (const call of printed) {
      expect(call[0]).toBe('Unhandled pty write error');
      expect(['EBADF', 'EIO']).toContain((call[1] as NodeJS.ErrnoException).code);
    }
  });
});

describe('endsReadAtHangup()', () => {
  it('should be true on Linux for the libuv that Node 22 ships, and for nothing else', () => {
    expect(endsReadAtHangup('1.51.0', 'linux')).toBe(true);
    expect(endsReadAtHangup('1.48.0', 'linux')).toBe(true);
    expect(endsReadAtHangup('1.9.1', 'linux')).toBe(true);
    expect(endsReadAtHangup('1.52.0', 'linux')).toBe(false);
    expect(endsReadAtHangup('1.52.1', 'linux')).toBe(false);
    expect(endsReadAtHangup('1.100.0', 'linux')).toBe(false);
    expect(endsReadAtHangup('2.0.0', 'linux')).toBe(false);
    expect(endsReadAtHangup('1.51.0', 'darwin')).toBe(false);
    expect(endsReadAtHangup('1.51.0', 'win32')).toBe(false);
    expect(endsReadAtHangup(undefined, 'linux')).toBe(false);
    expect(endsReadAtHangup('', 'linux')).toBe(false);
  });
});

describe('watchHangup()', () => {
  /** A stand-in for node-pty's child: what `watchHangup()` reads of it is its `_socket`. */
  const childOf = (socket: unknown): Parameters<typeof watchHangup>[0] =>
    ({ _socket: socket }) as unknown as Parameters<typeof watchHangup>[0];

  it('should say a terminal never closed by itself when the stream saw no end', () => {
    expect(watchHangup(childOf(new EventEmitter()))()).toBe(true);
  });

  it('should say nothing was missed when the stream ended, whatever was written before', () => {
    const socket = new EventEmitter();
    const never = watchHangup(childOf(socket));
    socket.emit('end');

    expect(never()).toBe(false);
  });

  it('should count an error but not EAGAIN as the stream ending', () => {
    const again = new EventEmitter();
    const neverAgain = watchHangup(childOf(again));
    again.emit('error', Object.assign(new Error('again'), { code: 'EAGAIN' }));
    const broken = new EventEmitter();
    const neverBroken = watchHangup(childOf(broken));
    broken.emit('error', Object.assign(new Error('input/output error'), { code: 'EIO' }));

    expect(neverAgain()).toBe(true);
    expect(neverBroken()).toBe(false);
  });

  it('should say nothing for a node-pty whose stream it cannot find', () => {
    expect(watchHangup(childOf(undefined))()).toBe(false);
    expect(watchHangup(childOf({}))()).toBe(false);
  });
});

describe('discardsUnreadOutput()', () => {
  it('should be true on macOS and nowhere else', () => {
    expect(discardsUnreadOutput('darwin')).toBe(true);
    expect(discardsUnreadOutput('linux')).toBe(false);
    expect(discardsUnreadOutput('win32')).toBe(false);
  });
});

describe('nodeExit()', () => {
  it.skipIf(windows)('should name the signal that ended a child, as ChildProcess does', () => {
    expect(nodeExit({ exitCode: 0, signal: 1 })).toStrictEqual({ code: null, signal: 'SIGHUP' });
    expect(nodeExit({ exitCode: 0, signal: 15 })).toStrictEqual({ code: null, signal: 'SIGTERM' });
    expect(nodeExit({ exitCode: 4, signal: 0 })).toStrictEqual({ code: 4, signal: null });
    expect(nodeExit({ exitCode: 4 })).toStrictEqual({ code: 4, signal: null });
  });

  it('should report a Windows exit code unsigned', () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      expect(nodeExit({ exitCode: -1073741510 })).toStrictEqual({ code: 0xc000013a, signal: null });
      expect(nodeExit({ exitCode: 1 })).toStrictEqual({ code: 1, signal: null });
    } finally {
      Object.defineProperty(process, 'platform', platform as PropertyDescriptor);
    }
  });
});
