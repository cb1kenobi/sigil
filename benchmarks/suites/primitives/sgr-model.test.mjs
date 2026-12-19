import { appearance, draw, visible } from './sgr-model.mjs';
import { describe, expect, it } from 'vitest';

const ESC = '\u001b';
const BEL = '\u0007';

describe('the SGR model', () => {
  it('should draw the same for two orders of closing the same attributes', () => {
    const one = `${ESC}[1m${ESC}[4mx${ESC}[24m${ESC}[22m`;
    const other = `${ESC}[1;4mx${ESC}[22;24m`;

    expect(appearance(one)).toBe(appearance(other));
  });

  it('should tell a color from no color', () => {
    expect(appearance(`${ESC}[31mx${ESC}[39m`)).not.toBe(appearance('x'));
  });

  it('should read a reset as ending every attribute and both colors', () => {
    const y = draw(`${ESC}[1;31;42mx${ESC}[0my`)[1];

    expect(y.char).toBe('y');
    expect(y.style).toBe('||');
  });

  it('should read a combined close, which ends bold and the color together', () => {
    const [, y] = draw(`${ESC}[1;31mx${ESC}[22;39my`);

    expect(y.style).toBe('||');
  });

  it('should end bold and dim together with 22, which is one close for two attributes', () => {
    const [, y] = draw(`${ESC}[1;2mx${ESC}[22my`);

    expect(y.style).toBe('||');
  });

  it('should take 38;5;n and 38;2;r;g;b as one color each, whatever numbers they hold', () => {
    // a channel of 0 inside a truecolor is not a reset
    const [palette] = draw(`${ESC}[38;5;39mx`);
    const [truecolor] = draw(`${ESC}[38;2;255;0;0mx`);

    expect(palette.style).toBe('|38;5;39|');
    expect(truecolor.style).toBe('|38;2;255;0;0|');
  });

  it('should keep the hyperlink a character was inside, for ST and for BEL', () => {
    const st = draw(`${ESC}]8;;https://x.test${ESC}\\a${ESC}]8;;${ESC}\\b`);
    const bel = draw(`${ESC}]8;;https://x.test${BEL}a${ESC}]8;;${BEL}b`);

    expect(st.map((d) => d.link)).toStrictEqual(['https://x.test', '']);
    expect(bel.map((d) => d.link)).toStrictEqual(['https://x.test', '']);
  });

  it('should draw a code point and not a code unit', () => {
    expect(draw('a\u{1F600}b').map((d) => d.char)).toStrictEqual(['a', '\u{1F600}', 'b']);
  });

  it('should draw nothing for a sequence that never ends, and for one it does not know', () => {
    expect(visible(`a${ESC}[`)).toBe('a');
    expect(visible(`a${ESC}]8;;never closed`)).toBe('a');
    expect(visible(`a${ESC}[2Kb`)).toBe('ab');
  });

  it('should draw nothing for a private-mode sequence, and not read one as a style', () => {
    // `?` is a parameter byte, so a cursor hide is a sequence whole; `>4;2m` ends
    // in `m` and is not an SGR
    expect(visible(`a${ESC}[?25lb${ESC}[?25h`)).toBe('ab');
    expect(visible(`a${ESC}[>4;2mb`)).toBe('ab');
    expect(appearance(`a${ESC}[>4;2mb`)).toBe(appearance('ab'));
    expect(visible(`a${ESC}[1 qb`)).toBe('ab');
  });

  it('should see the newline as inside a style, which is what bleeding is', () => {
    const open = `${ESC}[31ma\nb${ESC}[39m`;
    const closed = `${ESC}[31ma${ESC}[39m\n${ESC}[31mb${ESC}[39m`;

    expect(visible(open)).toBe(visible(closed));
    expect(appearance(open)).not.toBe(appearance(closed));
  });
});
