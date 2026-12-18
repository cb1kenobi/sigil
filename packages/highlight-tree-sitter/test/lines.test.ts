import { treeSitterHighlighter, type TreeSitterHighlighter } from '../src/index.js';
import { everything } from './helpers.js';
import { TextArea, type TextAreaCaret } from '@ttylabs/sigil/components';
import type { Highlighter, HighlightSpan, LineLexer } from '@ttylabs/sigil/components';
import { box, renderToLines } from '@ttylabs/sigil/element';
import { createInput } from '@ttylabs/sigil/input';
import { flush, State } from '@ttylabs/sigil/signals';
import { createTestTerminal, ctrl, KEYS } from '@ttylabs/sigil/testing';
import { themedCascade, TOKEN_ROLE } from '@ttylabs/sigil/theme';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Parser, Query } from 'web-tree-sitter';

/**
 * `lines`, which a text area reads a line at a time with the edit it made (SIG-1257).
 *
 * The area is the only reader, so it is what drives these: a keystroke is a real key
 * through a real area, and what is held to is what it draws and what the parser is asked.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

const WIDTH = 70;
const ROWS = 40;

/** A deterministic stream of numbers in [0, 1), so a failure is one that can be run again. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * Every kind a highlighter here may name, each with a color no other has, so that an
 * area that drew a `constant` where a `number` belonged draws a different picture.
 */
const KINDS = [...TOKEN_ROLE.keys(), 'emphasis', 'strong'];
const SHEET = KINDS.map(
  (kind, i) =>
    `.sigil-token-${kind} { color: rgb(${40 + i * 10}, ${220 - i * 7}, ${(i * 53) % 256}); }`
).join('\n');

interface Mounted {
  area: ReturnType<typeof TextArea>;
  frame: () => string[];
  input: ReturnType<typeof createInput>;
  term: ReturnType<typeof createTestTerminal>;
}

function mount(props: Parameters<typeof TextArea>[0], focus = true): Mounted {
  const area = TextArea({ props: { 'flex-grow': 1 }, ...props });
  const root = box({ 'flex-direction': 'column', height: ROWS, width: WIDTH }, area);
  const term = createTestTerminal({ columns: WIDTH, rows: ROWS });
  const input = createInput({ root, terminal: term.terminal });
  if (focus) {
    input.focus.focus(area);
  }
  const frame = (): string[] =>
    renderToLines(root, {
      cascade: themedCascade({ theme: SHEET }),
      colorLevel: 3,
      height: ROWS,
      width: WIDTH,
    });
  frame();
  return { area, frame, input, term };
}

/** A highlighter with its `lines` taken off, which a text area reads as a whole-value function. */
function whole(highlight: Highlighter): Highlighter {
  return (code, lang) => highlight(code, lang);
}

/** What an area calls a highlighter, counted. */
function counting(highlight: TreeSitterHighlighter): {
  edits: { first: number; inserted: number; removed: number }[];
  highlight: Highlighter;
  read: () => number;
  reset: () => void;
  wholeReads: () => number;
} {
  const edits: { first: number; inserted: number; removed: number }[] = [];
  let read = 0;
  let wholeReads = 0;
  const lines: LineLexer = {
    ...highlight.lines,
    edited: (state, first, removed, inserted, all) => {
      edits.push({ first, inserted, removed });
      return highlight.lines.edited?.(state, first, removed, inserted, all);
    },
    line: (text, state, next) => {
      read++;
      return highlight.lines.line(text, state, next);
    },
  };
  return {
    edits,
    highlight: Object.assign(
      (code: string, lang?: string): readonly HighlightSpan[] => {
        wholeReads++;
        return highlight(code, lang);
      },
      { lines }
    ),
    read: () => read,
    reset: () => {
      edits.length = 0;
      read = 0;
      wholeReads = 0;
    },
    wholeReads: () => wholeReads,
  };
}

const KEYSTROKES: Record<string, string[]> = {
  bash: ['`', '"', "'", '$(', '${', ')', '}', '<<EOF', 'EOF', '#', ' ', 'a', '|', KEYS.enter],
  diff: ['-', '+', ' ', '@', '--- a', '+++ b', 'x', KEYS.enter, KEYS.backspace],
  javascript: ['/', '*', '`', '${', '}', '{', "'", '"', '\\', 'a', ' ', '=> ', KEYS.enter, '.'],
  json: ['/', '*', '"', ':', '{', '}', ',', 'a', KEYS.enter, ' ', '['],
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
    '> ',
    '- ',
    'a',
    ' ',
    KEYS.enter,
  ],
  typescript: ['/', '*', '`', '${', '}', '{', "'", '\\', 'a', ' ', ': ', 'type ', KEYS.enter],
  yaml: ['|', ':', '-', ' ', '  ', '#', 'a', '"', '&x ', KEYS.enter, '[', ']'],
};

const START: Record<string, string> = {
  bash: '#!/bin/bash\nexport A="x $(date)"\nif [ -f a ]; then\n  cat <<EOF\nhi $A\nEOF\nfi\necho \'q\' | grep a\n',
  diff: 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-x\n+y\n z\n',
  javascript:
    '/* a\n b */\nconst t = `x ${a + `y`} z`;\nfoo(/re/g);\nconst o = {\n  key:\n    value,\n};\nclass K { m() {} }\n',
  json: '{\n  "a"\n  : 1,\n  "b": [true, null],\n  "c": { "d": "e" }\n}\n',
  markdown:
    '# T\n\nSome *em* and **st** and `c` and [l](u).\n\n```json\n{ "k": 1,\n  "b": [] }\n```\n\n> quoted *text*\n\n- a\n- b `code`\n\n```sh\necho "$x"\n```\n\nlast\n',
  typescript:
    'type A = {\n  b: string;\n};\n/* x */ const c = `a\nb`;\nlet n: number = 42;\nfunction f<T>(a: T): T { return a; }\nconst o = {\n  key:\n    () => 1,\n};\n',
  yaml: 'a: |\n  text\n  more\nb: [1, 2]\nc:\n  - d: &x e\n  - "f"\ne: true\n',
};

const LANG: Record<string, string> = {
  bash: 'sh',
  diff: 'diff',
  javascript: 'js',
  json: 'json',
  markdown: 'md',
  typescript: 'ts',
  yaml: 'yaml',
};

const EDITS = [KEYS.delete, KEYS.backspace, ctrl('u'), ctrl('k'), ctrl('w')];

describe('a text area reading the highlighter a line at a time', () => {
  it.each(Object.keys(START))(
    'should draw what a whole read draws after any run of edits (%s)',
    async (name) => {
      const lang = LANG[name] as string;
      const highlight = await treeSitterHighlighter({
        languages:
          name === 'markdown' ? ['markdown', 'javascript', 'json', 'bash'] : [name as 'typescript'],
      });
      const next = random(name.length * 2654435761);
      const keys = KEYSTROKES[name] as string[];
      const text = new State(START[name] as string);
      const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
      const lined = mount({ caret, highlight, lang, value: text });
      const history: string[] = [];
      for (let step = 0; step < 120; step++) {
        const pick = next();
        let key: string;
        if (pick < 0.15) {
          key = [KEYS.up, KEYS.down, KEYS.left, KEYS.right][Math.floor(next() * 4)] as string;
        } else if (pick < 0.2) {
          // a paste, which replaces lines and leaves a different count
          await lined.term.paste(
            ['/* p', 'q */', 'z'].slice(0, 1 + Math.floor(next() * 3)).join('\n')
          );
          flush();
          history.push('paste');
          continue;
        } else {
          key = [...keys, ...EDITS][Math.floor(next() * (keys.length + EDITS.length))] as string;
        }
        history.push(JSON.stringify(key));
        await lined.term.press(key);
        flush();
        // the picture is read every few steps, so some edits arrive on top of others
        // the area has not drawn yet
        if (step % 3 === 0) {
          lined.frame();
        }
        // a fresh highlighter has no tree, so what it says is a whole read of the value
        const fresh = await treeSitterHighlighter({
          languages:
            name === 'markdown'
              ? ['markdown', 'javascript', 'json', 'bash']
              : [name as 'typescript'],
        });
        const reference = mount({ highlight: whole(fresh), lang, value: text.get() }, false);
        // drawn unfocused and with the caret past the last character, so the cell it
        // sits on is not one a token colored: the caret layer paints over its cell
        const was = caret.get();
        const rows = text.get().split('\n');
        caret.set({ col: (rows.at(-1) as string).length, line: rows.length - 1 });
        flush();
        lined.area.onFocusChange?.(lined.area, false);
        expect(
          lined.frame(),
          `step ${step}: ${JSON.stringify(text.get())} after ${history.join(' ')}`
        ).toEqual(reference.frame());
        reference.input.stop();
        fresh.dispose();
        lined.area.onFocusChange?.(lined.area, true);
        caret.set(was);
        flush();
      }
      lined.input.stop();
      highlight.dispose();
    },
    120_000
  );
});

/** A long TypeScript value: one statement a line, nothing carried over a line break. */
function longValue(count: number): string {
  return Array.from({ length: count }, (_, i) => `const v${i} = f(${i}, 'a${i}'); // c${i}`).join(
    '\n'
  );
}

describe('a text area that hands the highlighter its edits', () => {
  it('should hand the parser the last tree and ask nothing of the whole-value function', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const counts = counting(highlight);
    const { frame, input, term } = mount({
      caret: { col: 6, line: 250 },
      highlight: counts.highlight,
      lang: 'ts',
      value: longValue(500),
    });
    // the first read is a whole parse, and the area asked for nothing but the lines
    expect(counts.edits).toStrictEqual([{ first: 0, inserted: 500, removed: 1 }]);
    expect(counts.wholeReads()).toBe(0);

    const parse = vi.spyOn(Parser.prototype, 'parse');
    counts.reset();
    await term.press('x');
    flush();
    frame();

    // one edit, of the line the caret is on, and the tree of the value before it
    expect(counts.edits).toStrictEqual([{ first: 250, inserted: 1, removed: 1 }]);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse.mock.calls[0]?.[1]).not.toBeNull();
    expect(counts.wholeReads()).toBe(0);
    input.stop();
    highlight.dispose();
  });

  it('should ask the query about the lines the edit reached and read those lines and no more', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const counts = counting(highlight);
    const value = longValue(500);
    const { frame, input, term } = mount({
      caret: { col: 6, line: 250 },
      highlight: counts.highlight,
      lang: 'ts',
      value,
    });
    expect(counts.read()).toBe(500);

    const captures = vi.spyOn(Query.prototype, 'captures');
    counts.reset();
    await term.press('x');
    flush();
    frame();

    expect(counts.read()).toBeLessThanOrEqual(3);
    expect(captures).toHaveBeenCalledTimes(1);
    const { startIndex, endIndex } = captures.mock.calls[0]?.[1] ?? {};
    // a line or two of five hundred, which is what a keystroke costs
    expect((endIndex ?? Infinity) - (startIndex ?? 0)).toBeLessThan(200);
    expect(startIndex).toBeLessThanOrEqual(value.split('\n').slice(0, 250).join('\n').length + 7);

    // a line broken in two, a join and a paste
    for (const act of [
      () => term.press(KEYS.enter),
      () => term.press(KEYS.backspace),
      () => term.paste('let a = 1;\nlet b = 2;\nlet c = 3;'),
    ]) {
      counts.reset();
      captures.mockClear();
      await act();
      flush();
      frame();
      expect(counts.read()).toBeLessThanOrEqual(6);
      expect(captures).toHaveBeenCalledTimes(1);
      const range = captures.mock.calls[0]?.[1] ?? {};
      expect((range.endIndex ?? Infinity) - (range.startIndex ?? 0)).toBeLessThan(400);
    }
    input.stop();
    highlight.dispose();
  });

  it('should read on as far as an edit changed what the lines below say, and stop there', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const counts = counting(highlight);
    const lines = longValue(200).split('\n');
    lines[110] = '/* closes here */';
    const { frame, input, term } = mount({
      caret: { col: 0, line: 100 },
      highlight: counts.highlight,
      lang: 'ts',
      value: lines.join('\n'),
    });
    const lexedBy = async (key: string): Promise<number> => {
      counts.reset();
      await term.press(key);
      flush();
      frame();
      return counts.read();
    };
    // `/` changes nothing the lines below say
    expect(await lexedBy('/')).toBeLessThanOrEqual(2);
    // `/*` opens a comment, which is every line down to the one that closes it, and not the 90 after
    const opened = await lexedBy('*');
    expect(opened).toBeGreaterThanOrEqual(11);
    expect(opened).toBeLessThan(30);
    // and taking the `*` out again puts them back as far
    const closed = await lexedBy(KEYS.backspace);
    expect(closed).toBeGreaterThanOrEqual(11);
    expect(closed).toBeLessThan(30);
    input.stop();
    highlight.dispose();
  });

  it('should read again a line above the edit, when what it says depends on what was typed', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['javascript'] });
    const counts = counting(highlight);
    const text = new State('const o = {\n  foo:\n    bar,\n};\n');
    const { area, frame, input, term } = mount({
      caret: { col: 7, line: 2 },
      highlight: counts.highlight,
      lang: 'js',
      value: text,
    });
    // `(pair key: ... value: (arrow_function))` colors a key by its value, a line above it
    await term.press(KEYS.backspace);
    await term.press(KEYS.backspace);
    await term.press(KEYS.backspace);
    flush();
    const frameBefore = frame()[1];
    counts.reset();
    await term.paste('() => 1');
    flush();
    frame();
    expect(text.get()).toBe('const o = {\n  foo:\n    () => 1,\n};\n');
    // the line `foo:` is on, which is above the line that was typed on, and is a
    // function now: the picture is what a fresh area over the same value draws
    expect(counts.read()).toBeGreaterThanOrEqual(2);
    const fresh = await treeSitterHighlighter({ languages: ['javascript'] });
    const reference = mount({ highlight: whole(fresh), lang: 'js', value: text.get() }, false);
    area.onFocusChange?.(area, false);
    flush();
    expect(frame()[1]).toEqual(reference.frame()[1]);
    expect(frame()[1]).not.toEqual(frameBefore);
    reference.input.stop();
    fresh.dispose();
    input.stop();
    highlight.dispose();
  });

  it('should keep every line right after lines come and go above it', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const text = new State(longValue(60));
    const caret = new State<TextAreaCaret>({ col: 0, line: 5 });
    const lined = mount({ caret, highlight, lang: 'ts', value: text });
    const check = async (label: string): Promise<void> => {
      const fresh = await treeSitterHighlighter({ languages: ['typescript'] });
      const reference = mount({ highlight: whole(fresh), lang: 'ts', value: text.get() }, false);
      lined.area.onFocusChange?.(lined.area, false);
      const was = caret.get();
      const rows = text.get().split('\n');
      caret.set({ col: (rows.at(-1) as string).length, line: rows.length - 1 });
      flush();
      expect(lined.frame(), label).toEqual(reference.frame());
      lined.area.onFocusChange?.(lined.area, true);
      caret.set(was);
      flush();
      reference.input.stop();
      fresh.dispose();
    };
    // lines added above, then a line far below edited: its state is one the area kept from before
    for (let i = 0; i < 4; i++) {
      await lined.term.press(KEYS.enter);
    }
    flush();
    lined.frame();
    await check('after four lines above');
    caret.set({ col: 3, line: 50 });
    flush();
    await lined.term.press('/');
    await lined.term.press('*');
    flush();
    lined.frame();
    await check('a comment opened far below the lines added');
    for (let i = 0; i < 3; i++) {
      await lined.term.press(KEYS.backspace);
    }
    flush();
    lined.frame();
    await check('and taken out again');
    lined.input.stop();
    highlight.dispose();
  });
});

describe('a Markdown value read a line at a time', () => {
  /** Sixty paragraphs and a fenced block after each fifth, which is about 10 KB. */
  function document(): string {
    const parts: string[] = [];
    for (let i = 0; i < 60; i++) {
      parts.push(`Paragraph ${i} has *emphasis*, **strong text**, \`code\` and [a link](u${i}).`);
      if (i % 5 === 4) {
        parts.push('```json\n{ "key": ' + i + ', "list": [true, null] }\n```');
      }
    }
    return parts.join('\n\n');
  }

  it('should read the paragraph typed in and not the paragraphs around it', async () => {
    const highlight = await treeSitterHighlighter({
      languages: ['markdown', 'json'],
    });
    const counts = counting(highlight);
    const value = document();
    const { frame, input, term } = mount({
      caret: { col: 10, line: 60 },
      highlight: counts.highlight,
      lang: 'md',
      value,
    });
    const captures = vi.spyOn(Query.prototype, 'captures');
    const matches = vi.spyOn(Query.prototype, 'matches');
    counts.reset();
    await term.press('x');
    flush();
    frame();

    expect(counts.wholeReads()).toBe(0);
    expect(counts.read()).toBeLessThanOrEqual(3);
    // the block grammar is asked about a paragraph's worth of the document, and so is
    // the injections query: neither is asked about all 10 KB
    const asked = [...captures.mock.calls, ...matches.mock.calls].map(([, range]) => range);
    expect(asked.length).toBeGreaterThan(0);
    for (const range of asked) {
      if (range?.startIndex !== undefined && range.endIndex !== undefined) {
        expect(range.endIndex - range.startIndex).toBeLessThan(value.length / 5);
      }
    }
    input.stop();
    highlight.dispose();
  });

  /**
   * A paragraph of three lines with a strong span over the break, among well over 4,096
   * characters of short paragraphs and no heading: nothing but the paragraph itself is
   * near enough to be the window, so an edit at the end of a line has to be asked of
   * the line it is on.
   */
  function middleParagraph(): string {
    const filler = (n: number): string =>
      Array.from({ length: n }, (_, i) => `Filler ${i} goes on.`).join('\n\n');
    return `${filler(150)}\n\nSome **bold text that\nruns over more than\none line** break.\n\n${filler(150)}\n`;
  }

  it('should paint the line above a paragraph split at the end of a line, in a long document with no heading', async () => {
    const text = middleParagraph();
    expect(text.length).toBeGreaterThan(4096);
    const edited = text.replace('runs over more than\n', 'runs over more than\n\n');
    const a = await treeSitterHighlighter({ languages: ['markdown'] });
    const b = await treeSitterHighlighter({ languages: ['markdown'] });
    a(text, 'md');
    const got = a(edited, 'md');
    const want = b(edited, 'md');
    expect(got).toStrictEqual(want);
    a.dispose();
    b.dispose();
  });

  it('should paint every line of a paragraph the area split, in a long document with no heading', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['markdown'] });
    const text = new State(middleParagraph());
    const lined = mount({ caret: { col: 0, line: 302 }, highlight, lang: 'md', value: text });
    // a break at the start of the third line, which is the end of the second: the paragraph is two paragraphs
    await lined.term.press(KEYS.enter);
    flush();
    expect(text.get()).toContain('runs over more than\n\none line');
    const fresh = await treeSitterHighlighter({ languages: ['markdown'] });
    const reference = mount(
      { caret: { col: 0, line: 303 }, highlight: whole(fresh), lang: 'md', value: text.get() },
      false
    );
    lined.area.onFocusChange?.(lined.area, false);
    flush();
    expect(lined.frame().map((row) => row.trimEnd())).toEqual(
      reference.frame().map((row) => row.trimEnd())
    );
    lined.input.stop();
    reference.input.stop();
    highlight.dispose();
    fresh.dispose();
  });

  it('should still read a fence whose opening line changed, since the language is its own', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['markdown', 'json'] });
    const text = new State('# T\n\n```json\n{ "k": 1 }\n```\n\nafter\n');
    const lined = mount({ highlight, lang: 'md', value: text, caret: { col: 7, line: 2 } });
    // `json` becomes `jsonx`, which is no language, so the body is a plain code block
    await lined.term.press('x');
    flush();
    const fresh = await treeSitterHighlighter({ languages: ['markdown', 'json'] });
    const reference = mount({ highlight: whole(fresh), lang: 'md', value: text.get() }, false);
    lined.area.onFocusChange?.(lined.area, false);
    flush();
    expect(lined.frame().map((row) => row.trimEnd())).toEqual(
      reference.frame().map((row) => row.trimEnd())
    );
    lined.input.stop();
    reference.input.stop();
    highlight.dispose();
    fresh.dispose();
  });
});

describe('the lines of a highlighter', () => {
  it('should answer no state for a language it has no grammar for, and for none', async () => {
    const highlight = await everything();

    expect(highlight.lines.start('python')).toBeUndefined();
    expect(highlight.lines.start(undefined)).toBeUndefined();
    expect(highlight.lines.start('ts')).toBeDefined();
    // the names a fence or an extension goes by are read as they are by the function
    expect(highlight.lines.start('mts')).toBeDefined();
  });

  it('should say a line has the spans a whole read gives it, in its own offsets', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const code = '/* a\nb */ let x = 1;\n';
    const lines = code.split('\n');
    const start = highlight.lines.start('ts');
    highlight.lines.edited?.(start, 0, 1, lines.length, lines);

    const first = highlight.lines.line(lines[0] as string, start);
    // the comment runs on over the break, which is one past the line's end
    expect(first.spans).toStrictEqual([{ end: 5, start: 0, token: 'comment' }]);
    const second = highlight.lines.line(lines[1] as string, first.state);
    expect(second.spans[0]).toStrictEqual({ end: 4, start: 0, token: 'comment' });
    expect(second.spans.map((span) => span.token)).toStrictEqual(['comment', 'keyword', 'number']);
    highlight.dispose();
  });

  it('should answer for every line the area replaced, though the edit changed only one of them', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const before = ['let a = 1;', 'let b = 2;', 'let c = 3;', 'let d = 4;'];
    const after = ['let a = 1;', 'let bb = 22;', 'let c = 3;', 'let d = 4;'];
    const start = highlight.lines.start('ts');
    highlight.lines.edited?.(start, 0, 1, before.length, before);
    // three lines selected and pasted over with the same three, one of them different
    highlight.lines.edited?.(start, 0, 3, 3, after);

    const whole = treeSitterHighlighter({ languages: ['typescript'] });
    const reference = (await whole)(after.join('\n'), 'ts');
    let state = start;
    let offset = 0;
    const got: HighlightSpan[] = [];
    for (const [row, text] of after.slice(0, 3).entries()) {
      const done = highlight.lines.line(text, state);
      expect(done.spans.length, `line ${row}`).toBeGreaterThan(0);
      for (const span of done.spans) {
        got.push({ end: span.end + offset, start: span.start + offset, token: span.token });
      }
      state = done.state;
      offset += text.length + 1;
    }
    const inThree = reference.filter((span) => span.end <= offset - 1);
    expect(got).toStrictEqual(inThree);
    highlight.dispose();
    (await whole).dispose();
  });

  it('should read the whole value again when what it holds disagrees with an edit on the first line', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const before = ['let a = 1;', 'let b = 2;', 'let c = 3;', 'let d = 4;'];
    const after = [
      'let a = 10;',
      'let b = 2;',
      'let c = 3;',
      'let d = 4;',
      'let e = 5;',
      'let f = 6;',
    ];
    const start = highlight.lines.start('ts');
    highlight.lines.edited?.(start, 0, 1, before.length, before);
    // the session holds four lines and the area six: an edit it missed, then one on line 0
    highlight.lines.edited?.(start, 0, 1, 1, after);

    const whole = await treeSitterHighlighter({ languages: ['typescript'] });
    const reference = whole(after.join('\n'), 'ts');
    let state = start;
    let offset = 0;
    const got: HighlightSpan[] = [];
    for (const [row, text] of after.entries()) {
      const done = highlight.lines.line(text, state);
      expect(done.spans.length, `line ${row}`).toBeGreaterThan(0);
      for (const span of done.spans) {
        got.push({ end: span.end + offset, start: span.start + offset, token: span.token });
      }
      state = done.state;
      offset += text.length + 1;
    }
    expect(got).toStrictEqual(reference);
    highlight.dispose();
    whole.dispose();
  });

  it('should say two states differ only when the last edit is why', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const code = 'a;\nb;\nc;';
    const lines = code.split('\n');
    const start = highlight.lines.start('ts');
    highlight.lines.edited?.(start, 0, 1, 3, lines);
    const first = highlight.lines.line('a;', start);
    const second = highlight.lines.line('b;', first.state);
    const before = second.state;

    // an edit that changed only the first line: nothing below says anything different
    highlight.lines.edited?.(first.state, 0, 1, 1, lines);
    const again = highlight.lines.line('a;', start);
    expect(highlight.lines.equal?.(again.state, first.state)).toBe(true);
    expect(highlight.lines.equal?.(highlight.lines.line('b;', again.state).state, before)).toBe(
      true
    );
    highlight.dispose();
  });

  it('should free the trees it holds when disposed, and answer nothing after', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const code = 'let a = 1;';
    const start = highlight.lines.start('ts');
    highlight.lines.edited?.(start, 0, 1, 1, [code]);
    expect(highlight.lines.line(code, start).spans.length).toBeGreaterThan(0);

    highlight.dispose();

    expect(highlight.lines.start('ts')).toBeUndefined();
    expect(highlight.lines.edited?.(start, 0, 1, 1, [code])).toBeUndefined();
  });

  it('should answer a line it was not made for with no spans, so an area written to after dispose still reads', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['json'] });
    const text = new State('{"a": 1}');
    const { area, frame, input } = mount({ highlight, lang: 'json', value: text });
    highlight.dispose();

    // the area asks `start()` again for a whole write, and is told there is nothing
    text.set('{"b": 2}');
    flush();
    expect(frame().join('\n')).toContain('"b"');
    expect(highlight.lines.line('x', undefined as never).spans).toStrictEqual([]);
    expect(area).toBeDefined();
    input.stop();
  });
});
