/**
 * `@ttylabs/sigil/vt`: a terminal emulator, with nothing but Node's own modules.
 *
 * Bytes a program wrote go in; a grid of cells comes out, with the cursor, the
 * colours, the alternate screen and the scrollback. The other direction is
 * here too: what to write to the program for a key, a paste, a mouse event or
 * a change of focus. The element that draws it is `TerminalView` in
 * `@ttylabs/sigil/components/terminal-view`.
 *
 * ```js
 * import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';
 *
 * const vt = createEmulator({ cols: 100, rows: 30 });
 * const child = spawnInEmulator(vt, 'ls', ['--color=always']);
 * await child.exited;
 * console.log(vt.text().join('\n'));
 * ```
 */

export {
  createEmulator,
  Emulator,
  type EmulatorCursor,
  type EmulatorEvents,
  type EmulatorModes,
  type EmulatorOptions,
  type CursorShape,
  type MouseEncoding,
  type MouseTracking,
} from './emulator.js';
export {
  encodeFocus,
  encodeKey,
  encodeMouse,
  encodePaste,
  type KeyModes,
  type MouseReport,
} from './keys.js';
export { Line } from './line.js';
export {
  type CsiSequence,
  createParser,
  MAX_OSC,
  type Param,
  type Parser,
  type ParserHandler,
} from './parser.js';
export {
  type ChildExit,
  type EmulatorChild,
  type SpawnInEmulatorOptions,
  spawnInEmulator,
} from './spawn.js';
