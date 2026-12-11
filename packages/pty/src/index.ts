/**
 * `@ttylabs/pty`: a pseudo-terminal for a child process, under Node and under Bun.
 *
 * `@ttylabs/sigil` takes no dependency, and a pty needs native code under Node, so it
 * is a package of its own. Under Node it is `@lydell/node-pty`; under Bun it is Bun's
 * own `terminal`, and node-pty is never loaded.
 *
 * ```js
 * import { spawnInEmulator } from '@ttylabs/pty';
 * import { createEmulator } from '@ttylabs/sigil/vt';
 *
 * const vt = createEmulator({ cols: 80, rows: 24 });
 * const child = spawnInEmulator(vt, 'vim', ['notes.md']);
 * ```
 */

export { type EmulatorPty, type SpawnInEmulatorOptions, spawnInEmulator } from './emulator.js';
export { spawn } from './spawn.js';
export type { Pty, PtyExit, PtyOptions } from './types.js';
