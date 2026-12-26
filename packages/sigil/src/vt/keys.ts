/**
 * What a terminal sends a program when a key is pressed, the mouse moves or text
 * is pasted: the encoding half of an emulator.
 *
 * `src/input/sequence.ts` and `decodeKeys()` read keys *from* a terminal. This
 * is the same table run the other way, for a terminal that is itself a program:
 * the router decoded a key the person pressed, and the child on the other side
 * of the emulator has to be handed the bytes a terminal would have sent for it.
 * They are not the bytes the router read -- a host terminal in normal cursor mode
 * sent `ESC [ A` for Up, while a child that asked for application mode wants
 * `ESC O A` -- so a key is re-encoded from what it *is*, with the emulator's
 * modes as the only other input.
 *
 * It lives in a module of its own, beside the emulator and away from the router,
 * so that the input layer is not touched by something only the emulator needs.
 *
 * ```js
 * encodeKey({ name: 'up', ctrl: false, meta: false, shift: false, sequence: '' }, vt.modes);
 * // '\x1b[A', or '\x1bOA' once the child has sent ESC [ ? 1 h
 * ```
 */

import type { Key } from '../components/keys.js';
import type { MouseButton } from '../input/mouse.js';
import type { EmulatorModes } from './emulator.js';

/**
 * The modes the encoding of a key depends on.
 *
 * `keyboard` is the Kitty keyboard protocol's flags in effect, and a caller
 * that predates it may leave it out, which is none.
 */
export type KeyModes = Pick<EmulatorModes, 'appCursor'> & Partial<Pick<EmulatorModes, 'keyboard'>>;

/** The Kitty keyboard flag that makes the keys the legacy encoding confuses distinct. */
export const KITTY_DISAMBIGUATE: number = 1;

/** The flag that sends every key as an escape code, text keys included. */
export const KITTY_ALL_KEYS: number = 8;

/** The flag that adds the text a key types, which only means something beside `KITTY_ALL_KEYS`. */
export const KITTY_TEXT: number = 16;

/**
 * The flags this encodes, which is every one the emulator keeps.
 *
 * Event types (2) and alternate keys (4) are not here: the router decodes a press
 * and never a release, and a `Key` carries no shifted or base-layout variant, so
 * saying they were on would promise what cannot be written.
 */
export const KITTY_SUPPORTED: number = KITTY_DISAMBIGUATE | KITTY_ALL_KEYS | KITTY_TEXT;

/** The CSI final of each key that is `ESC [ final`, and `ESC O final` in application mode. */
const CURSOR_KEYS: Record<string, string> = {
  down: 'B',
  end: 'F',
  home: 'H',
  left: 'D',
  right: 'C',
  up: 'A',
};

/** The number in `ESC [ number ~` for each key that is one. */
const TILDE_KEYS: Record<string, number> = {
  delete: 3,
  f5: 15,
  f6: 17,
  f7: 18,
  f8: 19,
  f9: 20,
  f10: 21,
  f11: 23,
  f12: 24,
  insert: 2,
  menu: 29,
  pagedown: 6,
  pageup: 5,
};

/** F1 to F4, which are `ESC O P` to `ESC O S` and never `~` keys. */
const SS3_KEYS: Record<string, string> = { f1: 'P', f2: 'Q', f3: 'R', f4: 'S' };

/** What xterm adds to a key's number to say which modifiers were held. */
function modifierParam(key: Key): number {
  return 1 + (key.shift ? 1 : 0) + (key.meta ? 2 : 0) + (key.ctrl ? 4 : 0);
}

/**
 * The control character Ctrl makes of a key, if it makes one.
 *
 * Letters are the common case. The rest are the punctuation a Ctrl chord has
 * always been able to reach, which is what `readOne()` decodes `0x1c` to `0x1f`
 * back from -- and `?` is DEL, the one that is not a subtraction.
 */
function controlOf(char: string): string | undefined {
  const code = char.charCodeAt(0);
  if (char.length === 1) {
    if (code >= 0x61 && code <= 0x7a) {
      return String.fromCharCode(code - 0x60);
    }
    if (code >= 0x41 && code <= 0x5a) {
      return String.fromCharCode(code - 0x40);
    }
    if (code >= 0x5b && code <= 0x5f) {
      return String.fromCharCode(code - 0x40);
    }
    if (char === '@' || char === ' ' || char === '`') {
      return '\0';
    }
    if (char === '?') {
      return '\x7f';
    }
  }
  return undefined;
}

/**
 * Encodes a key the Kitty way, for a child that pushed flags.
 *
 * With "disambiguate" the keys the legacy encoding cannot tell apart become
 * `CSI code ; modifiers u` -- Escape, any text key or Space held with Ctrl or Alt, and
 * Enter, Tab and Backspace held with anything -- while a plain or Shift-only
 * text key, and Enter, Tab and Backspace on their own, stay the bytes they always
 * were. With "all keys" every one of them is a code, and with "text" a code carries
 * what it types. The navigation and function keys keep their `CSI` forms and
 * `modifierParam()`, which the protocol took from xterm, except F1 to F4, which
 * are `CSI P` and so on, and F3 `CSI 13 ~` since `CSI R` is a cursor report.
 *
 * @returns The sequence, or `undefined` for a key the legacy path writes as it was.
 */
function encodeKitty(key: Key, flags: number): string | undefined {
  const { name } = key;
  const all = (flags & KITTY_ALL_KEYS) !== 0;
  const mods = (key.shift ? 1 : 0) + (key.meta ? 2 : 0) + (key.ctrl ? 4 : 0);
  const param = 1 + mods;

  const ss3 = SS3_KEYS[name];
  if (ss3 !== undefined) {
    if (name === 'f3') {
      return mods === 0 ? '\x1b[13~' : `\x1b[13;${param}~`;
    }
    return mods === 0 ? `\x1b[${ss3}` : `\x1b[1;${param}${ss3}`;
  }

  let code: number;
  let text = '';
  let bits = mods;
  switch (name) {
    case 'enter': {
      // LF is what a legacy terminal sends for Ctrl-J, so the key is a J
      if (key.sequence === '\n') {
        code = 0x6a;
        bits |= 4;
      } else {
        code = 13;
      }
      break;
    }
    case 'tab': {
      code = 9;
      break;
    }
    case 'backspace': {
      // and BS is Ctrl-H
      if (key.sequence === '\b') {
        code = 0x68;
        bits |= 4;
      } else {
        code = 127;
      }
      break;
    }
    case 'escape': {
      code = 27;
      break;
    }
    case 'space': {
      code = 32;
      text = ' ';
      break;
    }
    default: {
      if ([...name].length !== 1) {
        return undefined;
      }
      let point = name.codePointAt(0) ?? 0;
      text = name;
      // a capital is the key with Shift held, and the protocol names the key
      const lower = name.toLowerCase();
      if (lower !== name && [...lower].length === 1) {
        point = lower.codePointAt(0) ?? point;
        bits |= 1;
      }
      code = point;
      break;
    }
  }

  const typed = (bits & ~1) === 0 && text !== '';
  const needsCode =
    all ||
    name === 'escape' ||
    (name === 'enter' || name === 'tab' || name === 'backspace' ? bits !== 0 : !typed);
  if (!needsCode) {
    return undefined;
  }
  const modifier = bits === 0 ? '' : String(1 + bits);
  const report = (flags & KITTY_TEXT) !== 0 && all && typed ? `;${text.codePointAt(0)}` : '';
  if (report !== '') {
    return `\x1b[${code};${modifier}${report}u`;
  }
  return modifier === '' ? `\x1b[${code}u` : `\x1b[${code};${modifier}u`;
}

/**
 * Whether a key the router could not name was a coded one: the Kitty keyboard
 * protocol's `CSI code ; modifiers u` or `modifyOtherKeys`' `CSI 27 ; modifiers ; code ~`.
 *
 * Read off the bytes, since an unknown key has no more than those.
 */
function isCoded(sequence: string): boolean {
  const start = sequence.indexOf('\x1b[');
  if (start < 0) {
    return false;
  }
  const body = sequence.slice(start + 2);
  if (body.endsWith('u')) {
    return /^[\d:;]*$/.test(body.slice(0, -1));
  }
  return body.endsWith('~') && /^27;[\d:]*;\d+~$/.test(body);
}

/**
 * Encodes a key for a child.
 *
 * Alt is the usual `ESC` prefix on a character and a modifier parameter on a
 * named key, which is what xterm does and what every program reading a terminal
 * expects.
 *
 * @param key - The key as the router decoded it.
 * @param modes - The emulator's modes: application cursor, and the Kitty keyboard
 *   flags the child pushed.
 * @returns What to write to the child. `''` for a key with no encoding, which is
 *   a key that was never sent to a terminal in the first place, and for a coded key
 *   the router could not name -- a Super combination, a release, the keypad's
 *   Insert -- which is the host's protocol and not one the child asked for.
 */
export function encodeKey(key: Key, modes: KeyModes): string {
  const { name } = key;
  const flags = (modes.keyboard ?? 0) & KITTY_SUPPORTED;
  // the text flag means something only beside "all keys", as the protocol says, so on
  // its own the child is sent the legacy encoding
  if ((flags & (KITTY_DISAMBIGUATE | KITTY_ALL_KEYS)) !== 0 && name !== 'unknown') {
    const coded = encodeKitty(key, flags);
    if (coded !== undefined) {
      return coded;
    }
  }
  const modified = key.shift || key.meta || key.ctrl;
  const prefix = key.meta ? '\x1b' : '';

  const cursor = CURSOR_KEYS[name];
  if (cursor !== undefined) {
    if (modified) {
      return `\x1b[1;${modifierParam(key)}${cursor}`;
    }
    return modes.appCursor ? `\x1bO${cursor}` : `\x1b[${cursor}`;
  }

  const tilde = TILDE_KEYS[name];
  if (tilde !== undefined) {
    return modified ? `\x1b[${tilde};${modifierParam(key)}~` : `\x1b[${tilde}~`;
  }

  const ss3 = SS3_KEYS[name];
  if (ss3 !== undefined) {
    return modified ? `\x1b[1;${modifierParam(key)}${ss3}` : `\x1bO${ss3}`;
  }

  switch (name) {
    case 'enter': {
      // the decoder names `\r` and `\n` alike, and a program reads them differently:
      // Return is CR, and LF is what Ctrl-J sends
      return prefix + (key.sequence === '\n' ? '\n' : '\r');
    }
    case 'tab': {
      return key.shift ? '\x1b[Z' : `${prefix}\t`;
    }
    case 'backspace': {
      // DEL is what a terminal sends for the key and BS is Ctrl-H; the decoder
      // names both `backspace`, so the byte the host sent says which
      return prefix + (key.sequence === '\b' ? '\b' : '\x7f');
    }
    case 'escape': {
      return `${prefix}\x1b`;
    }
    case 'space': {
      return prefix + (key.ctrl ? '\0' : ' ');
    }
    default: {
      break;
    }
  }

  // a character: one code point, taken whole
  if ([...name].length === 1) {
    const base = key.ctrl ? (controlOf(name) ?? name) : name;
    return prefix + base;
  }

  // a name this table does not know: the bytes the host sent are the best answer
  // there is for a legacy sequence (`ESC [ 2 ~` is Insert, and nothing here names
  // it). Not for a key that was never sent to a terminal, a mouse report, and not
  // for a coded key -- `ESC [ 97 ; 9 u` is Super-A in a protocol the child never
  // asked for, and it prints as junk at a prompt
  return key.sequence.startsWith('\x1b[<') || isCoded(key.sequence) ? '' : key.sequence;
}

/** What closes a bracketed paste. */
const END_PASTE = '\x1b[201~';

/**
 * Wraps pasted text for a child.
 *
 * With bracketed paste on, the text goes between `ESC [ 200 ~` and `ESC [ 201 ~`
 * so the program can tell it from typing -- and **the closing marker is cut out
 * of it**, since a paste that carries one would end the bracket early and let
 * whatever follows be read as keys. Without it, a paste is typed: a line break
 * is the CR a terminal sends for Return.
 *
 * @param text - What was pasted.
 * @param modes - The emulator's modes.
 * @returns What to write to the child.
 */
export function encodePaste(text: string, modes: Pick<EmulatorModes, 'bracketedPaste'>): string {
  if (modes.bracketedPaste) {
    // one pass, cutting a marker as soon as the text kept so far ends in one, which
    // also takes out the marker that cutting another joins the halves of -- and
    // costs the length of the paste however deeply a crafted one nests them
    const kept: string[] = [];
    for (const char of text) {
      kept.push(char);
      if (char === '~' && kept.length >= END_PASTE.length) {
        const tail = kept.slice(-END_PASTE.length).join('');
        if (tail === END_PASTE) {
          kept.length -= END_PASTE.length;
        }
      }
    }
    return `\x1b[200~${kept.join('')}${END_PASTE}`;
  }
  return text.replaceAll(/\r\n|\n/g, '\r');
}

/**
 * What a terminal sends when it gains or loses the focus, for a program that
 * turned on focus reporting.
 *
 * @param focused - Whether it gained the focus.
 * @returns The report.
 */
export function encodeFocus(focused: boolean): string {
  return focused ? '\x1b[I' : '\x1b[O';
}

/** A pointer event for a child, in the terminal's own cells. */
export interface MouseReport {
  /** Which button, for a press, a release and motion with one held. */
  readonly button?: MouseButton;
  readonly ctrl?: boolean;
  readonly kind: 'move' | 'press' | 'release' | 'wheel';
  readonly meta?: boolean;
  readonly shift?: boolean;
  /** Which way the wheel turned, for `wheel`. */
  readonly wheel?: 'down' | 'left' | 'right' | 'up';
  /** The column, zero-based, within the terminal. */
  readonly x: number;
  /** The row, zero-based, within the terminal. */
  readonly y: number;
}

/** The wire's number for each button. The four extra ones carry bit 128, as xterm writes buttons 8 to 11. */
const BUTTONS: Record<MouseButton, number> = {
  extra1: 128,
  extra2: 129,
  extra3: 130,
  extra4: 131,
  left: 0,
  middle: 1,
  right: 2,
};
const WHEELS = { down: 65, left: 66, right: 67, up: 64 };

/**
 * Encodes a pointer event for a child, if the child asked to hear it.
 *
 * What a child asked for is `modes.mouse`: `x10` is a press and nothing else,
 * `normal` adds the release and the wheel, `button` adds motion while a button
 * is held, and `any` adds motion with nothing held. How it is written is
 * `modes.mouseEncoding`: SGR's decimals, which have no limit, or the legacy
 * single byte per coordinate. It stops at column 95 here, since a report is text and
 * a byte above 127 is two bytes of it.
 *
 * An extra button's code is past that byte and outside what X10 mode covers, so it
 * is sent in SGR or UTF-8 and otherwise not at all, never as another button.
 *
 * @param report - The event.
 * @param modes - The emulator's modes.
 * @returns What to write to the child, or `undefined` when it did not ask for this
 *   event or cannot be told where it was.
 */
export function encodeMouse(
  report: MouseReport,
  modes: Pick<EmulatorModes, 'mouse' | 'mouseEncoding'>
): string | undefined {
  const { mouse, mouseEncoding } = modes;
  if (mouse === 'none') {
    return undefined;
  }

  let code: number;
  if (report.kind === 'wheel') {
    if (mouse === 'x10' || report.wheel === undefined) {
      return undefined;
    }
    code = WHEELS[report.wheel];
  } else {
    code = BUTTONS[report.button ?? 'left'];
    // asked before a release is rewritten as 3, so that it is dropped where its press was
    if (code >= 128 && (mouse === 'x10' || mouseEncoding === 'x10')) {
      return undefined;
    }
    if (report.kind === 'release') {
      if (mouse === 'x10') {
        return undefined;
      }
      // the legacy encoding cannot say which button was let go
      if (mouseEncoding !== 'sgr') {
        code = 3;
      }
    } else if (report.kind === 'move') {
      if (mouse === 'x10' || mouse === 'normal') {
        return undefined;
      }
      if (report.button === undefined && mouse !== 'any') {
        return undefined;
      }
      // motion with nothing held is button 3, plus the motion bit
      code = report.button === undefined ? 3 : code;
      code += 32;
    }
  }

  // X10 mode reports a press alone, with no modifiers
  if (mouse !== 'x10') {
    code += (report.shift ? 4 : 0) + (report.meta ? 8 : 0) + (report.ctrl ? 16 : 0);
  }

  const x = report.x + 1;
  const y = report.y + 1;
  if (mouseEncoding === 'sgr') {
    return `\x1b[<${code};${x};${y}${report.kind === 'release' ? 'm' : 'M'}`;
  }

  // the report is text, which the child reads as UTF-8: a coordinate past 95 is a
  // byte above 127 in the legacy form, and as text that is two bytes, which is the
  // other encoding
  const limit = mouseEncoding === 'utf8' ? 2015 : 95;
  if (x > limit || y > limit) {
    return undefined;
  }
  return `\x1b[M${String.fromCodePoint(32 + code, 32 + x, 32 + y)}`;
}
