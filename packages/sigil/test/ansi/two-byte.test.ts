import { afterEach, describe, expect, it, vi } from 'vitest';

const ESC = String.fromCharCode(0x1b);
const CSI = String.fromCharCode(0x9b);

/** A long paragraph of one-byte text, which is what `render()` is usually handed. */
const plain = 'Builds the app described by the manifest in the current directory. '.repeat(14);

type Answer = ((text: string) => boolean) | 'none' | 'empty';

/**
 * A fresh copy of the module and of `ansi`, with `process.getBuiltinModule()` answering
 * `node:v8` as asked, so that what the dispatch does with each answer is read rather
 * than inferred from the engine this happens to run on.
 *
 * The lookup is lazy, so a copy answers as it was made for only until the next one is: read
 * what a copy did before making another.
 *
 * @param answer - The function standing for `isStringOneByteRepresentation()`, or
 * `'none'` for a `node:v8` that has not got one and `'empty'` for no `node:v8`.
 */
async function fresh(answer: Answer): Promise<{
  asked: () => number;
  ansi: typeof import('../../src/ansi/index.js');
  isTwoByte: (text: string) => boolean;
  calls: string[];
}> {
  vi.restoreAllMocks();
  vi.resetModules();
  const real = process.getBuiltinModule.bind(process);
  const calls: string[] = [];
  let asked = 0;
  vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
    if (id !== 'node:v8') {
      return real(id as 'node:fs');
    }
    asked++;
    if (answer === 'empty') {
      return undefined;
    }
    return {
      isStringOneByteRepresentation:
        answer === 'none'
          ? undefined
          : (text: string) => {
              calls.push(text);
              return answer(text);
            },
    };
  }) as typeof process.getBuiltinModule);
  const { isTwoByte } = await import('../../src/ansi/two-byte.js');
  const ansi = await import('../../src/ansi/index.js');
  return { asked: () => asked, ansi, isTwoByte, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a long string stored two bytes a character', () => {
  it('should be told from a one-byte one by what V8 holds, from 256 characters', async () => {
    const { isTwoByte } = await fresh((text) => text.charCodeAt(0) < 0x100);

    expect(isTwoByte(plain)).toBe(false);
    expect(isTwoByte('\u2500' + plain)).toBe(true);
    expect(isTwoByte('a'.repeat(256))).toBe(false);
    expect(isTwoByte('\u2500'.repeat(256))).toBe(true);
    // below the gate the question is not asked: a short string is cheaper to
    // scan than to ask about, and one-byte text pays for it
    expect(isTwoByte('\u2500'.repeat(255))).toBe(false);
  });

  it("should read V8's own answer, which is about how the string is stored", async () => {
    const { isTwoByte } = await fresh(
      process.getBuiltinModule('node:v8').isStringOneByteRepresentation
    );

    expect(isTwoByte('\u2500'.repeat(300))).toBe(true);
    expect(isTwoByte('a'.repeat(300))).toBe(false);
    expect(isTwoByte('\u00e9'.repeat(300))).toBe(false);
  });

  it('should not load node:v8 until a string long enough to ask about is asked about', async () => {
    const { asked, isTwoByte } = await fresh(() => true);

    expect(asked()).toBe(0);
    expect(isTwoByte('a'.repeat(255))).toBe(false);
    expect(asked()).toBe(0);
    isTwoByte('a'.repeat(256));
    isTwoByte('a'.repeat(5000));
    expect(asked()).toBe(1);
  });

  it.each<[string, Answer]>([
    ['no node:v8', 'empty'],
    ['a node:v8 with no such function', 'none'],
  ])('should answer one byte, the class, where there is %s', async (_, answer) => {
    const { isTwoByte } = await fresh(answer);

    expect(isTwoByte('\u2500'.repeat(300))).toBe(false);
  });

  it('should answer one byte where there is no process.getBuiltinModule()', async () => {
    vi.resetModules();
    const original = process.getBuiltinModule;
    Object.defineProperty(process, 'getBuiltinModule', { value: undefined, configurable: true });
    try {
      const { isTwoByte } = await import('../../src/ansi/two-byte.js');
      expect(isTwoByte('\u2500'.repeat(300))).toBe(false);
    } finally {
      Object.defineProperty(process, 'getBuiltinModule', { value: original, configurable: true });
    }
  });
});

describe('render() of a long string', () => {
  // every text holds what render() acts on in one of its spellings, or nothing
  const texts: [string, string][] = [
    ['nothing', plain],
    ['an ESC sequence that turns the color off', `${plain}${ESC}[39m${plain}`],
    ['a single-byte CSI sequence', `${plain}${CSI}39m${plain}`],
    ['a newline', `${plain}\n${plain}`],
    ['a carriage return and a newline', `${plain}\r\n${plain}`],
    ['a box-drawing character and a newline', `\u2500${plain}\n${plain}`],
    ['a box-drawing character and nothing else', `${plain}\u2500${plain}`],
    ['a box-drawing character and a CSI sequence', `${plain}\u2500${CSI}39m${plain}`],
    ['an ESC sequence at the very end', `${plain}\u2500${ESC}[0m`],
  ];

  it.each(texts)('should write the same bytes by either arm: %s', async (_, text) => {
    const level = { level: 3 as const };
    const wide = await fresh(() => false);
    const byIncludes = wide.ansi.createAnsi(level).red(text);
    const narrow = await fresh(() => true);
    const byClass = narrow.ansi.createAnsi(level).red(text);

    expect(byIncludes).toBe(byClass);
    expect(wide.calls).toEqual([text]);
    expect(narrow.calls).toEqual([text]);
  });

  it('should write a long two-byte line break by line, which only the work found by the guard does', async () => {
    const { ansi } = await fresh(() => false);
    const text = `\u2500${plain}\n${plain}`;

    expect(ansi.createAnsi({ level: 3 }).red(text)).toBe(
      `${ESC}[31m\u2500${plain}${ESC}[39m\n${ESC}[31m${plain}${ESC}[39m`
    );
  });

  it('should reopen a color that two-byte text turned off', async () => {
    const { ansi } = await fresh(() => false);
    const text = `\u2500${plain}${CSI}39m${plain}`;

    expect(ansi.createAnsi({ level: 3 }).red(text)).toBe(
      `${ESC}[31m\u2500${plain}${CSI}39m${ESC}[31m${plain}${ESC}[39m`
    );
  });

  it.each<[string, boolean, string[]]>([
    ['two bytes a character', false, [ESC, CSI, '\n']],
    ['one byte a character', true, []],
  ])('should ask for each character one at a time only for text held %s', async (_, one, asked) => {
    const { ansi } = await fresh(() => one);
    const red = ansi.createAnsi({ level: 3 }).red;
    red(plain); // the lookup, so that what is read below is the guard and not that
    const text = plain.slice(0, 300) + 'x';
    const includes = vi.spyOn(String.prototype, 'includes');

    red(text);

    // a text with none of the three in it is the one that costs the guard alone: the arm that
    // scans for them by `includes()` reads three, and the class reads none
    const mine = includes.mock.calls.filter((_call, at) => includes.mock.contexts[at] === text);
    expect(mine.map(([search]) => search)).toEqual(asked);
  });

  it('should not ask about a string under 256 characters', async () => {
    const { ansi, calls, asked } = await fresh(() => false);
    const red = ansi.createAnsi({ level: 3 }).red;

    red('a'.repeat(255));
    red('\u2500'.repeat(255));
    expect(calls).toEqual([]);
    expect(asked()).toBe(0);

    red('a'.repeat(256));
    expect(calls).toHaveLength(1);
  });

  it('should leave strip() on its own guard', async () => {
    const { ansi, calls } = await fresh(() => false);
    const text = `\u2500${plain}${ESC}[31mx${ESC}[39m`;

    expect(ansi.strip(text)).toBe(`\u2500${plain}x`);
    expect(ansi.strip(`\u2500${plain}\u009dtitle\u009c`)).toBe(`\u2500${plain}`);
    expect(calls).toEqual([]);
  });
});
