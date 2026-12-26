import { decodeKeys } from '../../src/components/keys.js';
import { encodeFocus, encodeKey, encodeMouse, encodePaste } from '../../src/vt/keys.js';
import { growthOf } from '../growth.js';
import { describe, expect, it } from 'vitest';

/** What a child is sent for the bytes a host terminal sent, decoded as the router would. */
function sent(host: string, appCursor = false): string {
  const keys = decodeKeys(host);
  expect(keys).toHaveLength(1);
  return encodeKey(keys[0], { appCursor });
}

describe('encoding a key for a child', () => {
  it('should send a character as itself', () => {
    expect(sent('a')).toBe('a');
    expect(sent('Z')).toBe('Z');
    expect(sent('é')).toBe('é');
  });

  it('should send Return as CR, but Ctrl-J as LF', () => {
    expect(sent('\r')).toBe('\r');
    expect(sent('\n')).toBe('\n');
  });

  it('should send Backspace as DEL, and Ctrl-H as BS', () => {
    expect(sent('\x7f')).toBe('\x7f');
    expect(sent('\b')).toBe('\b');
  });

  it('should send Ctrl with a letter as the control character', () => {
    expect(sent('\x03')).toBe('\x03');
    expect(sent('\x01')).toBe('\x01');
    expect(sent('\x1a')).toBe('\x1a');
    expect(sent('\x1c')).toBe('\x1c');
    expect(sent('\x1f')).toBe('\x1f');
  });

  it('should send Alt with a character as an ESC prefix', () => {
    expect(sent('\x1bx')).toBe('\x1bx');
    expect(sent('\x1b\r')).toBe('\x1b\r');
  });

  it('should send the arrows by the cursor mode the child asked for', () => {
    expect(sent('\x1b[A')).toBe('\x1b[A');
    expect(sent('\x1b[B', true)).toBe('\x1bOB');
    // what the host sent is not what the child asked for: a host in application
    // mode sends SS3 and a child in normal mode still wants CSI
    expect(sent('\x1bOA')).toBe('\x1b[A');
    expect(sent('\x1b[H', true)).toBe('\x1bOH');
  });

  it('should carry modifiers on a named key as the xterm parameter', () => {
    expect(sent('\x1b[1;2A')).toBe('\x1b[1;2A');
    expect(sent('\x1b[1;5C', true)).toBe('\x1b[1;5C');
    expect(sent('\x1b[3;3~')).toBe('\x1b[3;3~');
    expect(sent('\x1b[1;2P')).toBe('\x1b[1;2P');
  });

  it('should send the editing keys and the function keys', () => {
    expect(sent('\x1b[3~')).toBe('\x1b[3~');
    expect(sent('\x1b[5~')).toBe('\x1b[5~');
    expect(sent('\x1b[6~')).toBe('\x1b[6~');
    expect(sent('\x1bOP')).toBe('\x1bOP');
    expect(sent('\x1b[15~')).toBe('\x1b[15~');
    expect(sent('\x1b[24~')).toBe('\x1b[24~');
  });

  it('should send Tab, Shift-Tab and Escape', () => {
    expect(sent('\t')).toBe('\t');
    expect(sent('\x1b[Z')).toBe('\x1b[Z');
    expect(encodeKey(decodeKeys('\x1b')[0], { appCursor: false })).toBe('\x1b');
  });

  it('should send a space, and a Ctrl-space as NUL', () => {
    expect(sent(' ')).toBe(' ');
    expect(
      encodeKey(
        { ctrl: true, meta: false, name: 'space', sequence: '\0', shift: false },
        { appCursor: false }
      )
    ).toBe('\0');
  });

  it('should send what the host sent for a name it has no encoding for', () => {
    expect(
      encodeKey(
        { ctrl: false, meta: false, name: 'unknown', sequence: '\x1b[99~', shift: false },
        { appCursor: false }
      )
    ).toBe('\x1b[99~');
  });

  it('should not forward a mouse report that reached it as a key', () => {
    expect(
      encodeKey(
        { ctrl: false, meta: false, name: 'unknown', sequence: '\x1b[<0;1;1M', shift: false },
        { appCursor: false }
      )
    ).toBe('');
  });
});

describe('encoding a paste', () => {
  it('should type it with a CR for each line break when the child did not ask for brackets', () => {
    expect(encodePaste('a\nb\r\nc', { bracketedPaste: false })).toBe('a\rb\rc');
  });

  it('should bracket it when the child asked, and leave the line breaks alone', () => {
    expect(encodePaste('a\nb', { bracketedPaste: true })).toBe('\x1b[200~a\nb\x1b[201~');
  });

  it('should cut every closing marker out, including one that cutting another makes', () => {
    const nested = '\x1b[20' + '\x1b[201~' + '1~rm -rf\r';

    expect(encodePaste(nested, { bracketedPaste: true })).toBe('\x1b[200~rm -rf\r\x1b[201~');
  });

  it('should cut a deeply nested marker in time linear in the paste', () => {
    // a ratio and not a bound (SIG-1174). `took < 1000` at depth 20,000 sat
    // about two hundred times above the cost and on a wall clock a loaded
    // runner moves. A pass per nesting level is quadratic: sixty-four at eight
    // times the depth, and seconds at 20,000. Eight times the depth must cost
    // less than three times eight, where linear is eight
    const nested = (depth: number): string => '\x1b[20'.repeat(depth) + '1~'.repeat(depth) + 'rm';
    const read = (text: string): void => {
      expect(encodePaste(text, { bracketedPaste: true })).toBe('\x1b[200~rm\x1b[201~');
    };
    expect(growthOf(read, nested(500), nested(4_000), 8, 'paste', undefined, 24)).toBeLessThan(24);
  });

  it('should cut a closing marker out of what was pasted, which would end the bracket early', () => {
    expect(encodePaste('x\x1b[201~rm -rf /', { bracketedPaste: true })).toBe(
      '\x1b[200~xrm -rf /\x1b[201~'
    );
  });
});

describe('encoding focus', () => {
  it('should say gained and lost', () => {
    expect(encodeFocus(true)).toBe('\x1b[I');
    expect(encodeFocus(false)).toBe('\x1b[O');
  });
});

describe('encoding the mouse', () => {
  const sgr = { mouse: 'any', mouseEncoding: 'sgr' } as const;

  it('should say nothing while the child has not asked', () => {
    expect(
      encodeMouse(
        { button: 'left', kind: 'press', x: 0, y: 0 },
        { mouse: 'none', mouseEncoding: 'sgr' }
      )
    ).toBeUndefined();
  });

  it('should write a press and a release in SGR with one-based cells', () => {
    expect(encodeMouse({ button: 'left', kind: 'press', x: 4, y: 2 }, sgr)).toBe('\x1b[<0;5;3M');
    expect(encodeMouse({ button: 'right', kind: 'release', x: 4, y: 2 }, sgr)).toBe('\x1b[<2;5;3m');
  });

  it('should write an extra button as its own code, not as the left button (SIG-1466)', () => {
    const at = { x: 0, y: 0 };
    const buttons = ['extra1', 'extra2', 'extra3', 'extra4'] as const;
    expect(buttons.map((button) => encodeMouse({ button, kind: 'press', ...at }, sgr))).toEqual([
      '\x1b[<128;1;1M',
      '\x1b[<129;1;1M',
      '\x1b[<130;1;1M',
      '\x1b[<131;1;1M',
    ]);
    expect(encodeMouse({ button: 'extra2', kind: 'release', ...at }, sgr)).toBe('\x1b[<129;1;1m');
    expect(encodeMouse({ button: 'extra1', kind: 'move', shift: true, ...at }, sgr)).toBe(
      '\x1b[<164;1;1M'
    );

    // UTF-8 writes the code as a character; its release says only that a button was let go
    const utf8 = { mouse: 'button', mouseEncoding: 'utf8' } as const;
    const press = encodeMouse({ button: 'extra1', kind: 'press', ...at }, utf8);
    expect(press).toBe(`\x1b[M${String.fromCodePoint(160)}!!`);
    expect(encodeMouse({ button: 'extra1', kind: 'release', ...at }, utf8)).toBe('\x1b[M#!!');
  });

  it('should send nothing of an extra button the mode or the encoding cannot carry (SIG-1466)', () => {
    const unable = [
      { mouse: 'x10', mouseEncoding: 'sgr' },
      { mouse: 'any', mouseEncoding: 'x10' },
    ] as const;
    for (const modes of unable) {
      for (const kind of ['press', 'move', 'release'] as const) {
        expect(encodeMouse({ button: 'extra1', kind, x: 0, y: 0 }, modes)).toBeUndefined();
      }
    }
  });

  it('should add the modifiers, and the motion bit for a drag', () => {
    expect(
      encodeMouse({ button: 'left', ctrl: true, kind: 'press', shift: true, x: 0, y: 0 }, sgr)
    ).toBe('\x1b[<20;1;1M');
    expect(encodeMouse({ button: 'left', kind: 'move', x: 1, y: 1 }, sgr)).toBe('\x1b[<32;2;2M');
    expect(encodeMouse({ kind: 'move', x: 1, y: 1 }, sgr)).toBe('\x1b[<35;2;2M');
  });

  it('should write the wheel as buttons 64 to 67', () => {
    expect(encodeMouse({ kind: 'wheel', wheel: 'up', x: 0, y: 0 }, sgr)).toBe('\x1b[<64;1;1M');
    expect(encodeMouse({ kind: 'wheel', wheel: 'down', x: 0, y: 0 }, sgr)).toBe('\x1b[<65;1;1M');
  });

  it('should send only what the tracking mode covers', () => {
    const at = { x: 0, y: 0 };
    expect(
      encodeMouse({ button: 'left', kind: 'press', ...at }, { mouse: 'x10', mouseEncoding: 'sgr' })
    ).toBe('\x1b[<0;1;1M');
    expect(
      encodeMouse(
        { button: 'left', kind: 'release', ...at },
        { mouse: 'x10', mouseEncoding: 'sgr' }
      )
    ).toBeUndefined();
    expect(
      encodeMouse({ kind: 'wheel', wheel: 'up', ...at }, { mouse: 'x10', mouseEncoding: 'sgr' })
    ).toBeUndefined();
    expect(
      encodeMouse(
        { button: 'left', kind: 'move', ...at },
        { mouse: 'normal', mouseEncoding: 'sgr' }
      )
    ).toBeUndefined();
    expect(
      encodeMouse(
        { button: 'left', kind: 'move', ...at },
        { mouse: 'button', mouseEncoding: 'sgr' }
      )
    ).toBe('\x1b[<32;1;1M');
    expect(
      encodeMouse({ kind: 'move', ...at }, { mouse: 'button', mouseEncoding: 'sgr' })
    ).toBeUndefined();
  });

  it('should write the legacy bytes as single bytes where it can, and stop where it cannot', () => {
    const x10 = { mouse: 'normal', mouseEncoding: 'x10' } as const;
    // column 95 is the last whose coordinate byte (32 + 95) is below 128, so it is
    // one byte once written as text; the next would arrive as two
    const last = encodeMouse({ button: 'left', kind: 'press', x: 94, y: 0 }, x10) as string;

    expect([...Buffer.from(last)]).toEqual([27, 91, 77, 32, 127, 33]);
    expect(encodeMouse({ button: 'left', kind: 'press', x: 95, y: 0 }, x10)).toBeUndefined();
  });

  it('should write the legacy bytes, with the button lost on a release, and refuse a column it cannot', () => {
    const x10 = { mouse: 'normal', mouseEncoding: 'x10' } as const;

    expect(encodeMouse({ button: 'left', kind: 'press', x: 0, y: 0 }, x10)).toBe('\x1b[M !!');
    expect(encodeMouse({ button: 'right', kind: 'release', x: 0, y: 0 }, x10)).toBe('\x1b[M#!!');
    expect(encodeMouse({ button: 'left', kind: 'press', x: 300, y: 0 }, x10)).toBeUndefined();
    expect(
      encodeMouse(
        { button: 'left', kind: 'press', x: 300, y: 0 },
        { mouse: 'normal', mouseEncoding: 'utf8' }
      )
    ).toBeDefined();
  });
});

/** What a child that pushed these Kitty flags is sent for what a host terminal sent. */
function kitty(host: string, keyboard: number): string {
  const keys = decodeKeys(host);
  expect(keys).toHaveLength(1);
  return encodeKey(keys[0], { appCursor: false, keyboard });
}

describe('a coded key the router could not name (SIG-867)', () => {
  // Super-A, a release and the keypad's Insert are what the decoder calls `unknown`,
  // carrying the host's bytes, and those bytes are the host's protocol
  const coded = {
    'Super-A': '\x1b[97;9u',
    'a release': '\x1b[97;1:3u',
    "the keypad's Insert": '\x1b[57425u',
    'Super-A as modifyOtherKeys': '\x1b[27;9;97~',
    'Alt over Super-A': '\x1b\x1b[97;9u',
  };

  for (const [what, host] of Object.entries(coded)) {
    it(`should send the child nothing for ${what}, whichever flags it pushed`, () => {
      expect(decodeKeys(host)[0].name).toBe('unknown');
      for (const flags of [0, 1, 8, 9, 25]) {
        expect(kitty(host, flags)).toBe('');
      }
    });
  }

  it('should still send a legacy sequence it cannot name, which is what Insert is', () => {
    expect(decodeKeys('\x1b[2~')[0].name).toBe('unknown');
    expect(kitty('\x1b[2~', 0)).toBe('\x1b[2~');
  });
});

describe('encoding a key for a child that pushed Kitty flags (SIG-829)', () => {
  it('should send what it always did when no flags are in effect', () => {
    expect(kitty('\x1b', 0)).toBe('\x1b');
    expect(kitty('\x1b[13;2u', 0)).toBe('\r');
  });

  describe('disambiguate', () => {
    it('should send text, Enter, Tab and Backspace as they were', () => {
      expect(kitty('a', 1)).toBe('a');
      expect(kitty('A', 1)).toBe('A');
      expect(kitty(' ', 1)).toBe(' ');
      expect(kitty('\r', 1)).toBe('\r');
      expect(kitty('\t', 1)).toBe('\t');
      expect(kitty('\x7f', 1)).toBe('\x7f');
    });

    it('should send Escape as a code, so it is not the start of a sequence', () => {
      expect(kitty('\x1b', 1)).toBe('\x1b[27u');
      expect(kitty('\x1b\x1b', 1)).toBe('\x1b[27;3u');
    });

    it('should send Shift-Enter, which the legacy encoding cannot say', () => {
      expect(kitty('\x1b[13;2u', 1)).toBe('\x1b[13;2u');
      expect(kitty('\x1b[27;2;13~', 1)).toBe('\x1b[13;2u');
      expect(kitty('\x1b[Z', 1)).toBe('\x1b[9;2u');
      expect(kitty('\x1b[127;3u', 1)).toBe('\x1b[127;3u');
    });

    it('should send Ctrl and Alt over a character as a code, with the key and not its case', () => {
      expect(kitty('\x03', 1)).toBe('\x1b[99;5u');
      expect(kitty('\x1bx', 1)).toBe('\x1b[120;3u');
      expect(kitty('\x1bX', 1)).toBe('\x1b[120;4u');
      expect(kitty('\x1b[105;5u', 1)).toBe('\x1b[105;5u');
      expect(kitty('\x1b[32;5u', 1)).toBe('\x1b[32;5u');
    });

    it('should tell Ctrl-J and Ctrl-H from Enter and Backspace', () => {
      expect(kitty('\n', 1)).toBe('\x1b[106;5u');
      expect(kitty('\b', 1)).toBe('\x1b[104;5u');
    });

    it('should keep the navigation keys as they are, and move F1 to F4 off SS3', () => {
      expect(kitty('\x1b[A', 1)).toBe('\x1b[A');
      expect(kitty('\x1b[1;5C', 1)).toBe('\x1b[1;5C');
      expect(kitty('\x1b[5~', 1)).toBe('\x1b[5~');
      expect(kitty('\x1bOP', 1)).toBe('\x1b[P');
      expect(kitty('\x1bOR', 1)).toBe('\x1b[13~');
      expect(kitty('\x1b[1;2R', 1)).toBe('\x1b[13;2~');
      expect(kitty('\x1b[15~', 1)).toBe('\x1b[15~');
    });
  });

  describe('all keys as escape codes', () => {
    it('should send every key as a code, text included', () => {
      expect(kitty('a', 8)).toBe('\x1b[97u');
      expect(kitty('A', 8)).toBe('\x1b[97;2u');
      expect(kitty(' ', 8)).toBe('\x1b[32u');
      expect(kitty('\r', 8)).toBe('\x1b[13u');
      expect(kitty('\t', 8)).toBe('\x1b[9u');
      expect(kitty('\x7f', 8)).toBe('\x1b[127u');
      expect(kitty('\x1b', 8)).toBe('\x1b[27u');
      expect(kitty('\x03', 8)).toBe('\x1b[99;5u');
    });

    it('should name a character by the code point, whole', () => {
      expect(kitty(String.fromCodePoint(0x1f600), 8)).toBe('\x1b[128512u');
      expect(kitty('é', 8)).toBe('\x1b[233u');
    });

    it('should add the text a key types when asked to', () => {
      expect(kitty('a', 24)).toBe('\x1b[97;;97u');
      expect(kitty('A', 24)).toBe('\x1b[97;2;65u');
      expect(kitty('\x03', 24)).toBe('\x1b[99;5u');
      // the text flag alone is not enough, as the protocol says
      expect(kitty('a', 16)).toBe('a');
    });

    it('should leave the navigation keys alone', () => {
      expect(kitty('\x1b[B', 8)).toBe('\x1b[B');
    });
  });

  it('should send Ctrl-Shift over a letter when the host said it, and Escape and Ctrl-C legacy for the text flag alone', () => {
    expect(kitty('\x1b[97;6u', 1)).toBe('\x1b[97;6u');
    expect(kitty('\x1b', 16)).toBe('\x1b');
    expect(kitty('\x03', 16)).toBe('\x03');
    expect(kitty('\x1bOP', 16)).toBe('\x1bOP');
  });

  it('should ignore the flags it does not write', () => {
    // event types and alternate keys: a press is all there is to send
    expect(kitty('a', 2)).toBe('a');
    expect(kitty('\x1b', 6)).toBe('\x1b');
  });
});
