import { createEmulator, type Emulator } from '../../src/vt/emulator.js';
import { type EmulatorChild, spawnInEmulator } from '../../src/vt/spawn.js';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A program run into an emulator over pipes: what it sees, what reaches the
 * screen, and what reaches it. The children are `node -e` scripts, which is the
 * one program every platform the suite runs on has.
 */

const running: EmulatorChild[] = [];

afterEach(() => {
  for (const child of running.splice(0)) {
    child.kill();
  }
});

/** Runs a script to the end and hands back the screen it left. */
async function run(
  script: string,
  options: { cols?: number; rows?: number } = {}
): Promise<{ code: number | null; vt: Emulator }> {
  const vt = createEmulator({ cols: options.cols ?? 40, rows: options.rows ?? 6 });
  const child = spawnInEmulator(vt, process.execPath, ['-e', script]);
  running.push(child);
  const { code } = await child.exited;
  return { code, vt };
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
    running.push(child);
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
    running.push(child);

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

  it('should report the exit code', async () => {
    expect((await run(`process.exit(3)`)).code).toBe(3);
  });

  it.skipIf(process.platform === 'win32')('should end the child with SIGHUP', async () => {
    const vt = createEmulator();
    const child = spawnInEmulator(vt, process.execPath, ['-e', `setInterval(() => {}, 1000)`]);
    running.push(child);
    child.kill();

    expect(await child.exited).toEqual({ code: null, signal: 'SIGHUP' });
  });

  it('should say on the screen when the program could not be started', async () => {
    const vt = createEmulator({ cols: 60, rows: 4 });
    const child = spawnInEmulator(vt, 'sigil-no-such-program-for-vt');
    running.push(child);
    const exit = await child.exited;

    expect(exit.signal).toBeNull();
    expect(vt.text().join('\n')).toContain('ENOENT');
  });

  it('should take a write to a child that has gone without throwing', async () => {
    const vt = createEmulator();
    const child = spawnInEmulator(vt, process.execPath, ['-e', '0']);
    running.push(child);
    await child.exited;

    expect(() => child.write('late')).not.toThrow();
    expect(() => child.resize(10, 10)).not.toThrow();
    expect(() => child.kill()).not.toThrow();
  });
});
