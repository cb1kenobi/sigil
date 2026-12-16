import { createEmulator } from '../../src/vt/emulator.js';
import { type EmulatorChild, spawnInEmulator } from '../../src/vt/spawn.js';
import { HOLDS_PIPES } from './grandchild.js';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A host whose event loop is held after a child has exited, with a grandchild writing
 * into the pipes meanwhile (SIG-1065, SIG-1072).
 *
 * It is a module of its own because two runtimes run it: `spawn.test.ts` imports it under
 * Node, and `bun-stall-host.ts` imports it under Bun, so one definition of the scenario is
 * what both of them measure. It needs nothing but what `spawnInEmulator()` itself does.
 */

/**
 * What the scenario reports once the exit has been reported.
 */
export interface StallResult {
  /** The child, for the caller to end and to wait for. */
  child: EmulatorChild;
  /** The first row of the screen when `exited` resolved. */
  text: string;
}

/**
 * Spawns a parent that starts a grandchild and leaves, holds the host until the grandchild
 * has written, and then holds it for `stallMs` more.
 *
 * The stall is made as SIG-1055 found it, with `Atomics.wait` in an `exit` listener, and it
 * is made to cover the write: the grandchild waits for the host to say it is stalled,
 * writes, and says so through a file, and the host does not return until it has. The
 * listener is registered after the one that starts the grace, so the grace is running when
 * the stall begins.
 *
 * @param options - `execPath`, the node to run the children with (a Bun host has no node
 *   of its own to name); `dir`, an empty directory the three files are written into; and
 *   `stallMs`, how long the host is held after the write; and `stderr`, what the grandchild also
 *   writes to the other pipe (SIG-1079).
 * @param onSpawn - Called with the child before the stall, which is when a test registers
 *   it to be ended: the stall does not return until the listener does.
 * @returns The child and the screen's first row at the moment the exit was reported.
 */
export async function stallScenario(
  options: { execPath: string; dir: string; stallMs: number; stderr?: string },
  onSpawn: (child: EmulatorChild) => void = () => {}
): Promise<StallResult> {
  const { execPath, dir, stallMs, stderr } = options;
  const started = join(dir, 'started');
  const wrote = join(dir, 'wrote');
  const ready = join(dir, 'ready');
  const vt = createEmulator({ cols: 40, rows: 6 });
  const grandchild = `const fs = require('node:fs');
     fs.writeFileSync(${JSON.stringify(ready)}, '');
     const poll = setInterval(() => {
       if (!fs.existsSync(${JSON.stringify(started)})) return;
       clearInterval(poll);
       fs.writeSync(1, 'tail');
       ${stderr === undefined ? '' : `fs.writeSync(2, ${JSON.stringify(stderr)});`}
       fs.writeFileSync(${JSON.stringify(wrote)}, '');
       setTimeout(() => {}, ${stallMs + 4000});
     }, 5);`;
  const child = spawnInEmulator(vt, execPath, [
    '-e',
    `require('node:child_process').spawn(${JSON.stringify(execPath)}, ['-e', ${JSON.stringify(grandchild)}], { ${HOLDS_PIPES}stdio: 'inherit' }).unref();
     const wait = setInterval(() => { if (require('node:fs').existsSync(${JSON.stringify(ready)})) { clearInterval(wait); } }, 5);`,
  ]);
  onSpawn(child);
  child.process.once('exit', () => {
    writeFileSync(started, '');
    const giveUp = performance.now() + 5000;
    while (!existsSync(wrote) && performance.now() < giveUp) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, stallMs);
  });
  await child.exited;

  return { child, text: vt.text()[0] ?? '' };
}
