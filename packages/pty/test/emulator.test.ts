import { spawnInEmulator } from '../src/index.js';
import type { PtyOptions, SpawnInEmulatorOptions } from '../src/index.js';
import { fixture, settled } from './helpers.js';
import { strip } from '@ttylabs/sigil/ansi';
import { createEmulator } from '@ttylabs/sigil/vt';
import { describe, expect, expectTypeOf, it } from 'vitest';

/** Waits until the emulator's screen holds `words`. */
async function until(screen: () => string, words: string, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!screen().includes(words)) {
    if (Date.now() > deadline) {
      throw new Error(`Never drew ${JSON.stringify(words)}: ${JSON.stringify(screen())}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('spawnInEmulator()', () => {
  it("should take every option spawn() does but the size, which is the emulator's", () => {
    // an option added to spawn() and not here is one a TerminalView app cannot use
    expectTypeOf<keyof SpawnInEmulatorOptions>().toEqualTypeOf<
      Exclude<keyof PtyOptions, 'cols' | 'rows'> | 'onError'
    >();
  });

  it("should hand onError what a listener threw and go on drawing the child's output (SIG-1518)", async () => {
    const vt = createEmulator({ cols: 40, rows: 8 });
    const stop = vt.on('change', () => {
      throw new Error('boom');
    });
    const errors: unknown[] = [];
    const child = spawnInEmulator(
      vt,
      process.execPath,
      [
        '-e',
        "process.stdout.write('one\\r\\n'); setTimeout(() => process.stdout.write('two'), 200)",
      ],
      { onError: (error) => errors.push(error) }
    );
    await child.exited;
    stop();

    expect(strip(vt.text().join('\n'))).toContain('two');
    expect(errors.length).toBeGreaterThan(1);
    expect(errors[0]).toMatchObject({ message: 'boom' });
  });

  it('should say COLORTERM is truecolor unless the caller removes it, under any spelling of it', async () => {
    const colorterm = async (env?: Record<string, string | undefined>): Promise<unknown> => {
      const vt = createEmulator({ cols: 60, rows: 4 });
      const child = spawnInEmulator(vt, process.execPath, [fixture('colorterm.mjs')], { env });
      await child.exited;
      return /"colorterm":("[^"]*"|null)/.exec(vt.text().join(''))?.[1];
    };

    expect(await colorterm()).toBe('"truecolor"');
    expect(await colorterm({ COLORTERM: '24bit' })).toBe('"24bit"');
    expect(await colorterm({ COLORTERM: undefined })).toBe('null');
    // Windows reads a variable's name without its case, so this is the same removal there
    // and a different variable elsewhere
    expect(await colorterm({ colorterm: undefined })).toBe(
      process.platform === 'win32' ? 'null' : '"truecolor"'
    );
  });

  it.runIf(process.platform === 'win32')(
    'should hand cmd.exe a line it was given whole when asked to, as spawn() does',
    async () => {
      // what spawn()'s batch-file refusal tells a caller to do, through a TerminalView's way in
      const vt = createEmulator({ cols: 60, rows: 8 });
      const child = spawnInEmulator(
        vt,
        'cmd.exe',
        ['/d', '/s', '/c', '"echo "C:\\My Dir\\pkg" & echo second"'],
        { windowsVerbatimArguments: true }
      );
      await child.exited;
      const screen = strip(vt.text().join('\n'));

      expect(screen).toContain('"C:\\My Dir\\pkg"');
      expect(screen).toContain('second');
    }
  );

  it('should draw what the child drew, answer what it asks the terminal, and keep a split character whole', async () => {
    const vt = createEmulator({ cols: 40, rows: 8 });
    const child = spawnInEmulator(vt, process.execPath, [fixture('draw.mjs')]);
    const screen = (): string =>
      vt
        .text()
        .map((line) => line.trimEnd())
        .join('\n');
    await until(screen, 'progress 100%');

    const lines = vt.text().map((line) => line.trimEnd());
    // the emulator's own reply to the cursor position query, written back to the child
    expect(lines[0]).toBe('answered "\\u001b[1;1R"');
    expect(lines[1]).toBe('café');
    // redrawn in place, so only what was drawn last is there
    expect(lines[2]).toBe('progress 100%');
    child.write('x');
    expect(settled(await child.exited)).toStrictEqual({ code: 0, signal: null });
  });

  it('should start the terminal at the emulator size, and resize it', async () => {
    const vt = createEmulator({ cols: 60, rows: 12 });
    const child = spawnInEmulator(vt, process.execPath, [fixture('report.mjs')]);
    const screen = (): string => vt.text().join('\n');
    await until(screen, '"term"');

    expect(screen()).toContain('"rows":12,"cols":60');
    expect(screen()).toContain('"colorterm":"truecolor"');
    expect([child.pty.cols, child.pty.rows]).toStrictEqual([60, 12]);
    vt.resize(70, 12);
    child.resize(70, 12);
    await until(screen, '"resized":[70,12]');
    child.write('q');
    expect(settled(await child.exited)).toStrictEqual({ code: 7, signal: null });
  });

  it('should let the caller override the environment it adds', async () => {
    const vt = createEmulator({ cols: 120, rows: 6 });
    const child = spawnInEmulator(vt, process.execPath, [fixture('report.mjs')], {
      env: { COLORTERM: undefined },
    });
    await until(() => vt.text().join('\n'), '"term"');

    expect(vt.text().join('\n')).toContain('"colorterm":null');
    child.kill();
    await child.exited;
  });

  it('should stop answering for the child once it has ended', async () => {
    const vt = createEmulator({ cols: 40, rows: 4 });
    const child = spawnInEmulator(vt, process.execPath, [fixture('flood.mjs'), '5']);
    await child.exited;
    const writes: unknown[] = [];
    const original = child.pty.write;
    child.pty.write = (data) => {
      writes.push(data);
      original(data);
    };
    // a device attributes query, which the emulator answers with a reply
    vt.write('\x1b[c');

    expect(writes).toStrictEqual([]);
  });
});
