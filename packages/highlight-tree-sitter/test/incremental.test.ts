import { advance, cutLines, editBetween, shiftEdit, splice } from '../src/edit.js';
import { type BuiltInLanguage, treeSitterHighlighter } from '../src/index.js';
import { everything, said } from './helpers.js';
import type { HighlightSpan } from '@ttylabs/sigil/components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Parser, Query } from 'web-tree-sitter';

// The queries of one call have a deadline, and a read that reaches it says less than
// a whole read does. A loaded machine can pause one for that long, so the clock stands
// still here (SIG-1443). `budget.test.ts` is what holds the deadline.
beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A deterministic stream of numbers in [0, 1), so a failure is one that can be run again. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const TS = [
  '// a module',
  "import { a } from './a.js';",
  '',
  'interface Point { x: number; y?: string }',
  '',
  'export async function load<T extends Point>(path: string, n = 3): Promise<T[]> {',
  '  const re = /ab+c/gi;',
  '  const text = `x ${n} y`;',
  '  if (n > 0 && this.ok) {',
  '    return path.split(re).map((part) => fetch(part, { default: 1 }));',
  '  }',
  '  /* a block',
  '     comment */',
  '  console.log(MAX, true, null, new Map());',
  '}',
  '',
].join('\n');

const SAMPLES: readonly (readonly [
  lang: string,
  code: string,
  languages: readonly BuiltInLanguage[],
])[] = [
  ['ts', TS, ['typescript']],
  ['json', '{\n  "a": 1,\n  "b": [true, null, "x"],\n  "c": { "d": 1.5e3 }\n}\n', ['json']],
  ['yaml', '# c\nname: foo\nlist:\n  - a: 1\n  - "b"\nanchors: &x [1, true, null]\n', ['yaml']],
  [
    'sh',
    '#!/bin/sh\nexport FOO="bar $BAZ"\nif [ -f x ]; then echo \'ok\' | grep -v foo; fi\n',
    ['bash'],
  ],
  [
    'md',
    '# Title\n\nSome *emph* and `code`.\n\n```js\nconst a = 1;\n```\n\n- item\n',
    ['markdown', 'javascript'],
  ],
  ['diff', 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-old\n+new\n ctx\n', ['diff']],
];

/** One random edit of a text: insert, delete, or replace a few characters. */
function mutate(text: string, next: () => number): string {
  const pieces = [
    'a',
    ' ',
    '\n',
    '{',
    '}',
    '"',
    '`',
    '/',
    '*',
    '(',
    ')',
    '1',
    ': ',
    '# ',
    '\u{1F600}',
  ];
  const at = Math.floor(next() * (text.length + 1));
  const piece = pieces[Math.floor(next() * pieces.length)] as string;
  const kind = next();
  if (kind < 0.5) {
    return text.slice(0, at) + piece + text.slice(at);
  }
  if (kind < 0.85) {
    return text.slice(0, at) + text.slice(at + 1 + Math.floor(next() * 3));
  }
  return text.slice(0, at) + piece + text.slice(at + 2);
}

describe('incremental highlighting', () => {
  it('should say what a whole read says, after every edit', async () => {
    for (const [lang, start, languages] of SAMPLES) {
      const incremental = await treeSitterHighlighter({ languages });
      const next = random(lang.length * 7919);
      let text = start;
      for (let i = 0; i < 40; i++) {
        text = mutate(text, next);
        const got = incremental(text, lang);
        // a highlighter made fresh has no tree to reuse, so what it says is a whole read
        const fresh = await treeSitterHighlighter({ languages });
        const whole = fresh(text, lang);
        fresh.dispose();
        expect(got, `${lang} after ${i + 1} edits: ${JSON.stringify(text)}`).toStrictEqual(whole);
      }
      incremental.dispose();
    }
  }, 60_000);

  it('should say what a whole read says of a long Markdown document, after every edit', async () => {
    const parts: string[] = [];
    for (let i = 0; i < 30; i++) {
      parts.push(`Paragraph ${i} has *emphasis*, **strong** and \`code\` and [a link](u${i}).`);
      if (i % 5 === 4) {
        parts.push(`\`\`\`json\n{ "key": ${i}, "list": [true, null] }\n\`\`\``);
      }
      if (i % 7 === 6) {
        parts.push('- a\n- b\n- c');
      }
    }
    const incremental = await treeSitterHighlighter({ languages: ['markdown', 'json'] });
    const next = random(97);
    let text = parts.join('\n\n');
    incremental(text, 'md');
    for (let i = 0; i < 60; i++) {
      text = mutate(text, next);
      const fresh = await treeSitterHighlighter({ languages: ['markdown', 'json'] });
      const whole = fresh(text, 'md');
      fresh.dispose();
      expect(incremental(text, 'md'), `after ${i + 1} edits`).toStrictEqual(whole);
    }
    incremental.dispose();
  }, 60_000);

  it('should say what a whole read says of a long Markdown document with no heading, after a break or a mark at a line boundary', async () => {
    // Over 4,096 characters in one section, so no node but a paragraph is near enough to
    // be the window, and paragraphs of three lines with a strong span over their breaks
    const parts = Array.from(
      { length: 60 },
      (_, i) =>
        `Paragraph ${i} has **strong text\nthat runs over\nthree lines** and *an emphasis* too.`
    );
    let text = parts.join('\n\n');
    expect(text.length).toBeGreaterThan(4096);
    const incremental = await treeSitterHighlighter({ languages: ['markdown'] });
    const next = random(4097);
    incremental(text, 'md');
    for (let i = 0; i < 80; i++) {
      const rows = text.split('\n');
      const row = Math.floor(next() * rows.length);
      const start = rows.slice(0, row).reduce((sum, line) => sum + line.length + 1, 0);
      const end = start + (rows[row] as string).length;
      const pick = next();
      if (pick < 0.3) {
        text = text.slice(0, end) + '\n' + text.slice(end);
      } else if (pick < 0.55) {
        text = text.slice(0, start) + '\n' + text.slice(start);
      } else if (pick < 0.75) {
        text = text.slice(0, end) + '**' + text.slice(end);
      } else if (pick < 0.9 && end < text.length) {
        // a break taken out, which joins two lines
        text = text.slice(0, end) + text.slice(end + 1);
      } else {
        text = text.slice(0, start) + '*' + text.slice(start);
      }
      const fresh = await treeSitterHighlighter({ languages: ['markdown'] });
      const whole = fresh(text, 'md');
      fresh.dispose();
      expect(incremental(text, 'md'), `after ${i + 1} edits`).toStrictEqual(whole);
    }
    incremental.dispose();
  }, 60_000);

  it('should ask both queries about the paragraph typed in, and not about the document', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['markdown', 'json'] });
    const paragraphs = Array.from(
      { length: 200 },
      (_, i) => `Paragraph ${i} with *emphasis* and \`code\`.`
    );
    const code = paragraphs.join('\n\n');
    highlight(code, 'md');
    const captures = vi.spyOn(Query.prototype, 'captures');
    const matches = vi.spyOn(Query.prototype, 'matches');
    const at = code.indexOf('Paragraph 100');

    highlight(code.slice(0, at) + 'x' + code.slice(at), 'md');

    for (const call of [...captures.mock.calls, ...matches.mock.calls]) {
      const { startIndex, endIndex } = call[1] ?? {};
      // a paragraph or two of two hundred
      expect((endIndex ?? Infinity) - (startIndex ?? 0)).toBeLessThan(400);
    }
    expect(captures).toHaveBeenCalled();
    expect(matches).toHaveBeenCalled();
    highlight.dispose();
  });

  it('should say what a whole read says when the edit is one line of many', async () => {
    const incremental = await treeSitterHighlighter({ languages: ['typescript'] });
    const next = random(42);
    let lines = Array.from({ length: 300 }, (_, i) => `const v${i} = f(${i}, 'a${i}'); // c${i}`);
    incremental(lines.join('\n'), 'ts');
    const openers = ['const x = (', "'open", '/* ', 'a / b / c', '}', '`', '// '];

    for (let i = 0; i < 30; i++) {
      const at = Math.floor(next() * lines.length);
      lines = lines.with(at, (openers[i % openers.length] as string) + (lines[at] ?? ''));
      const text = lines.join('\n');
      const fresh = await treeSitterHighlighter({ languages: ['typescript'] });
      const whole = fresh(text, 'ts');
      fresh.dispose();
      expect(incremental(text, 'ts'), `edit ${i}`).toStrictEqual(whole);
    }
    incremental.dispose();
  }, 60_000);

  it('should read again a key whose color depends on the value, which is a line away', async () => {
    // `(pair key: (property_identifier) @function.method value: (arrow_function))`: the
    // edit is in the value, and what changes is the key's color, on another line
    const incremental = await treeSitterHighlighter({ languages: ['javascript'] });
    const pairs: [string, string][] = [
      ['const o = {\n  foo:\n    bar,\n};', 'const o = {\n  foo:\n    () => 1,\n};'],
      ['const o = {\n  foo:\n    () => 1,\n};', 'const o = {\n  foo:\n    bar,\n};'],
      ['x = {\n  foo:\n    function () {},\n};', 'x = {\n  foo:\n    bar,\n};'],
    ];

    for (const [before, after] of pairs) {
      incremental(before, 'js');
      const fresh = await treeSitterHighlighter({ languages: ['javascript'] });
      expect(incremental(after, 'js'), after).toStrictEqual(fresh(after, 'js'));
      fresh.dispose();
    }
    expect(
      said(
        'const o = {\n  foo:\n    () => 1,\n};',
        incremental('const o = {\n  foo:\n    () => 1,\n};', 'js')
      )
    ).toContainEqual(['foo', 'function']);
    incremental.dispose();
  });

  it('should reuse the tree of the last value rather than parsing the next from nothing', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const parse = vi.spyOn(Parser.prototype, 'parse');

    highlight(TS, 'ts');
    highlight(`${TS}// more`, 'ts');

    expect(parse).toHaveBeenCalledTimes(2);
    expect(parse.mock.calls[0]?.[1] ?? null).toBeNull();
    // the second call handed the parser the first call's tree, which is the whole of
    // what "incremental" means to tree-sitter
    expect(parse.mock.calls[1]?.[1]).not.toBeNull();
    highlight.dispose();
  });

  it('should ask the query about the edit and not about the value', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const code = Array.from({ length: 500 }, (_, i) => `const v${i} = ${i}; // c`).join('\n');
    highlight(code, 'ts');
    const captures = vi.spyOn(Query.prototype, 'captures');
    const at = code.indexOf('v250');

    highlight(code.slice(0, at) + 'x' + code.slice(at), 'ts');

    expect(captures).toHaveBeenCalledTimes(1);
    const { startIndex, endIndex } = captures.mock.calls[0]?.[1] ?? {};
    // a line or two of five hundred, which is what a keystroke costs
    expect((endIndex ?? Infinity) - (startIndex ?? 0)).toBeLessThan(200);
    expect(startIndex).toBeLessThanOrEqual(at);
    expect(endIndex).toBeGreaterThanOrEqual(at + 1);
    highlight.dispose();
  });

  it('should read the whole value again when the edit changed the shape of all of it', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['typescript'] });
    const code = Array.from({ length: 50 }, (_, i) => `const v${i} = ${i};`).join('\n');
    highlight(code, 'ts');

    // a comment round all of it takes every line
    const edited = `/*${code}*/`;
    expect(highlight(edited, 'ts')).toStrictEqual([
      { end: edited.length, start: 0, token: 'comment' },
    ]);
    // and closing it again gives them back
    expect(highlight(code, 'ts')).toHaveLength(100);
    highlight.dispose();
  });

  it('should keep a session per language', async () => {
    const highlight = await everything();
    const json = '{ "a": 1 }';
    const ts = 'let a = 1;';

    const before = [highlight(json, 'json'), highlight(ts, 'ts')];

    expect([highlight(json, 'json'), highlight(ts, 'ts')]).toStrictEqual(before);
    expect(highlight(`${ts} `, 'ts')).toStrictEqual(highlight(ts, 'ts'));
    expect(highlight(json, 'json')).toStrictEqual(before[0]);
  });
});

describe('the edit', () => {
  it('should describe the least that changed, in indexes and in rows and columns', () => {
    const edit = editBetween('a\nbcd\ne', 'a\nbXYd\ne');

    expect(edit.startIndex).toBe(3);
    expect(edit.oldEndIndex).toBe(4);
    expect(edit.newEndIndex).toBe(5);
    expect(edit.startPosition).toStrictEqual({ column: 1, row: 1 });
    expect(edit.oldEndPosition).toStrictEqual({ column: 2, row: 1 });
    expect(edit.newEndPosition).toStrictEqual({ column: 3, row: 1 });
  });

  it('should carry a new line into the row and column it ends at', () => {
    const edit = editBetween('ab', 'a\n\nb');

    expect(edit.startIndex).toBe(1);
    expect(edit.oldEndIndex).toBe(1);
    expect(edit.newEndIndex).toBe(3);
    expect(edit.newEndPosition).toStrictEqual({ column: 0, row: 2 });
  });

  it('should not let the prefix and the suffix claim the same characters', () => {
    // 'aa' to 'aaa': the prefix takes both and the suffix has nothing of its own left
    const edit = editBetween('aa', 'aaa');

    expect(edit.startIndex).toBe(2);
    expect(edit.oldEndIndex).toBe(2);
    expect(edit.newEndIndex).toBe(3);
    expect(editBetween('abc', 'abc').newEndIndex).toBe(3);
    expect(editBetween('', 'x').newEndIndex).toBe(1);
    expect(editBetween('x', '').oldEndIndex).toBe(1);
  });

  it('should count a column in code units, as the parser reads a string', () => {
    expect(advance({ column: 0, row: 0 }, '\u{1F600}x\ny', 0, 3)).toStrictEqual({
      column: 3,
      row: 0,
    });
    expect(advance({ column: 0, row: 0 }, '\u{1F600}x\ny', 0, 5)).toStrictEqual({
      column: 1,
      row: 1,
    });
    expect(advance({ column: 4, row: 2 }, 'ab', 0, 2)).toStrictEqual({ column: 6, row: 2 });
  });
});

describe('an edit found inside whole lines', () => {
  it('should be the edit of the whole text, as the text before and after the lines say', () => {
    const before = 'one\ntwo\nthree\nfour';
    const after = 'one\ntwo\nthrXXee\nfour';
    const at = 'one\ntwo\n'.length;
    const inner = editBetween('three', 'thrXXee');
    const edit = shiftEdit(inner, at, 2);

    expect(edit).toStrictEqual(editBetween(before, after));
    expect(edit.startPosition).toStrictEqual({ column: 3, row: 2 });
  });

  it('should carry a new row into the rows the lines are among', () => {
    const edit = shiftEdit(editBetween('ab', 'a\nb'), 4, 1);

    expect(edit.newEndPosition).toStrictEqual({ column: 0, row: 2 });
    expect(edit.oldEndPosition).toStrictEqual({ column: 1, row: 1 });
    expect(edit.newEndIndex).toBe(6);
  });
});

describe('cutting painted lines', () => {
  it('should read each line with its break, and the last line without one', () => {
    const asked: [number, number][] = [];

    cutLines('ab\n\ncd', 0, 3, (from, to) => asked.push([from, to]));

    expect(asked).toStrictEqual([
      [0, 3],
      [3, 4],
      [4, 6],
    ]);
  });

  it('should start where it is told and cut as many as it is asked for', () => {
    const asked: [number, number][] = [];

    cutLines('ab\ncd\nef\ngh', 3, 2, (from, to) => asked.push([from, to]));

    expect(asked).toStrictEqual([
      [3, 6],
      [6, 9],
    ]);
  });
});

describe('splicing spans', () => {
  const span = (start: number, end: number, token: string): HighlightSpan => ({
    end,
    start,
    token,
  });

  it('should keep what is outside the window, and shift what is after it', () => {
    // "aa bb cc" -> "aa bXXb cc": the window is the middle word
    const previous = [span(0, 2, 'a'), span(3, 5, 'b'), span(6, 8, 'c')];

    expect(splice(previous, [span(3, 7, 'b')], 3, 7, 2)).toStrictEqual([
      span(0, 2, 'a'),
      span(3, 7, 'b'),
      span(8, 10, 'c'),
    ]);
  });

  it('should clip a span that runs across a boundary and join it to what the window said', () => {
    const previous = [span(0, 10, 'comment')];

    expect(splice(previous, [span(4, 8, 'comment')], 4, 8, 0)).toStrictEqual([
      span(0, 10, 'comment'),
    ]);
    // the window said it is something else: the two halves are kept either side of it
    expect(splice(previous, [span(4, 8, 'string')], 4, 8, 0)).toStrictEqual([
      span(0, 4, 'comment'),
      span(4, 8, 'string'),
      span(8, 10, 'comment'),
    ]);
  });

  it('should drop what is inside the window and was said again', () => {
    const previous = [span(0, 1, 'a'), span(2, 3, 'b'), span(4, 5, 'c')];

    expect(splice(previous, [], 2, 3, 0)).toStrictEqual([span(0, 1, 'a'), span(4, 5, 'c')]);
  });

  it('should shift by a negative delta when the edit removed text', () => {
    const previous = [span(0, 2, 'a'), span(10, 12, 'b')];

    expect(splice(previous, [], 3, 5, -4)).toStrictEqual([span(0, 2, 'a'), span(6, 8, 'b')]);
  });
});

describe('where an incremental parse is not a fresh one', () => {
  // tree-sitter does not promise that a tree edited and parsed again is the tree a
  // parse from nothing gives while the text has syntax errors, and it is the tree the
  // spans are read from. This is the case a fuzz found, in bash: one character typed
  // inside a here-document, with an unterminated `${` after it. If a new
  // `web-tree-sitter` makes this test fail because the two now agree, the claim in
  // the README and the AGENTS.md can be made without its condition.
  const before =
    '#!/bin/bash\ncat <<EOF2\nhello $f\nEOF2\ncase $a in\n    *) echo${ther ;;\n  esac}\ngo "$@"\n';
  const after = before.replace('hello', 'hel}lo');

  it('should answer as the edited tree says, which is not what a fresh parse says', async () => {
    const incremental = await treeSitterHighlighter({ languages: ['bash'] });
    const fresh = await treeSitterHighlighter({ languages: ['bash'] });
    incremental(before, 'sh');

    expect(incremental(after, 'sh')).not.toStrictEqual(fresh(after, 'sh'));
    // the next edit, anywhere, gives the trees back to each other
    const next = `${after}\n`;
    expect(incremental(next, 'sh')).toStrictEqual(fresh(next, 'sh'));
    incremental.dispose();
    fresh.dispose();
  });
});
