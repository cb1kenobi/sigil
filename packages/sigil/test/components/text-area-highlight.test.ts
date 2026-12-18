import { strip } from '../../src/ansi/index.js';
import { highlightCode } from '../../src/components/highlight.js';
import { TextArea, type TextAreaCaret } from '../../src/components/text-area.js';
import type { Highlighter, HighlightSpan, LineLexer } from '../../src/components/token.js';
import { box, renderToLines } from '../../src/element/index.js';
import { createInput } from '../../src/input/index.js';
import { flush, State } from '../../src/signals/index.js';
import { createTestTerminal, ctrl, KEYS } from '../../src/testing/index.js';
import { themedCascade, TOKEN_ROLE } from '../../src/theme/index.js';
import { describe, expect, it } from 'vitest';

/**
 * An edit re-lexes the lines it changed, and as many after them as it takes to reach
 * a line that ends in the state it ended in before (SIG-382).
 *
 * Asked by counting, the way `text-area-window.test.ts` asks about `layoutField()`:
 * the `lines` of `highlightCode()` is wrapped, every `line()` call is one line lexed,
 * and a keystroke in a 50,000-line value is held to the lines it has to read. A
 * timing test would be a test of the machine; the measured figures are in
 * `AGENTS.md` under "Syntax highlighting".
 */

const WIDTH = 60;
/** The rows of an area tall enough to draw every line of a short value. */
const ROWS = 60;

/** `highlightCode()`, counting the lines its line lexer reads and the values it is handed whole. */
function counting(): {
  highlight: Highlighter;
  lexed: () => number;
  reset: () => void;
  whole: () => number;
} {
  let lexed = 0;
  let whole = 0;
  const lines: LineLexer = {
    ...highlightCode.lines,
    line: (text, state, next) => {
      lexed++;
      return highlightCode.lines.line(text, state, next);
    },
  };
  const highlight: Highlighter = Object.assign(
    (code: string, lang?: string): readonly HighlightSpan[] => {
      whole++;
      return highlightCode(code, lang);
    },
    { lines }
  );
  return {
    highlight,
    lexed: () => lexed,
    reset: () => {
      lexed = 0;
      whole = 0;
    },
    whole: () => whole,
  };
}

/** How a mount draws: the colour level and the theme its frames are rendered with. */
interface Look {
  colorLevel: 0 | 1 | 2 | 3;
  theme?: string;
}

function mount(
  props: Parameters<typeof TextArea>[0],
  height = ROWS,
  focus = true,
  look: Look = { colorLevel: 1 }
) {
  const area = TextArea({ props: { 'flex-grow': 1 }, ...props });
  const root = box({ 'flex-direction': 'column', height, width: WIDTH }, area);
  const term = createTestTerminal({ columns: WIDTH, rows: height });
  const input = createInput({ root, terminal: term.terminal });
  if (focus) {
    input.focus.focus(area);
  }
  const frame = (colorLevel: 0 | 1 | 2 | 3 = look.colorLevel): string[] =>
    renderToLines(root, {
      cascade: themedCascade(look.theme === undefined ? {} : { theme: look.theme }),
      colorLevel,
      height,
      width: WIDTH,
    });
  frame();
  return { area, frame, input, term };
}

describe('a text area over a long value, highlighted', () => {
  // a block comment opens and closes a few lines apart, and nothing else carries state
  const source = Array.from({ length: 50_000 }, (_, i) => `let v${i} = ${i};`);
  const value = source.join('\n');

  it('should lex the lines an edit changed, and not the value, for every kind of edit', async () => {
    const counts = counting();
    const text = new State(value);
    // in the middle of the value, which is where an edit costs the most to be wrong about
    const { frame, input, term } = mount({
      caret: { col: 6, line: 25_000 },
      highlight: counts.highlight,
      lang: 'ts',
      lineNumbers: true,
      value: text,
    });
    // the first lex reads every line once, and asks nothing of the whole-value function
    expect(counts.lexed()).toBe(50_000);
    expect(counts.whole()).toBe(0);

    await term.press(KEYS.pageDown);
    flush();
    frame();

    // typing, which changes one line and leaves every state as it was
    counts.reset();
    await term.press('x');
    flush();
    frame();
    expect(counts.lexed()).toBe(1);

    // Enter, which splits a line in two
    counts.reset();
    await term.press(KEYS.enter);
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(2);

    // Backspace over that break, which joins them again
    counts.reset();
    await term.press(KEYS.backspace);
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(2);

    // a paste of forty lines, which is forty lines new and none else
    counts.reset();
    await term.paste(Array.from({ length: 40 }, (_, i) => `let p${i} = ${i};`).join('\n'));
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(41);

    // and none of it asked for the whole value
    expect(counts.whole()).toBe(0);
    expect(text.get().split('\n')).toHaveLength(50_000 + 39);
    input.stop();
  });

  it('should read on only as far as a state differs, which is what a block comment costs', async () => {
    const counts = counting();
    const lines = [...source];
    lines[25_010] = '/* closes here */';
    const { frame, input, term } = mount({
      caret: { col: 0, line: 25_000 },
      highlight: counts.highlight,
      lang: 'ts',
      value: lines.join('\n'),
    });
    frame();
    // `/` changes nothing a later line starts in
    const lexedBy = async (key: string): Promise<number> => {
      counts.reset();
      await term.press(key);
      flush();
      frame();
      return counts.lexed();
    };
    expect(await lexedBy('/')).toBe(1);
    // `/*` opens a comment, which changes the state of every line to the one that
    // closes it -- the eleven from the caret's to that one's, and not the 25,000 after
    expect(await lexedBy('*')).toBe(11);
    // and taking the `*` out again puts them back as far
    expect(await lexedBy(KEYS.backspace)).toBe(11);
    expect(await lexedBy(KEYS.backspace)).toBe(1);
    input.stop();
  });
});

/** A small deterministic generator, so a failure is the same failure next time. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const EDITS = [KEYS.delete, ctrl('u'), ctrl('k'), ctrl('w')];

const KEYSTROKES: Record<string, string[]> = {
  diff: ['-', '+', ' ', '@', '--- a', '+++ b', 'x', KEYS.enter, KEYS.backspace],
  js: ['/', '*', '`', '${', '}', '{', "'", '"', '\\', 'a', ' ', KEYS.enter, KEYS.backspace, '.'],
  json: ['/', '*', '"', ':', '{', '}', ',', 'a', KEYS.enter, KEYS.backspace, ' '],
  markdown: [
    '```',
    '```json',
    '```sh',
    '~~~',
    '<!--',
    '-->',
    '*',
    '`',
    '[',
    '](u)',
    '# ',
    '"',
    '$x',
    'a',
    ' ',
    KEYS.enter,
    KEYS.backspace,
  ],
  ts: ['/', '*', '`', '${', '}', '{', "'", '\\', 'a', ' ', KEYS.enter, KEYS.backspace, 'type'],
  yaml: ['|', ':', '-', ' ', '  ', '#', 'a', '"', KEYS.enter, KEYS.backspace, '&x '],
};
const START: Record<string, string> = {
  diff: '--- a\n+++ b\n@@ -1 +1 @@\n-x\n+y',
  js: '/* a\n b */\nconst t = `x ${a + `y`} z`;\nfoo(/re/g);\nlet n = 42, m = null;\nclass K {}',
  json: '{\n  "a"\n  : 1,\n  /* c\n  */ "b": [true]\n}',
  markdown:
    '# T\n\n```json\n{ "k": 1,\n  "b": [] }\n```\n\n<!-- a\nb -->\nSome *em* **st** `c` [l](u).\n\n```sh\necho "$x"\n```\n- a\n',
  ts: 'type A = {\n  b: string;\n};\n/* x */ const c = `a\nb`;\nlet n: number = 42;\nfunction f() {}\nlet t = true;',
  yaml: 'a: |\n  text\n  more\nb: [1, 2]\nc:\n  - d: &x e\ne: true\nf: null\n',
};

/**
 * A seeded run of random edits, after each of which the area is held to draw what a
 * fresh one over the same value draws.
 *
 * @param lang - The language, which names the keystrokes and the start value.
 * @param look - How both areas are drawn, which decides what a difference can be seen in.
 * @param highlight - What lexes, `highlightCode()` unless a test wants to watch it.
 */
async function fuzz(
  lang: string,
  look: Look,
  highlight: Highlighter = highlightCode
): Promise<void> {
  const next = random(lang.length * 2654435761);
  const keys = KEYSTROKES[lang]!;
  const text = new State(START[lang]!);
  const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
  const edited = mount({ caret, highlight, lang, value: text }, ROWS, true, look);
  const history: string[] = [];
  for (let step = 0; step < 150; step++) {
    const pick = next();
    let key: string;
    if (pick < 0.12) {
      key = [KEYS.up, KEYS.down, KEYS.left, KEYS.right][Math.floor(next() * 4)]!;
    } else if (pick < 0.16) {
      // a paste, which replaces lines and leaves a different count
      await edited.term.paste(
        ['/* p', 'q */', 'z'].slice(0, 1 + Math.floor(next() * 3)).join('\n')
      );
      flush();
      continue;
    } else {
      key = [...keys, ...EDITS][Math.floor(next() * (keys.length + EDITS.length))]!;
    }
    history.push(JSON.stringify(key));
    await edited.term.press(key);
    flush();
    // the picture is read every few steps, so some edits arrive on top of others
    // the area has not drawn yet
    if (step % 3 === 0) {
      edited.frame();
    }
    const fresh = mount({ highlight, lang, value: text.get() }, ROWS, false, look);
    // drawn unfocused and with the caret past the last character, so the cell it
    // sits on is not one a token coloured: the caret layer paints over its cell
    const was = caret.get();
    const rows = text.get().split('\n');
    caret.set({ col: rows.at(-1)!.length, line: rows.length - 1 });
    flush();
    edited.area.onFocusChange?.(edited.area, false);
    expect(
      edited.frame(),
      `step ${step}: ${JSON.stringify(text.get())} after ${history.join(' ')}`
    ).toEqual(fresh.frame());
    fresh.input.stop();
    edited.area.onFocusChange?.(edited.area, true);
    caret.set(was);
    flush();
  }
  expect(strip(edited.frame().join('\n')).length).toBeGreaterThan(0);
  edited.input.stop();
}

describe('a text area whose highlighter is incremental', () => {
  it.each(Object.keys(START))(
    'should draw what a fresh area draws after any run of edits (%s)',
    (lang) => fuzz(lang, { colorLevel: 1 }),
    60_000
  );
});

describe('a text area drawn with a colour of its own for every token kind', () => {
  /**
   * Every kind a highlighter may name -- the names `TOKEN_ROLE` gives a role, which is
   * what `highlightCode()` emits for the languages fuzzed here, and the two that draw in
   * no role, `emphasis` and `strong` -- each with a
   * colour no other has. The default sheet shares them out among seven roles, so an area that drew a `constant` where a
   * `number` belonged drew the same picture, and the comparison above could not tell.
   */
  const KINDS = [...TOKEN_ROLE.keys()];
  // the two Markdown emits that a theme styles itself and no role does
  const OUTSIDE = ['emphasis', 'strong'];
  const colourOf = (i: number): string => `rgb(${40 + i * 10}, ${220 - i * 7}, ${(i * 53) % 256})`;
  const theme = [...KINDS, ...OUTSIDE]
    .map((kind, i) => `.sigil-token-${kind} { color: ${colourOf(i)}; }`)
    .join('\n');
  const look: Look = { colorLevel: 3, theme };
  /** The kinds each language's start value and keystrokes reach, which the run must still reach. */
  const MET: Record<string, string[]> = {
    diff: ['deleted', 'hunk', 'inserted', 'meta'],
    js: ['comment', 'constant', 'function', 'keyword', 'number', 'regexp', 'string', 'type'],
    json: ['comment', 'constant', 'invalid', 'number', 'property', 'string'],
    markdown: [
      'code',
      'comment',
      'emphasis',
      'heading',
      'link',
      'meta',
      'property',
      'strong',
      'string',
    ],
    ts: ['comment', 'constant', 'function', 'keyword', 'number', 'regexp', 'string', 'type'],
    yaml: ['comment', 'constant', 'number', 'property', 'string', 'variable'],
  };

  /** `highlightCode()`, writing down the names of the tokens it says. */
  function recording(names: Set<string>): Highlighter {
    const note = (spans: readonly HighlightSpan[]) => {
      for (const span of spans) {
        names.add(span.token);
      }
      return spans;
    };
    return Object.assign((code: string, lang?: string) => note(highlightCode(code, lang)), {
      lines: {
        ...highlightCode.lines,
        line: (text: string, state: unknown, next?: string) => {
          const done = highlightCode.lines.line(text, state, next);
          note(done.spans);
          return done;
        },
      },
    });
  }

  it('should draw every kind in a colour no other kind has', () => {
    const spans = (code: string): HighlightSpan[] => {
      const out: HighlightSpan[] = [];
      let at = 0;
      for (const [i, row] of code.split('\n').entries()) {
        out.push({ end: at + row.length, start: at, token: KINDS[i]! });
        at += row.length + 1;
      }
      return out;
    };
    const rows = KINDS.map(() => 'x');
    const { frame } = mount(
      { highlight: (code) => spans(code), value: rows.join('\n') },
      ROWS,
      false,
      look
    );
    const drawn = frame().slice(0, KINDS.length);
    // the foreground the row's `x` is drawn in, which is the whole of what a kind decides
    const colours = drawn.map((row) => /38;2;(\d+;\d+;\d+)/.exec(row)?.[1]);
    expect(colours.every((c) => c !== undefined)).toBe(true);
    expect(new Set(colours).size).toBe(KINDS.length);
  });

  it.each(Object.keys(START))(
    'should draw what a fresh area draws after any run of edits (%s)',
    async (lang) => {
      const names = new Set<string>();
      await fuzz(lang, look, recording(names));
      // a kind this sheet does not know would share the default colour with its
      // neighbours, which is the hole this is here to close
      expect([...names].filter((name) => ![...KINDS, ...OUTSIDE].includes(name))).toEqual([]);
      // and the run met the kinds it is here for, which a start value without a number
      // in it does not: `number` and `constant` share a role in the default sheet
      expect([...names]).toEqual(expect.arrayContaining(MET[lang]!));
    },
    60_000
  );
});

describe('a text area and a highlighter that cannot read a language a line at a time', () => {
  it('should ask for the whole value where the lexer has no state for the language', async () => {
    for (const lang of ['python', undefined]) {
      const counts = counting();
      const { frame, term } = mount({
        highlight: counts.highlight,
        lang,
        value: '# a\n\n```sh\necho "$x"\n```',
      });
      expect(counts.lexed(), String(lang)).toBe(0);
      expect(counts.whole(), String(lang)).toBe(1);
      counts.reset();
      await term.press('x');
      flush();
      frame();
      expect(counts.lexed(), String(lang)).toBe(0);
      expect(counts.whole(), String(lang)).toBe(1);
    }
  });

  it('should still take a plain function, as every seam always has', async () => {
    const asked: string[] = [];
    const { frame, term } = mount({
      highlight: (code) => {
        asked.push(code);
        return [];
      },
      value: 'a\nb',
    });
    await term.press('c');
    flush();
    frame();
    expect(asked).toEqual(['a\nb', 'a\nbc']);
  });

  it('should refuse lines that are not a line lexer', () => {
    const wrong = Object.assign(() => [], { lines: {} });
    expect(() => TextArea({ highlight: wrong as never })).toThrow(/lines to be a line lexer/);
  });
});

describe('a line that reads the line after it', () => {
  it('should draw a --- as a header only while a +++ follows it, whichever line was edited', async () => {
    const counts = counting();
    const { frame, term } = mount({
      highlight: counts.highlight,
      lang: 'diff',
      value: '--- a\n+++ b\n-x',
    });
    // the header is bold meta and a removed line is the error colour
    const header = frame()[0];
    expect(header).toBe(frame()[1]!.replace('+++ b', '--- a'));
    // delete the `+` at the start of line two: line one is a removed line now
    await term.press(KEYS.up, KEYS.home, KEYS.delete);
    flush();
    const fresh = mount(
      { highlight: highlightCode, lang: 'diff', value: '--- a\n++ b\n-x' },
      ROWS,
      false
    );
    expect(frame()[0]).not.toBe(header);
    expect(frame()[0]).toBe(fresh.frame()[0]);
    // and typing it back is a header again, which took the line above with it
    counts.reset();
    await term.press('+');
    flush();
    expect(frame()[0]).toBe(header);
    expect(counts.lexed()).toBeLessThanOrEqual(3);
  });
});

describe('a line lexer an app wrote', () => {
  /**
   * The smallest thing with state: a line that is only `<<<` opens a quoted block and
   * one that is only `>>>` closes it, and everything between is a string. The state is a
   * boolean, which needs no `equal()`, and nothing in it is `highlightCode()`'s.
   */
  const quoted: LineLexer<boolean> = {
    line: (text, inside) => {
      if (text === '<<<') {
        return { spans: [{ end: 3, start: 0, token: 'keyword' }], state: true };
      }
      if (text === '>>>') {
        return { spans: [{ end: 3, start: 0, token: 'keyword' }], state: false };
      }
      return {
        spans: inside && text.length > 0 ? [{ end: text.length, start: 0, token: 'string' }] : [],
        state: inside,
      };
    },
    start: () => false,
  };
  const wholeValue = (code: string): HighlightSpan[] => {
    const spans: HighlightSpan[] = [];
    let state = quoted.start() as boolean;
    let at = 0;
    for (const text of code.split('\n')) {
      const done = quoted.line(text, state);
      for (const span of done.spans) {
        spans.push({ ...span, end: at + span.end, start: at + span.start });
      }
      state = done.state;
      at += text.length + 1;
    }
    return spans;
  };

  it('should be driven a line at a time, and read the edit through its state', async () => {
    let lexed = 0;
    const highlight: Highlighter = Object.assign(wholeValue, {
      lines: {
        ...quoted,
        line: (text: string, state: unknown, next?: string) => {
          lexed++;
          return quoted.line(text, state as boolean, next);
        },
      },
    });
    const { frame, term } = mount({ highlight, value: 'a\nb\nc\n>>>\nd' });
    const plain = frame();
    expect(lexed).toBe(5);
    lexed = 0;
    // open the block on line one: lines two and three are in it, and the close on
    // line four leaves it, so line five is as it was and is not read
    await term.press('\u001b[1;5H', '<<<');
    flush();
    lexed = 0;
    await term.press(KEYS.enter);
    flush();
    expect(lexed).toBe(5);
    expect(frame()).not.toEqual(plain);
    const fresh = mount({ highlight, value: '<<<\na\nb\nc\n>>>\nd' }, ROWS, false);
    // every row but the caret's, which the caret layer paints over
    const without = (rows: string[]): string[] => rows.filter((_, row) => row !== 1);
    expect(without(frame())).toEqual(without(fresh.frame()));
    expect(frame()[2]).toContain(`${String.fromCharCode(0x1b)}[32m`);
  });
});

describe('a text area whose app handler throws on an edit', () => {
  it('should draw what a fresh area draws afterwards, for an edit that changed the line count', async () => {
    let boom = true;
    let now = '';
    const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
    const { area, frame, term } = mount({
      caret,
      highlight: highlightCode,
      lang: 'ts',
      onChange: (next) => {
        now = next;
        if (boom) {
          boom = false;
          throw new Error('app bug');
        }
      },
      value: 'a\n/* c\nd */\nconst x = 1;\nlet y = "s";',
    });
    // Enter splits a line, the handler throws, and the area is typed into after it
    await term.press(KEYS.enter).catch(() => undefined);
    flush();
    await term.press('z');
    await term.press(KEYS.down, 'q');
    flush();
    const rows = now.split('\n');
    caret.set({ col: rows.at(-1)!.length, line: rows.length - 1 });
    flush();
    area.onFocusChange?.(area, false);
    const fresh = mount({ highlight: highlightCode, lang: 'ts', value: now }, ROWS, false);
    expect(frame()).toEqual(fresh.frame());
  });
});

describe('a text area whose line lexer throws partway through an edit', () => {
  const value = 'a\nb\nconst x = 1;\nlet y = "s";\nlet z = 2;';

  /** `highlightCode()`, throwing when it is armed and reaches a line that says `const`. */
  function throwing(): { armed: { on: boolean; thrown: number }; highlight: Highlighter } {
    const armed = { on: false, thrown: 0 };
    const lines: LineLexer = {
      ...highlightCode.lines,
      line: (text, state, next) => {
        if (armed.on && text.startsWith('const')) {
          armed.thrown++;
          throw new Error('lexer bug');
        }
        return highlightCode.lines.line(text, state, next);
      },
    };
    return { armed, highlight: Object.assign(highlightCode.bind(null), { lines }) };
  }

  it('should draw what a fresh area draws after the next edit, which lexes everything', async () => {
    const { armed, highlight } = throwing();
    const text = new State(value);
    const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
    const { area, frame, term } = mount({ caret, highlight, lang: 'ts', value: text });
    // `/` opens nothing, and `*` makes the rest of the value a comment -- which the
    // lexer is stopped on the third line of, so the lines after it keep what they were
    await term.press('/');
    flush();
    armed.on = true;
    await term.press('*').catch(() => undefined);
    flush();
    armed.on = false;
    // the edit really was stopped partway, or what follows proves nothing
    expect(armed.thrown).toBe(1);
    // the next edit is on a line the stopped lexing never reached
    caret.set({ col: 10, line: 4 });
    flush();
    await term.press('q');
    flush();
    expect(text.get()).toBe('/*a\nb\nconst x = 1;\nlet y = "s";\nlet z = 2;q');
    const rows = text.get().split('\n');
    caret.set({ col: rows.at(-1)!.length, line: rows.length - 1 });
    flush();
    area.onFocusChange?.(area, false);
    const fresh = mount({ highlight: highlightCode, lang: 'ts', value: text.get() }, ROWS, false);
    expect(frame()).toEqual(fresh.frame());
  });

  it('should draw what a fresh area draws after the next edit, when a value the app wrote was the one that threw', async () => {
    const { armed, highlight } = throwing();
    const text = new State('a');
    const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
    const { area, frame, term } = mount({ caret, highlight, lang: 'ts', value: text });
    // the whole value is lexed again for a write the app made, and stopped on its third line
    armed.on = true;
    try {
      text.set('/*a\nb\nconst x = 1;\nlet y = "s";\nlet z = 2;');
      flush();
    } catch {
      // the throw is the point
    }
    armed.on = false;
    expect(armed.thrown).toBe(1);
    caret.set({ col: 10, line: 4 });
    flush();
    await term.press('q');
    flush();
    expect(text.get()).toBe('/*a\nb\nconst x = 1;\nlet y = "s";\nlet z = 2;q');
    const rows = text.get().split('\n');
    caret.set({ col: rows.at(-1)!.length, line: rows.length - 1 });
    flush();
    area.onFocusChange?.(area, false);
    const fresh = mount({ highlight: highlightCode, lang: 'ts', value: text.get() }, ROWS, false);
    expect(frame()).toEqual(fresh.frame());
  });
});

describe('a text area and a line lexer that is told what an edit did (SIG-1257)', () => {
  interface Told {
    first: number;
    inserted: number;
    lines: string[];
    removed: number;
    state: unknown;
  }

  /**
   * `highlightCode()`'s lexer with an `edited()` that writes down what it was told, and
   * answers `earlier` -- the first line above the edit it says may have changed.
   */
  function listening(earlier?: (told: Told) => unknown) {
    const told: Told[] = [];
    const read: string[] = [];
    /** What each line left, in the order the lines were read. */
    const left: unknown[] = [];
    const lines: LineLexer = {
      ...highlightCode.lines,
      // a copy of the lines, since the area changes the array it holds in place
      edited: (state, first, removed, inserted, all) => {
        const entry = { first, inserted, lines: [...all], removed, state };
        told.push(entry);
        return earlier?.(entry) as number | undefined;
      },
      line: (text, state, next) => {
        read.push(text);
        const done = highlightCode.lines.line(text, state, next);
        left.push(done.state);
        return done;
      },
    };
    return {
      highlight: Object.assign(highlightCode.bind(null), { lines }),
      left,
      read,
      told,
    };
  }

  it('should tell it the value as a replaced start state, when it first reads it', () => {
    const { highlight, told } = listening();
    mount({ highlight, lang: 'ts', value: 'a\nb\nc' });

    expect(told).toHaveLength(1);
    const [first] = told;
    expect(first).toMatchObject({ first: 0, inserted: 3, lines: ['a', 'b', 'c'], removed: 1 });
    // the state `start()` made, which the first line begins in
    expect(first?.state).toStrictEqual(highlightCode.lines.start('ts'));
  });

  it('should tell it each edit once, before a line of it is read, in the lines the edit replaced', async () => {
    const { highlight, read, told } = listening();
    const { frame, input, term } = mount({
      caret: { col: 1, line: 1 },
      highlight,
      lang: 'ts',
      value: 'a\nbc\nd',
    });
    frame();
    told.length = 0;
    read.length = 0;

    await term.press('x');
    flush();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ first: 1, inserted: 1, lines: ['a', 'bxc', 'd'], removed: 1 });

    // Enter splits a line in two: one line replaced by two
    await term.press(KEYS.enter);
    flush();
    expect(told.at(-1)).toMatchObject({
      first: 1,
      inserted: 2,
      lines: ['a', 'bx', 'c', 'd'],
      removed: 1,
    });

    // Backspace over the break joins them again: two replaced by one
    await term.press(KEYS.backspace);
    flush();
    expect(told.at(-1)).toMatchObject({
      first: 1,
      inserted: 1,
      lines: ['a', 'bxc', 'd'],
      removed: 2,
    });

    // a paste of three lines over one
    await term.paste('p\nq\nr');
    flush();
    expect(told.at(-1)).toMatchObject({ first: 1, inserted: 3, removed: 1 });
    frame();
    // told before anything was read for the edit: nothing was read that a call had not
    // been made for, and each edit read at least the line it changed
    expect(told).toHaveLength(4);
    expect(read.length).toBeGreaterThanOrEqual(4);
    input.stop();
  });

  it('should hand it the state the first replaced line began in, which is the one it made', async () => {
    const { highlight, left, told } = listening();
    const { input, term } = mount({
      caret: { col: 0, line: 2 },
      highlight,
      lang: 'ts',
      value: '/* a\nb\nc */\nd',
    });
    told.length = 0;
    await term.press('x');
    flush();
    // line 2 begins in what line 1 left, which is the second state the first read made
    expect(told[0]?.first).toBe(2);
    expect(told[0]?.state).toBe(left[1]);
    input.stop();
  });

  it('should tell it the whole value again when the app writes one', async () => {
    const { highlight, told } = listening();
    const text = new State('a');
    const { frame, input } = mount({ highlight, lang: 'ts', value: text });
    told.length = 0;

    text.set('x\ny');
    flush();
    frame();

    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ first: 0, inserted: 2, lines: ['x', 'y'], removed: 1 });
    input.stop();
  });

  it('should lex from the line it names above the edit, and stop at the edit as it always did', async () => {
    const { highlight, read, told } = listening((entry) =>
      entry.first >= 3 ? entry.first - 2 : undefined
    );
    const { frame, input, term } = mount({
      caret: { col: 0, line: 5 },
      highlight,
      lang: 'ts',
      value: 'a0;\na1;\na2;\na3;\na4;\na5;\na6;\na7;',
    });
    frame();
    read.length = 0;
    await term.press('x');
    flush();
    frame();

    expect(told.at(-1)).toMatchObject({ first: 5 });
    // the two lines above, the line typed on, and no more: nothing after it changed state
    expect(read).toStrictEqual(['a3;', 'a4;', 'xa5;']);
    input.stop();
  });

  it.each([
    ['at the edit', (told: Told) => told.first],
    ['past it', (told: Told) => told.first + 1],
    ['before the value', () => -1],
    ['not a number', () => 'a'],
    ['not a whole number', () => Number.NaN],
    ['nothing', () => undefined],
  ])('should lex from the edit when the lexer names a line %s', async (_, earlier) => {
    const { highlight, read } = listening(earlier as (told: Told) => unknown);
    const { frame, input, term } = mount({
      caret: { col: 0, line: 3 },
      highlight,
      lang: 'ts',
      value: 'a0;\na1;\na2;\na3;\na4;',
    });
    frame();
    read.length = 0;
    await term.press('x');
    flush();
    frame();
    expect(read).toStrictEqual(['xa3;']);
    input.stop();
  });

  it('should round a line it names that is not whole down to one that is', async () => {
    const { highlight, read } = listening((entry) => entry.first - 1.5);
    const { frame, input, term } = mount({
      caret: { col: 0, line: 3 },
      highlight,
      lang: 'ts',
      value: 'a0;\na1;\na2;\na3;\na4;',
    });
    frame();
    read.length = 0;
    await term.press('x');
    flush();
    frame();
    // 1.5 is line 1 and not line 2, which is above the edit and was asked for
    expect(read).toStrictEqual(['a1;', 'a2;', 'xa3;']);
    input.stop();
  });

  it('should not ask a lexer that has no edited() anything, which is every lexer written before it', async () => {
    const counts = counting();
    const { frame, input, term } = mount({
      caret: { col: 0, line: 1 },
      highlight: counts.highlight,
      lang: 'ts',
      value: 'a;\nb;\nc;',
    });
    frame();
    counts.reset();
    await term.press('x');
    flush();
    frame();
    expect(counts.lexed()).toBe(1);
    input.stop();
  });
});
