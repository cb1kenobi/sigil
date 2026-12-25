import {
  type MarkdownBlock,
  markdownParser,
  parseMarkdown,
} from '../../src/components/markdown-parse.js';
import { describe, expect, it } from 'vitest';

/**
 * An incremental parse (SIG-839): the same blocks as `parseMarkdown()`, reading
 * only what an edit changed.
 *
 * Its whole contract is the first half of that, so the main test is a
 * differential: a parser fed a sequence of random edits, compared with a full
 * read of every document along the way. The lines the edits are made of are
 * the ones that change what a neighbor means -- a fence that swallows what
 * follows it, a delimiter row that turns a line above into a table, a definition
 * that gives a reference above it a target, a footnote that renumbers the others,
 * an item that joins a list.
 */

/** A small seeded generator, so that a failure is a seed and not a flake. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Lines, and pieces of lines, that interact with the lines around them. */
const PIECES = [
  '# Heading',
  '## Second *level*',
  'A paragraph with *emphasis* and `code`.',
  'A paragraph that goes on',
  'and on, lazily',
  '',
  '',
  '- item',
  '- another item',
  '  - nested item',
  '  continued',
  '* star item',
  '1. first',
  '2. second',
  '- [ ] task',
  '- [x] done',
  '> a quote',
  '> > deeper',
  'lazy quote line',
  '```',
  '```js',
  '~~~',
  '    indented code',
  '\tindented by a tab',
  '---',
  '***',
  '===',
  '--',
  '```not `a fence',
  '| a | b |',
  '| --- | :-: |',
  '| 1 | 2 |',
  'a | b',
  '[ref]: https://example.com "Title"',
  '[other]: <https://example.org>',
  '[^1]: A note.',
  '[^2]: Another note,',
  '    carried on.',
  'See [^1] and [^2] and [^missing].',
  'A [link](https://example.com) and a [reference][ref] and [other] and ![img](a.png).',
  '[^1]',
  'Hard break  ',
  '<div>raw</div>',
  '\u2028',
  '---',
  'title: front',
  '...',
  'x',
  ' ',
  '* * *',
  '[',
  ']',
  '`',
  '*',
  '- ',
  '>',
  '#',
];

/**
 * Lines that make a list longer, loose, tighter, another list, or no list: a
 * list is read an item at a time, so what ends an item and what joins the next
 * to it is the half of the parser this reaches.
 */
const LIST_PIECES = [
  '- one',
  '- two',
  '- three [ref] and [^1]',
  '* star',
  '+ plus',
  '1. first',
  '2. second',
  '3) paren',
  '10. ten',
  '- [ ] open task',
  '- [x] done task',
  '  continued under the marker',
  '  - nested',
  '    - nested deeper',
  '    code in an item',
  '  > quoted in an item',
  '  ```',
  '  ```',
  'lazy line',
  '===',
  '```not `a fence',
  '',
  '',
  '',
  '    ',
  'a paragraph',
  '# heading',
  '---',
  '| a | b |',
  '| - | - |',
  '[ref]: /somewhere',
  '[^1]: note',
  '-',
  '- ',
  '  [ref]: /inside',
];

/** A document of `count` lines drawn from `pieces`. */
function document(next: () => number, count: number, pieces: readonly string[] = PIECES): string {
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    lines.push(pieces[Math.floor(next() * pieces.length)] as string);
  }
  return lines.join(next() < 0.1 ? '\r\n' : '\n');
}

/** What a keystroke, a paste, a cut or a line dragged somewhere does to a document. */
function edit(source: string, next: () => number, pieces: readonly string[] = PIECES): string {
  const at = Math.floor(next() * (source.length + 1));
  const kind = next();
  const piece = pieces[Math.floor(next() * pieces.length)] as string;
  if (kind < 0.3) {
    // a character typed
    return source.slice(0, at) + 'x[*`|:>-'[Math.floor(next() * 8)] + source.slice(at);
  }
  if (kind < 0.5) {
    // one deleted, or a few
    return source.slice(0, at) + source.slice(at + 1 + Math.floor(next() * 3));
  }
  if (kind < 0.7) {
    // a line pasted in
    return `${source.slice(0, at)}\n${piece}\n${source.slice(at)}`;
  }
  if (kind < 0.85) {
    // a stretch cut
    return source.slice(0, at) + source.slice(at + Math.floor(next() * 120));
  }
  // a stretch copied somewhere else
  const copy = source.slice(at, at + Math.floor(next() * 120));
  const to = Math.floor(next() * (source.length + 1));
  return source.slice(0, to) + copy + source.slice(to);
}

describe('markdownParser()', () => {
  it('should read what parseMarkdown() reads, over random edits', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const next = random(seed);
      const parse = markdownParser();
      let source = document(next, 4 + Math.floor(next() * 40));
      expect(parse(source), `seed ${seed}, the first read`).toStrictEqual(parseMarkdown(source));
      for (let step = 1; step <= 40; step++) {
        source = edit(source, next);
        expect(parse(source), `seed ${seed}, edit ${step}`).toStrictEqual(parseMarkdown(source));
      }
    }
  });

  it('should read what parseMarkdown() reads in a document that is mostly lists', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const next = random(5000 + seed);
      const parse = markdownParser();
      let source = document(next, 10 + Math.floor(next() * 50), LIST_PIECES);
      expect(parse(source), `seed ${seed}, the first read`).toStrictEqual(parseMarkdown(source));
      for (let step = 1; step <= 40; step++) {
        source = edit(source, next, LIST_PIECES);
        expect(parse(source), `seed ${seed}, edit ${step}`).toStrictEqual(parseMarkdown(source));
      }
    }
  });

  it('should read what parseMarkdown() reads, one character at a time', () => {
    // typing a document in from nothing, and then taking it out again, which
    // passes through every half-written construct the text can be in
    for (let seed = 1; seed <= 12; seed++) {
      const next = random(1000 + seed);
      const target = document(next, 12 + Math.floor(next() * 12));
      const parse = markdownParser();
      for (let end = 0; end <= target.length; end++) {
        const source = target.slice(0, end);
        expect(parse(source), `seed ${seed}, ${end} typed`).toStrictEqual(parseMarkdown(source));
      }
      for (let start = 1; start <= target.length; start++) {
        const source = target.slice(start);
        expect(parse(source), `seed ${seed}, ${start} taken`).toStrictEqual(parseMarkdown(source));
      }
    }
  });

  it('should read what parseMarkdown() reads when an edit goes back and forth', () => {
    // the same two documents again and again, which is what undo is
    const next = random(77);
    const a = document(next, 30);
    const b = edit(edit(a, next), next);
    const parse = markdownParser();
    for (const source of [a, b, a, b, b, a, '', a, b]) {
      expect(parse(source)).toStrictEqual(parseMarkdown(source));
    }
  });

  it('should hand back the blocks an edit did not touch', () => {
    const paragraph = (n: number): string => `Paragraph number ${n} with *some* words in it.`;
    const lines = Array.from({ length: 400 }, (_, n) => paragraph(n));
    const before = lines.join('\n\n');
    lines[200] = 'Paragraph number 200, typed into.';
    const after = lines.join('\n\n');

    const parse = markdownParser();
    const first = parse(before);
    const second = parse(after);
    expect(second).toStrictEqual(parseMarkdown(after));
    expect(second).toHaveLength(400);
    for (let n = 0; n < 400; n++) {
      if (n === 200) {
        expect(second[n]).not.toBe(first[n]);
      } else if (n === 199) {
        // the paragraph above is read again, because the line below it is what
        // decided it ended there: an edit could have made that line its continuation
        expect(second[n]).toStrictEqual(first[n]);
      } else {
        expect(second[n], `block ${n}`).toBe(first[n]);
      }
    }
  });

  it('should hand back the items of a list that an edit did not touch', () => {
    // a list is one block and most of a long document is one list, so an edit
    // inside it is read an item at a time
    const items = Array.from(
      { length: 600 },
      (_, n) => `- item ${n} with \`code\`\n  and a second line`
    );
    const before = items.join('\n');
    const edited = [...items];
    edited[300] = '- item 300, typed into\n  and a second line\n  and a third';
    const after = edited.join('\n');

    const parse = markdownParser();
    const first = parse(before)[0] as Extract<MarkdownBlock, { type: 'list' }>;
    const second = parse(after)[0] as Extract<MarkdownBlock, { type: 'list' }>;
    expect(second).toStrictEqual(parseMarkdown(after)[0]);
    expect(second.items).toHaveLength(600);
    for (let n = 0; n < 600; n++) {
      if (n === 299 || n === 300) {
        // the one above is read again: the line below it decided that it ended
        continue;
      }
      expect(second.items[n], `item ${n}`).toBe(first.items[n]);
    }
    expect(second.items[300]).not.toBe(first.items[300]);

    // and back again, which moves everything after the edit up by a line
    const third = parse(before)[0] as Extract<MarkdownBlock, { type: 'list' }>;
    expect(third).toStrictEqual(first);
    expect(third.items[599]).toBe(second.items[599]);
  });

  it('should read an edit in a list of a million items', () => {
    // the items an earlier read has are handed to the list a call at a time, and
    // a call with that many arguments is what the stack refuses. Whether it was
    // read right is every other test's; this one is whether it was read
    const source = '- item\n'.repeat(1_000_000);
    const parse = markdownParser();
    parse(source);
    for (const edited of [`${source}x`, `x\n\n${source}`]) {
      const list = parse(edited).find((block) => block.type === 'list') as Extract<
        MarkdownBlock,
        { type: 'list' }
      >;
      expect(list.items).toHaveLength(1_000_000);
    }
  }, 120_000);

  it('should hand back the blocks above and below an edit that adds a line', () => {
    const lines = Array.from({ length: 100 }, (_, n) => `- item ${n}\n\nparagraph ${n}`);
    const before = lines.join('\n\n');
    const after = [...lines.slice(0, 50), 'inserted', ...lines.slice(50)].join('\n\n');
    const parse = markdownParser();
    const first = parse(before);
    const second = parse(after);
    expect(second).toStrictEqual(parseMarkdown(after));
    // the lists around it are not the same list: an item above a paragraph is
    // one list, and the paragraph after it is a block of its own
    expect(second[0]).toBe(first[0]);
    expect(second.at(-1)).toBe(first.at(-1));
  });

  it('should read again what a definition added below gives a reference above', () => {
    const parse = markdownParser();
    const text = 'A [reference][ref] and a [shortcut] and [^n].\n\nplain\n\n';
    expect(parse(text)).toStrictEqual(parseMarkdown(text));
    for (const more of ['[ref]: https://a.example', '[shortcut]: /b', '[^n]: A note.']) {
      const source = `${text}${more}\n`;
      expect(parse(source), more).toStrictEqual(parseMarkdown(source));
    }
    const all = `${text}[ref]: https://a.example\n[shortcut]: /b\n[^n]: A note.\n`;
    expect(parse(all)).toStrictEqual(parseMarkdown(all));
    expect(parse(text)).toStrictEqual(parseMarkdown(text));
  });

  it('should number footnotes by where they are referred to, after an edit above', () => {
    const parse = markdownParser();
    const notes = '[^a]: A.\n\n[^b]: B.\n\n[^c]: C.\n';
    const source = (middle: string): string =>
      `First [^c].\n\n${middle}\n\nLast [^a] [^b].\n\n${notes}`;
    for (const middle of ['plain', 'now [^b] first', '[^a] and [^b]', 'plain', '[^zzz]']) {
      expect(parse(source(middle)), middle).toStrictEqual(parseMarkdown(source(middle)));
    }
  });

  it('should follow an edit to the front matter', () => {
    const parse = markdownParser();
    for (const source of [
      '---\ntitle: a\n---\n\n# Hello\n',
      '---\ntitle: b\n---\n\n# Hello\n',
      '---\ntitle: b\n\n# Hello\n',
      '---\ntitle: b\n---\n\n# Hello\n',
      '# Hello\n',
    ]) {
      expect(parse(source), source).toStrictEqual(parseMarkdown(source));
    }
  });

  it('should agree where a paragraph ends and what front matter is (SIG-1484, SIG-1485)', () => {
    const parse = markdownParser();
    for (const source of [
      '- foo\n===',
      '- foo\n===\n- bar',
      '- foo\n===\n- baz',
      '[^1]: foo\n===',
      '> foo\n===',
      '> foo\n> ===',
      'hello\n```foo `bar\nworld',
      'hello\n```foo bar\nworld',
      '---\nKeep this.\n---\n\nAfter.',
      '---\nkeep: this\n---\n\nAfter.',
      '---\n\n---\n\nAfter.',
    ]) {
      expect(parse(source), source).toStrictEqual(parseMarkdown(source));
    }
  });

  it('should read an edit that opens or closes a fence', () => {
    const parse = markdownParser();
    const body = 'one\n\n- two\n\n> three\n\n| a | b |\n| - | - |\n| c | d |\n\n[x]: /y\n\nfour\n';
    for (const source of [
      body,
      `\`\`\`\n${body}`,
      `\`\`\`\n${body}\`\`\`\n`,
      `${body}\`\`\`\n`,
      body,
      `# top\n${body}`,
    ]) {
      expect(parse(source), source).toStrictEqual(parseMarkdown(source));
    }
  });

  it('should throw what parseMarkdown() throws for a source that is not a string', () => {
    expect(() => markdownParser()(1 as unknown as string)).toThrow(TypeError);
  });

  it('should give a parser of its own no memory of another', () => {
    const one = markdownParser();
    const two = markdownParser();
    one('# one\n\n[a]: /a\n');
    expect(two('[a]\n')).toStrictEqual(parseMarkdown('[a]\n'));
  });
});
