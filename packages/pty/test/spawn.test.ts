import { spawn } from '../src/index.js';
import { nodeExit } from '../src/node.js';
import { events, fixture, read } from './helpers.js';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';

const windows = process.platform === 'win32';

/** Whether a process is still running, asked the way that works on every platform. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: unknown) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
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
    expect(await pty.exited).toStrictEqual({ code: 7, signal: null });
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

    expect(await pty.exited).toStrictEqual({ code: 7, signal: null });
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

    expect(exit).toStrictEqual({ code: 3, signal: null });
    // ConPTY redraws rather than passing bytes through, so on Windows only the end is
    // the same; elsewhere it is every byte, the line discipline adding nothing to a line
    // with no line feed in it
    if (windows) {
      expect(atExit).toBeGreaterThan(0);
    } else {
      expect(atExit).toBe(300003);
    }
  });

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

    expect(await pty.exited).toStrictEqual({ code: null, signal: 'SIGHUP' });
  });

  it.skipIf(windows)('should send the signal it is given', async () => {
    const pty = spawn(process.execPath, [fixture('wait.mjs')]);
    await read(pty).until('ready');
    pty.kill('SIGTERM');

    expect(await pty.exited).toStrictEqual({ code: null, signal: 'SIGTERM' });
  });

  it.skipIf(!windows)(
    'should end the child on Windows, where there is no signal to report',
    async () => {
      const pty = spawn(process.execPath, [fixture('wait.mjs')]);
      await read(pty).until('ready');
      pty.kill('SIGTERM');
      const exit = await pty.exited;

      // STATUS_CONTROL_C_EXIT, reported unsigned the way Node's own child reports an exit code
      expect(exit).toStrictEqual({ code: 0xc000013a, signal: null });
    }
  );

  it('should ignore a write, a resize and a kill once the child has ended', async () => {
    const pty = spawn(process.execPath, [fixture('flood.mjs'), '10']);
    await pty.exited;

    expect(() => {
      pty.write('x');
      pty.resize(10, 10);
      pty.kill();
    }).not.toThrow();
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
    const pty = spawn('node', [fixture('flood.mjs'), '1'], { env: { PATH: dir, Path: undefined } });

    expect(await pty.exited).toStrictEqual({ code: 3, signal: null });
    expect(() => spawn('node', [], { env: { PATH: '', Path: undefined } })).toThrow(/ENOENT/);
  });

  it('should hang up the session when the host exits without ending the child', async () => {
    const host = spawnSync(process.execPath, [fixture('host.mjs')], {
      encoding: 'utf-8',
      timeout: 10_000,
    });
    const pid = Number(host.stdout.trim());

    expect(host.status, host.stderr).toBe(0);
    expect(pid).toBeGreaterThan(0);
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
