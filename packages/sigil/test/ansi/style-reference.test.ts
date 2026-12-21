import { codes, CSI, ESC, sgr } from '../../src/ansi/codes.js';
import { createAnsi } from '../../src/ansi/index.js';
import { nearestPaletteIndex } from '../../src/ansi/quantize.js';
import type { Styler } from '../../src/ansi/style.js';
import { describe, expect, it } from 'vitest';

/**
 * The styler as it was written before SIG-1333, kept whole: a regular
 * expression finds every sequence, a callback splits its parameters into an
 * array of strings and an array of numbers, and a second regular expression
 * wraps the line breaks. The styler that ships does the same job with a scan
 * and no allocation per sequence, and what makes that safe is that this
 * implementation, which is the specification, and that one agree on every input
 * -- not that either one looks right.
 *
 * The pattern and both passes are written out again and nothing is imported from
 * `style.ts`, so a change to the fast one cannot move the reference with it. The
 * escape characters, `sgr()` and the `codes` table come from `codes.ts`, which
 * this change did not touch.
 */
const sgrPattern = new RegExp(`(?:${ESC}\\[|${CSI})([\\d;:]*)m`, 'g');
const extendable = new Set([38, 48, 58]);

interface Part {
  close: number;
  open: string;
}

function extendedLength(mode: number | undefined, space: string | undefined): number | undefined {
  if (mode === 5) {
    return 3;
  }
  if (mode === 2) {
    return space === '' ? 6 : 5;
  }
  return undefined;
}

function reopen(
  seq: string,
  params: string,
  opened: [close: number, open: string][],
  openAll: string
): string {
  const parts = params === '' ? ['0'] : params.split(';');
  const values = parts.map((p) => Number.parseInt(p, 10) || 0);

  const attrs: number[] = [];
  for (let i = 0; i < values.length; i++) {
    attrs.push(values[i]);

    if (extendable.has(values[i]) && !parts[i].includes(':')) {
      i += (extendedLength(values[i + 1], parts[i + 2]) ?? values.length - i) - 1;
    }
  }

  if (attrs.includes(0)) {
    return seq + openAll;
  }

  let reopened = '';
  for (const [close, open] of opened) {
    if (attrs.includes(close)) {
      reopened += open;
    }
  }

  return seq + reopened;
}

function reference(parts: Part[], args: unknown[]): string {
  let text = args.length === 1 ? String(args[0]) : args.map(String).join(' ');

  if (parts.length === 0 || text === '') {
    return text;
  }

  let openAll = '';
  let closeAll = '';
  const opened: [close: number, open: string][] = [];

  for (const part of parts) {
    openAll += part.open;
    closeAll = sgr(part.close) + closeAll;
    opened.push([part.close, part.open]);
  }

  if (text.includes(ESC) || text.includes(CSI)) {
    text = text.replace(sgrPattern, (seq: string, params: string) =>
      reopen(seq, params, opened, openAll)
    );
  }

  if (text.includes('\n')) {
    text = text.replace(/\r?\n/g, (newline) => `${closeAll}${newline}${openAll}`);
  }

  return `${openAll}${text}${closeAll}`;
}

/** A named style, as the reference writes it. */
function named(name: keyof typeof codes): Part {
  const [open, close] = codes[name];
  return { close, open: sgr(open) };
}

const ansi = createAnsi({ level: 3 });

/**
 * Chains, each as the styler the API builds and the parts the reference is
 * given for it. They cover one part, parts that share a close code, parts that
 * close different things, a reset that closes everything, and the color
 * methods, whose parts are not cached.
 */
const chains: { name: string; styler: Styler; parts: Part[] }[] = [
  { name: 'red', parts: [named('red')], styler: ansi.red },
  { name: 'bold', parts: [named('bold')], styler: ansi.bold },
  { name: 'bold.dim', parts: [named('bold'), named('dim')], styler: ansi.bold.dim },
  {
    name: 'bold.underline.red',
    parts: [named('bold'), named('underline'), named('red')],
    styler: ansi.bold.underline.red,
  },
  {
    name: 'red.bgBlue.italic',
    parts: [named('red'), named('bgBlue'), named('italic')],
    styler: ansi.red.bgBlue.italic,
  },
  { name: 'reset', parts: [named('reset')], styler: ansi.reset },
  {
    name: 'bold.rgb',
    parts: [named('bold'), { close: 39, open: sgr('38;2;1;2;3') }],
    styler: ansi.bold.rgb(1, 2, 3),
  },
  {
    name: 'bgAnsi256.overline',
    parts: [{ close: 49, open: sgr('48;5;200') }, named('overline')],
    styler: ansi.bgAnsi256(200).overline,
  },
];

/**
 * The parameters of one sequence, as strings: every spelling of a reset, the
 * closes the chains above own, an extended color in each of its forms, a
 * sub-parameter, a parameter with nothing before its colon, and numbers no
 * `parseInt()` would round.
 */
const tokens = [
  '',
  '0',
  '00',
  '1',
  '4:3',
  ':3',
  '22',
  '24',
  '38',
  '48',
  '58',
  '39',
  '49',
  '2',
  '5',
  '255',
  '38:2:255:0:0',
  '0038',
  '99999999999999999999999',
];

/** Everything that can sit in the text around a sequence. */
const fragments = [
  '',
  'a',
  'plain words',
  '\n',
  '\r\n',
  '\r',
  '\r\r\n',
  '\n\n',
  `a\nb${ESC}[1mc\r\nd${ESC}[22m\n`,
  `${ESC}`,
  `${ESC}[`,
  `${ESC}[31`,
  `${ESC}[31;`,
  `${ESC}[31x`,
  `${ESC}]8;;https://example.com${ESC}\\link${ESC}]8;;${ESC}\\`,
  `${ESC}[?25h`,
  `${ESC}[2J`,
  `${ESC}${ESC}[39m`,
  `${ESC}[${ESC}[39m`,
  `${CSI}`,
  `${CSI}39m`,
  `${CSI}0m`,
  `${CSI}${ESC}[39m${CSI}1;22m`,
  `é中😀 ${ESC}[24m wide`,
  sgr('38;2;255;0;0') + 'red' + sgr('39'),
  sgr('38;2;;255;0;0') + 'long' + sgr('39'),
  sgr('38;5;39') + 'palette' + sgr('39'),
  sgr('1;22;39') + 'combined',
];

function expectSame(text: string): void {
  for (const { name, parts, styler } of chains) {
    expect(styler(text), `${name} over ${JSON.stringify(text)}`).toBe(reference(parts, [text]));
  }
}

describe('the styler against the one it replaced', () => {
  it('should write what the reference writes for every sequence of up to three parameters', () => {
    // 19^3 is 6,859 sequences and 7,241 with the shorter ones, each in both of
    // the forms that start one and against six chains
    const some = chains.filter(({ name }) =>
      ['red', 'bold.dim', 'bold.underline.red', 'red.bgBlue.italic', 'reset', 'bold.rgb'].includes(
        name
      )
    );

    const walk = (params: string[], depth: number): void => {
      const joined = params.join(';');
      for (const start of [`${ESC}[`, CSI]) {
        const text = `a${start}${joined}mb`;
        for (const { name, parts, styler } of some) {
          expect(styler(text), `${name} over ${JSON.stringify(text)}`).toBe(
            reference(parts, [text])
          );
        }
      }

      if (depth === 0) {
        return;
      }
      for (const token of tokens) {
        walk([...params, token], depth - 1);
      }
    };

    // the empty parameter list is the sequence with nothing in it, which is not
    // the same text as one empty parameter, so both are walked
    for (const start of [`${ESC}[`, CSI]) {
      expectSame(`a${start}mb`);
    }
    walk([], 3);
  });

  it('should write what the reference writes for text around and between sequences', () => {
    for (const a of fragments) {
      expectSame(a);
      for (const b of fragments) {
        expectSame(a + b);
        expectSame(`${a}${sgr('22')}${b}${sgr('0')}`);
        expectSame(`${a}${b}${sgr('39;49')}`);
      }
    }
  });

  it('should write what the reference writes for text assembled at random', () => {
    let state = 0x5eed1333;
    const next = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];

    for (let i = 0; i < 4000; i++) {
      let text = '';
      for (let n = Math.floor(next() * 8); n > 0; n--) {
        if (next() < 0.5) {
          text += pick(fragments);
        } else {
          const params: string[] = [];
          for (let k = Math.floor(next() * 7); k > 0; k--) {
            params.push(pick(tokens));
          }
          text += `${pick([`${ESC}[`, CSI])}${params.join(';')}m`;
        }
      }
      expectSame(text);
    }
  });

  it('should join several arguments, and write nothing for none, as the reference does', () => {
    for (const { name, parts, styler } of chains) {
      for (const args of [
        [],
        [''],
        ['a', 'b'],
        ['a', 1, null, undefined, true, 2n],
        [undefined],
        [null],
        [{ toString: () => 'obj\nect' }],
        ['a\nb', `${ESC}[39m`],
      ]) {
        expect(styler(...args), `${name} over ${JSON.stringify(args.map(String))}`).toBe(
          reference(parts, args)
        );
      }
    }
  });

  it('should write the same at each level once the level has changed', () => {
    const styled = createAnsi({ level: 3 });
    const chained = styled.bold.rgb(10, 20, 30);
    const text = `a${sgr('22;39')}b\nc`;

    expect(chained(text)).toBe(
      reference([named('bold'), { close: 39, open: sgr('38;2;10;20;30') }], [text])
    );

    styled.level = 2;
    expect(chained(text)).toBe(
      reference(
        [named('bold'), { close: 39, open: sgr(`38;5;${nearestPaletteIndex(10, 20, 30, 2)}`) }],
        [text]
      )
    );

    styled.level = 0;
    expect(chained(text)).toBe(text);

    styled.level = 3;
    expect(chained(text)).toBe(
      reference([named('bold'), { close: 39, open: sgr('38;2;10;20;30') }], [text])
    );
  });
});
