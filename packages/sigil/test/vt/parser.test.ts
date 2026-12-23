import { type CsiSequence, createParser, MAX_OSC } from '../../src/vt/parser.js';
import { describe, expect, it } from 'vitest';

/** What the parser handed on, in order, as plain data a test can compare. */
type Seen =
  | { csi: string; intermediates: string; marker: string; params: number[][] }
  | { control: number }
  | { escape: string }
  | { osc: string }
  | { print: string };

function record(): { events: Seen[]; write(text: string): void; reset(): void } {
  const events: Seen[] = [];
  const parser = createParser({
    control: (code) => events.push({ control: code }),
    csi: (s: CsiSequence) =>
      events.push({
        csi: s.final,
        intermediates: s.intermediates,
        marker: s.marker,
        params: s.params.map((p) => [...p]),
      }),
    escape: (intermediates, final) => events.push({ escape: intermediates + final }),
    osc: (data) => events.push({ osc: data }),
    print: (text) => events.push({ print: text }),
  });
  return { events, reset: () => parser.reset(), write: (text) => parser.write(text) };
}

/** Joins adjacent prints, which a split write breaks apart without changing what they say. */
function joined(events: Seen[]): Seen[] {
  const out: Seen[] = [];
  for (const event of events) {
    const last = out.at(-1);
    if ('print' in event && last !== undefined && 'print' in last) {
      out[out.length - 1] = { print: last.print + event.print };
    } else {
      out.push(event);
    }
  }
  return out;
}

describe('the VT parser', () => {
  it('should hand a run of text on whole, and control characters between runs on their own', () => {
    const p = record();
    p.write('ab\r\ncd');

    expect(p.events).toEqual([{ print: 'ab' }, { control: 13 }, { control: 10 }, { print: 'cd' }]);
  });

  it('should frame a CSI with its parameters, marker and intermediates', () => {
    const p = record();
    p.write('\x1b[1;31m\x1b[?1049h\x1b[2 q\x1b[m\x1b[;H');

    expect(p.events).toEqual([
      { csi: 'm', intermediates: '', marker: '', params: [[1], [31]] },
      { csi: 'h', intermediates: '', marker: '?', params: [[1049]] },
      { csi: 'q', intermediates: ' ', marker: '', params: [[2]] },
      { csi: 'm', intermediates: '', marker: '', params: [] },
      { csi: 'H', intermediates: '', marker: '', params: [[-1], [-1]] },
    ]);
  });

  it('should keep the colon form of a parameter together, with an empty slot where it was empty', () => {
    const p = record();
    p.write('\x1b[38:2::255:0:0m\x1b[4:3m');

    expect(p.events).toEqual([
      { csi: 'm', intermediates: '', marker: '', params: [[38, 2, -1, 255, 0, 0]] },
      { csi: 'm', intermediates: '', marker: '', params: [[4, 3]] },
    ]);
  });

  it('should clamp a parameter and ignore the ones past thirty-two', () => {
    const p = record();
    p.write(`\x1b[99999999m\x1b[${Array.from({ length: 40 }, (_, i) => i).join(';')}m`);

    const [first, second] = p.events as { params: number[][] }[];
    expect(first.params).toEqual([[65535]]);
    expect(second.params).toHaveLength(32);
  });

  it('should bound what one sequence keeps, however many colons or intermediates it is sent', () => {
    const p = record();
    p.write(`\x1b[${':'.repeat(5000)}m\x1b[1${' '.repeat(5000)}q`);

    const [first, second] = p.events as { intermediates: string; params: number[][] }[];
    expect(first.params[0].length).toBeLessThanOrEqual(32);
    expect(second.intermediates.length).toBeLessThanOrEqual(32);
  });

  it('should run a control character inside a sequence and carry on with the sequence', () => {
    const p = record();
    p.write('\x1b[5\nA');

    expect(p.events).toEqual([
      { control: 10 },
      { csi: 'A', intermediates: '', marker: '', params: [[5]] },
    ]);
  });

  it('should drop a sequence it cannot read to its end rather than print it', () => {
    const p = record();
    // a marker after the parameters makes it malformed, and the final byte ends it
    p.write('\x1b[1?2mX');

    expect(p.events).toEqual([{ print: 'X' }]);
  });

  it('should read an OSC to BEL or to ST', () => {
    const p = record();
    p.write('\x1b]0;title\x07\x1b]8;;https://example.com\x1b\\after');

    expect(p.events).toEqual([
      { osc: '0;title' },
      { osc: '8;;https://example.com' },
      { print: 'after' },
    ]);
  });

  it('should abandon an OSC that an ESC interrupts with something else', () => {
    const p = record();
    p.write('\x1b]0;half\x1b[1mX');

    expect(p.events).toEqual([
      { csi: 'm', intermediates: '', marker: '', params: [[1]] },
      { print: 'X' },
    ]);
  });

  it('should throw away an OSC longer than it will keep, whole', () => {
    const p = record();
    p.write(`\x1b]8;;${'a'.repeat(MAX_OSC + 10)}\x07ok`);

    expect(p.events).toEqual([{ print: 'ok' }]);
  });

  it('should swallow a DCS, an APC, a PM and an SOS without reading them', () => {
    const p = record();
    p.write('\x1bPq#0;2;0;0;0\x1b\\a\x1b_hidden\x1b\\b\x1b^private\x1b\\c\x1bXsos\x1b\\d');

    expect(p.events.map((e) => ('print' in e ? e.print : '?'))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('should not end a DCS at a BEL', () => {
    const p = record();
    p.write('\x1bPpayload\x07still payload\x1b\\x');

    expect(p.events).toEqual([{ print: 'x' }]);
  });

  it('should abandon a sequence at CAN and at SUB', () => {
    const p = record();
    p.write('\x1b[12\x18ok\x1b[3\x1amore');

    expect(p.events).toEqual([{ print: 'ok' }, { print: 'more' }]);
  });

  it('should frame an ESC sequence with intermediates', () => {
    const p = record();
    p.write('\x1b7\x1b(0\x1b#8\x1bM');

    expect(p.events).toEqual([
      { escape: '7' },
      { escape: '(0' },
      { escape: '#8' },
      { escape: 'M' },
    ]);
  });

  it('should drop DEL and the C1 characters instead of treating U+009B as a CSI', () => {
    const p = record();
    p.write('a\x7fb\u009b1mc\u0090d');

    expect(joined(p.events)).toEqual(
      [{ print: 'a' }, { print: 'b1mc' }, { print: 'd' }].reduce<Seen[]>(
        (all, e) => joined([...all, e]),
        []
      )
    );
  });

  it('should keep a surrogate pair together when a write ends between its halves', () => {
    const p = record();
    const smile = String.fromCodePoint(0x1f600);
    p.write(`a${smile[0]}`);
    p.write(`${smile[1]}b`);

    expect(joined(p.events)).toEqual([{ print: `a${smile}b` }]);
    // and never printed half of one, which joining the runs afterwards would hide
    for (const event of p.events) {
      expect('print' in event && event.print.isWellFormed()).toBe(true);
    }
  });

  it('should read the same thing whether it arrives whole or one character at a time', () => {
    const input =
      'plain \x1b[1;38:2::1:2:3m\x1b[?25l\x1b]0;a title\x07\x1b]8;;http://x\x1b\\link\x1b(0\x1b[2J' +
      '\x1bPdcs\x1b\\\x1b[5\nB\r\nend';
    const whole = record();
    whole.write(input);
    const split = record();
    for (const ch of input) {
      split.write(ch);
    }

    expect(joined(split.events)).toEqual(joined(whole.events));
  });

  it('should read a string the same however a write cuts it, on both sides of the limit', () => {
    // a string's characters are taken a run at a time, so every end of a run is
    // one of these: the limit, a terminator, CAN, a control character it skips
    const smile = String.fromCodePoint(0x1f600);
    const full = 'a'.repeat(MAX_OSC);
    const input =
      `\x1b]${full}\x07\x1b]${full}b\x07\x1b]${full}\x1b\\` +
      `\x1b]0;x\x7f\x9b${smile}\ny\x1b\\\x1b]0;gone\x18kept\x1b]0;left\x1b[mz`;
    const whole = record();
    whole.write(input);

    expect(whole.events).toEqual([
      { osc: full },
      { osc: full },
      { osc: `0;x\x7f\x9b${smile}y` },
      { print: 'kept' },
      { csi: 'm', intermediates: '', marker: '', params: [] },
      { print: 'z' },
    ]);
    for (const size of [1, 7, MAX_OSC - 1, MAX_OSC, MAX_OSC + 1]) {
      const split = record();
      for (let i = 0; i < input.length; i += size) {
        split.write(input.slice(i, i + size));
      }

      expect(joined(split.events), `in pieces of ${size}`).toEqual(whole.events);
    }
  });

  it('should forget a half-read sequence on reset', () => {
    const p = record();
    p.write('\x1b[3');
    p.reset();
    p.write('1mX');

    expect(p.events).toEqual([{ print: '1mX' }]);
  });
});
