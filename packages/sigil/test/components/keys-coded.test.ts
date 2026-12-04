import { typedText } from '../../src/components/editing.js';
import { decodeKeys, isAbort, pendingLength } from '../../src/components/keys.js';
import { describe, expect, it } from 'vitest';

/**
 * Keys that arrive as a code point and a modifier mask (SIG-854): the Kitty
 * keyboard protocol's `CSI code ; modifiers u`, xterm's `formatOtherKeys` of 1
 * which is the same bytes, and `modifyOtherKeys`' `CSI 27 ; modifiers ; code ~`.
 *
 * Written with escapes throughout, so that the sequences read as what they are.
 */

const CSI = '\u001b[';

function one(input: string) {
  const keys = decodeKeys(input);
  expect(keys, `expected exactly one key from ${JSON.stringify(input)}`).toHaveLength(1);
  return keys[0];
}

describe('Shift-Enter, the key this was written for', () => {
  it('should read the Kitty spelling as Enter with shift', () => {
    expect(one(`${CSI}13;2u`)).toEqual({
      ctrl: false,
      meta: false,
      name: 'enter',
      sequence: `${CSI}13;2u`,
      shift: true,
    });
  });

  it('should read the modifyOtherKeys spelling as the same key', () => {
    expect(one(`${CSI}27;2;13~`)).toMatchObject({ ctrl: false, name: 'enter', shift: true });
  });

  it('should leave a bare Enter alone, which is the legacy byte and always was', () => {
    expect(one('\r')).toMatchObject({ name: 'enter', shift: false });
  });
});

describe('the modifier mask', () => {
  it.each([
    ['Ctrl-Enter', `${CSI}13;5u`, { ctrl: true, meta: false, name: 'enter', shift: false }],
    ['Alt-Enter', `${CSI}13;3u`, { ctrl: false, meta: true, name: 'enter', shift: false }],
    ['Ctrl-Shift-Enter', `${CSI}13;6u`, { ctrl: true, meta: false, name: 'enter', shift: true }],
    ['Shift-Tab', `${CSI}9;2u`, { ctrl: false, meta: false, name: 'tab', shift: true }],
    ['Alt-Backspace', `${CSI}127;3u`, { ctrl: false, meta: true, name: 'backspace', shift: false }],
    ['Ctrl-Space', `${CSI}32;5u`, { ctrl: true, meta: false, name: 'space', shift: false }],
  ])('should read %s', (_name, input, expected) => {
    expect(one(input)).toMatchObject(expected);
  });

  it('should ignore the lock bits, which are not a modifier anybody pressed', () => {
    // caps lock is 64 and num lock is 128, and the mask is one more than the bits
    expect(one(`${CSI}13;${1 + 1 + 64 + 128}u`)).toMatchObject({ name: 'enter', shift: true });
  });

  it('should read an omitted modifier field as none', () => {
    expect(one(`${CSI}13u`)).toMatchObject({
      ctrl: false,
      meta: false,
      name: 'enter',
      shift: false,
    });
  });
});

describe('a character under a modifier', () => {
  // Ctrl-C is the one that has to agree: once the protocol is on, a modified key is
  // no longer a control byte, and a prompt that cannot be aborted is the failure
  it('should read Ctrl-C as the key `0x03` is, and abort on it', () => {
    for (const input of [`${CSI}99;5u`, `${CSI}27;5;99~`]) {
      const k = one(input);
      expect(k).toMatchObject({ ctrl: true, name: 'c', shift: false });
      expect(isAbort(k), input).toBe(true);
    }
    expect(one('\u0003')).toMatchObject({ ctrl: true, name: 'c' });
  });

  it('should tell Ctrl-I from Tab, which the legacy encoding cannot', () => {
    expect(one(`${CSI}105;5u`)).toMatchObject({ ctrl: true, name: 'i' });
    expect(one('\t')).toMatchObject({ ctrl: false, name: 'tab' });
  });

  it('should name a Ctrl letter in lower case, whichever case the terminal wrote', () => {
    expect(one(`${CSI}97;5u`)).toMatchObject({ ctrl: true, name: 'a', shift: false });
    // xterm writes the character itself, and Shift is how it got to be a capital
    expect(one(`${CSI}27;6;65~`)).toMatchObject({ ctrl: true, name: 'a', shift: true });
  });

  it('should keep Ctrl-Shift-letter apart from Ctrl-letter', () => {
    expect(one(`${CSI}97;6u`)).toMatchObject({ ctrl: true, name: 'a', shift: true });
  });

  it('should read Alt-Shift-letter as the capital with no shift flag, as `ESC A` is', () => {
    expect(one(`${CSI}97;4u`)).toMatchObject({ meta: true, name: 'A', shift: false });
    expect(one('\u001bA')).toMatchObject({ meta: true, name: 'A', shift: false });
  });

  it('should read Alt-letter as `ESC a` does', () => {
    expect(one(`${CSI}97;3u`)).toMatchObject({ meta: true, name: 'a', shift: false });
  });

  it('should keep a letter whose capital is two characters as it is, with the shift', () => {
    expect(one(`${CSI}223;4u`)).toMatchObject({ meta: true, name: 'ß', shift: true });
  });

  it('should read a character with no case as itself, and keep the shift it carries', () => {
    // `alt+shift+1` is not `alt+1` and is not `alt+!` -- a Kitty terminal says only
    // the unshifted code unless it was asked for the alternate keys
    expect(one(`${CSI}49;4u`)).toMatchObject({ meta: true, name: '1', shift: true });
  });

  it('should read an astral code point whole', () => {
    expect(one(`${CSI}128512;5u`)).toMatchObject({ ctrl: true, name: '😀' });
  });
});

describe('Escape under the protocol', () => {
  it('should read `CSI 27 u` as Escape', () => {
    // the flag makes Escape a sequence of its own, which is the whole of the
    // ambiguity it exists to remove -- and what a decoder that did not read it
    // would lose the key over
    expect(one(`${CSI}27u`)).toMatchObject({ ctrl: false, meta: false, name: 'escape' });
  });
});

describe('what is not a key', () => {
  it('should leave the query reply to the reply table', () => {
    expect(one(`${CSI}?0u`).name).to.equal('unknown');
    expect(one(`${CSI}?31u`).name).to.equal('unknown');
  });

  it('should read a bare `CSI u` as unknown rather than as a key', () => {
    expect(one(`${CSI}u`).name).to.equal('unknown');
  });

  it('should read a key with no spelling as unknown rather than as a letter', () => {
    // CAPS LOCK, KP_BEGIN and the media keys live in the private-use block
    expect(one(`${CSI}57358u`).name).to.equal('unknown');
    expect(one(`${CSI}57427;1u`).name).to.equal('unknown');
  });

  // the flag makes a terminal send every keypad key as a code, digits included, so a
  // decoder that read them as unknown -- or named them without making them typeable
  // -- would make the numpad dead for exactly the apps that opted in
  it('should type a numpad digit or operator as the character it typed before', () => {
    const presses = [57400, 57401, 57402, 57409, 57413, 57415, 57416, 57399];
    const keys = decodeKeys(presses.map((code) => `${CSI}${code}u`).join(''));
    expect(keys.map((k) => typedText(k))).toEqual(['1', '2', '3', '.', '+', '=', ',', '0']);
    expect(one(`${CSI}57399;1u`)).toMatchObject({
      ctrl: false,
      meta: false,
      name: '0',
      sequence: '0',
    });
    // Shift on a digit is dropped, as the legacy encoding cannot carry it either
    expect(one(`${CSI}57410;2u`)).toMatchObject({ name: '/', sequence: '/', shift: false });
  });

  it('should name a numpad key held with Ctrl or Alt as its character, and type nothing', () => {
    const ctrl = one(`${CSI}57400;5u`);
    expect(ctrl).toMatchObject({ ctrl: true, name: '1', sequence: `${CSI}57400;5u` });
    expect(typedText(ctrl)).toBeUndefined();
    expect(one(`${CSI}57412;3u`)).toMatchObject({ meta: true, name: '-' });
    // Super is no modifier a Key can say, so it is unknown as it is on a letter
    expect(one(`${CSI}57400;9u`).name).to.equal('unknown');
    expect(one(`${CSI}57400;1:3u`).name).to.equal('unknown');
  });

  // the flag turns the keypad's Enter and arrows into codes, so a decoder that read
  // them as unknown would make a numpad Enter dead for exactly the apps that opted in
  it('should name the keypad keys that are not text as the keys they are', () => {
    expect(one(`${CSI}57414u`)).toMatchObject({ name: 'enter', shift: false });
    expect(one(`${CSI}57414;2u`)).toMatchObject({ name: 'enter', shift: true });
    expect(one(`${CSI}57419u`).name).to.equal('up');
    expect(one(`${CSI}57426u`).name).to.equal('delete');
  });

  it('should not read a sequence with an intermediate byte as a key', () => {
    expect(one(`${CSI}13;2 u`).name).to.equal('unknown');
  });

  it('should refuse a modifier a Key has no field for, rather than call it Alt', () => {
    // Super is 8, so the mask is 9: Cmd-A must not fire an `alt+a` binding
    expect(one(`${CSI}97;9u`).name).to.equal('unknown');
    expect(one(`${CSI}97;17u`).name).to.equal('unknown');
    expect(one(`${CSI}97;33u`).name).to.equal('unknown');
  });

  it('should read a release as unknown, not as a second press', () => {
    expect(one(`${CSI}13;2:3u`).name).to.equal('unknown');
    expect(one(`${CSI}13;2:1u`)).toMatchObject({ name: 'enter', shift: true });
  });

  it('should read a key code with alternate keys by its first', () => {
    expect(one(`${CSI}97:65;5u`)).toMatchObject({ ctrl: true, name: 'a' });
  });

  it.each([
    ['a C0 code', `${CSI}1;5u`],
    ['a C1 code', `${CSI}130;5u`],
    ['a surrogate', `${CSI}55296;5u`],
    ['one past Unicode', `${CSI}1114112;5u`],
  ])('should not make a key of %s', (_name, input) => {
    expect(one(input).name).to.equal('unknown');
  });

  it('should leave the other `~` keys alone', () => {
    expect(one(`${CSI}27~`).name).to.equal('unknown');
    expect(one(`${CSI}3;2~`)).toMatchObject({ name: 'delete', shift: true });
    expect(one(`${CSI}5~`).name).to.equal('pageup');
  });
});

describe('a read that split inside one', () => {
  it('should hold an unfinished sequence rather than type its tail', () => {
    expect(pendingLength(`${CSI}13;2`)).to.equal(`${CSI}13;2`.length);
    expect(pendingLength(`${CSI}27;2;1`)).to.equal(`${CSI}27;2;1`.length);
    expect(pendingLength(`${CSI}13;2u`)).to.equal(0);
  });

  it('should read two in one chunk as two', () => {
    expect(decodeKeys(`${CSI}13;2u${CSI}27;2;13~`).map((it) => it.name)).toEqual([
      'enter',
      'enter',
    ]);
  });
});
