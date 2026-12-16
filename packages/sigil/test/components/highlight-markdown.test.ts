import { strip } from '../../src/ansi/index.js';
import { highlightCode } from '../../src/components/highlight.js';
import { TextArea, type TextAreaCaret } from '../../src/components/text-area.js';
import type { Highlighter, HighlightSpan, LineLexer } from '../../src/components/token.js';
import { box, renderToLines } from '../../src/element/index.js';
import { createInput } from '../../src/input/index.js';
import { flush, State } from '../../src/signals/index.js';
import { createTestTerminal, ctrl, KEYS } from '../../src/testing/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { describe, expect, it } from 'vitest';

/**
 * Markdown, read a line at a time (SIG-849).
 *
 * What a line leaves to the next is a fenced block, which carries the state of the
 * lexer inside it, and an HTML comment that began a line. So these ask three things.
 * What a line hands on, line by line and pinned. That a value edited and read again from
 * the first line that changed, stopping where a line ends as it did, is the value read
 * afresh -- for documents built at random from the lexer's own punctuation, which is
 * what `equal()` has to be right about. And what a keystroke costs in a text area over
 * a long document.
 *
 * The lexer is also checked against the whole-value lexer it replaced, over every text
 * file in the repository and 1.2 million random documents; that one is not kept (there
 * is one definition of Markdown now), and its figures are in `src/components/AGENTS.md`.
 */

const { lines } = highlightCode;

/** A small deterministic generator, so a failure is the same failure next time. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('Markdown, a line at a time', () => {
  /** One line, in the state the line before it left, with the next line where it is asked for. */
  function run(...rows: string[]): { spans: readonly HighlightSpan[]; state: unknown }[] {
    let state: unknown = lines.start('markdown');
    return rows.map((text, at) => {
      const done = lines.line(text, state, lines.peeks!(state) ? rows[at + 1] : undefined);
      state = done.state;
      return done;
    });
  }

  /** The `[text, token]` of one line's spans. */
  const marked = (text: string, spans: readonly HighlightSpan[]): [string, string][] =>
    spans.map((span) => [text.slice(span.start, Math.min(span.end, text.length)), span.token]);

  it('should carry a fence over its body, and end it at a fence of the same character that is as long', () => {
    const [open, body, short, other, , close, after] = run(
      '```',
      'a `b`',
      '``',
      '~~~',
      'x',
      '````',
      'a `b`'
    );
    expect(open!.spans).toEqual([{ end: 3, start: 0, token: 'meta' }]);
    // the body is code, and its break is the body's: it is not the last line before the fence
    expect(body!.spans).toEqual([{ end: 6, start: 0, token: 'code' }]);
    expect(lines.equal!(open!.state, body!.state)).toBe(true);
    // two backticks are too few and a tilde is another character
    expect(short!.spans).toEqual([{ end: 3, start: 0, token: 'code' }]);
    expect(other!.spans).toEqual([{ end: 4, start: 0, token: 'code' }]);
    // four close three
    expect(close!.spans).toEqual([{ end: 4, start: 0, token: 'meta' }]);
    expect(lines.equal!(close!.state, lines.start('markdown')!)).toBe(true);
    expect(marked('a `b`', after!.spans)).toEqual([['`b`', 'code']]);
  });

  it('should end the last line of a body where the line does, because the break is the fence', () => {
    const [, a, b] = run('```', 'x', '```');
    // the break after `x` is the closing fence's line break and not the body's
    expect(a!.spans).toEqual([{ end: 1, start: 0, token: 'code' }]);
    expect(b!.spans).toEqual([{ end: 3, start: 0, token: 'meta' }]);
    // and any other line of the body ends one past, as a span that runs on does
    const [, c] = run('```', 'x', 'y', '```');
    expect(c!.spans).toEqual([{ end: 2, start: 0, token: 'code' }]);
    // a body with nothing after it runs to the end of the value, whose break is not there
    expect(highlightCode('```\nx', 'markdown')).toEqual([
      { end: 3, start: 0, token: 'meta' },
      { end: 5, start: 4, token: 'code' },
    ]);
  });

  it('should say that a line reads the next only inside a fence', () => {
    const [open, body, close, after] = run('```', 'x', '```', 'y');
    expect(lines.peeks!(lines.start('markdown')!)).toBe(false);
    expect(lines.peeks!(open!.state)).toBe(true);
    expect(lines.peeks!(body!.state)).toBe(true);
    expect(lines.peeks!(close!.state)).toBe(false);
    expect(lines.peeks!(after!.state)).toBe(false);
  });

  it('should read a body in the language the fence names, and carry that language over its lines', () => {
    const rows = ['```ts', 'const a = `x', 'y ${b}', 'z`;', '/* c', 'd */', '```', 'e'];
    const [, , second, third, , , , last] = run(...rows);
    expect(marked(rows[2]!, second!.spans)[0]).toEqual(['y ${', 'string']);
    expect(marked(rows[3]!, third!.spans)).toEqual([['z`', 'string']]);
    // the template is closed on its last line and the comment on the line after it
    expect(marked(rows[4]!, run(...rows)[4]!.spans)).toEqual([['/* c', 'comment']]);
    expect(last!.spans).toEqual([]);
    // the fence opens it and the language's own state is what the next line starts in
    const [open, line, template] = run('```js', 'a = `', 'b');
    expect(lines.equal!(open!.state, line!.state)).toBe(false);
    expect(lines.equal!(line!.state, template!.state)).toBe(true);
    expect(template!.spans).toEqual([{ end: 2, start: 0, token: 'string' }]);
  });

  it('should leave a language it does not read, and Markdown itself, as code', () => {
    for (const info of ['python', 'md', 'markdown', '']) {
      const [, body] = run(`\`\`\`${info}`, '# not a heading', '```');
      expect(body!.spans, info).toEqual([{ end: 15, start: 0, token: 'code' }]);
    }
  });

  it('should read a body as a value of its own, whose last line has no line after it', () => {
    // a JSON string is a key when a colon is first on the line after it, and the line after
    // the last of a body is the fence, which is not read as one
    const [, string] = run('```json', '"a"', ':', '```');
    const [, last] = run('```json', '"a"', '```');
    expect(string!.spans).toEqual([{ end: 3, start: 0, token: 'property' }]);
    expect(last!.spans).toEqual([{ end: 3, start: 0, token: 'string' }]);
    // and a diff's `---` is not a header with nothing after it
    const [, header] = run('```diff', '--- a', '+++ b', '```');
    const [, removed] = run('```diff', '--- a', '```');
    expect(header!.spans).toEqual([{ end: 5, start: 0, token: 'meta' }]);
    expect(removed!.spans).toEqual([{ end: 5, start: 0, token: 'deleted' }]);
  });

  it('should carry an HTML comment that begins a line to its close, and read nothing after it', () => {
    const [open, middle, close, after] = run('<!-- a', '[b](c) *d*', 'e --> *f*', '*g*');
    expect(open!.spans).toEqual([{ end: 7, start: 0, token: 'comment' }]);
    expect(middle!.spans).toEqual([{ end: 11, start: 0, token: 'comment' }]);
    expect(lines.equal!(open!.state, middle!.state)).toBe(true);
    // what follows the close on its line is not read, as it never was
    expect(close!.spans).toEqual([{ end: 5, start: 0, token: 'comment' }]);
    expect(lines.equal!(close!.state, lines.start('markdown')!)).toBe(true);
    expect(marked('*g*', after!.spans)).toEqual([['*g*', 'emphasis']]);
    // a fence inside one is not a fence
    const [, inside] = run('<!--', '```');
    expect(inside!.spans).toEqual([{ end: 4, start: 0, token: 'comment' }]);
    // one that closes on its own line carries nothing
    const [whole] = run('  <!-- a --> *b*');
    expect(whole!.spans).toEqual([{ end: 12, start: 2, token: 'comment' }]);
    expect(lines.equal!(whole!.state, lines.start('markdown')!)).toBe(true);
  });

  it('should not read a comment inside a fence', () => {
    const [, body, close] = run('```', '<!--', '```');
    expect(body!.spans).toEqual([{ end: 4, start: 0, token: 'code' }]);
    expect(close!.spans).toEqual([{ end: 3, start: 0, token: 'meta' }]);
  });

  it('should read every inline mark from its line alone', () => {
    // each of these reads the rest of the line and no more: nothing on the next line closes it
    for (const text of ['*a', '**a', '`a', '[a](b', '<!-- a', 'x [a]', '<https://x']) {
      const [first] = run(text, '*', '`', ')', ']', '-->');
      const alone = highlightCode(text, 'markdown');
      const asLine = (spans: readonly HighlightSpan[]): [number, number, string][] =>
        spans
          .map((span): [number, number, string] => [
            span.start,
            Math.min(span.end, text.length),
            span.token,
          ])
          .filter(([start, end]) => end > start);
      expect(asLine(first!.spans), text).toEqual(asLine(alone));
    }
    expect(highlightCode('*a\n*', 'markdown')).toEqual([]);
    expect(marked('x `a` y', run('x `a` y')[0]!.spans)).toEqual([['`a`', 'code']]);
  });

  it('should hand back the state it was given while a line changes nothing, and say two are the same', () => {
    const start = lines.start('markdown')!;
    expect(lines.line('# a', start).state).toBe(start);
    expect(lines.line('some *text*', start).state).toBe(start);
    const [, first, second] = run('```js', 'a;', 'b;');
    expect(second!.state).toBe(first!.state);
    // a fence is the same fence by its character, its length and its language
    const fences = (...rows: string[]): unknown => run(...rows)[0]!.state;
    expect(lines.equal!(fences('```js'), fences('```js'))).toBe(true);
    expect(lines.equal!(fences('```js'), fences('``` js'))).toBe(true);
    expect(lines.equal!(fences('```js'), fences('````js'))).toBe(false);
    expect(lines.equal!(fences('```js'), fences('~~~js'))).toBe(false);
    expect(lines.equal!(fences('```js'), fences('```ts'))).toBe(false);
    expect(lines.equal!(fences('```js'), fences('```'))).toBe(false);
    expect(lines.equal!(fences('```js'), start)).toBe(false);
    // two languages that read as one lexer are one lexer
    expect(lines.equal!(fences('```js'), fences('```mjs'))).toBe(true);
    // the state of the lexer inside is part of it, which is the whole of a carried string
    const [, , a] = run('```js', 'a = `', 'b');
    const [, , b] = run('```js', 'a = 1;', 'b');
    expect(lines.equal!(a!.state, b!.state)).toBe(false);
    // and a comment is not a fence, nor the start
    expect(lines.equal!(run('<!-- a')[0]!.state, start)).toBe(false);
    expect(lines.equal!(run('<!-- a')[0]!.state, run('<!-- b')[0]!.state)).toBe(true);
    expect(lines.equal!(run('<!-- a')[0]!.state, fences('```'))).toBe(false);
  });

  it('should not say that a state is the one of another language', () => {
    expect(lines.equal!(lines.start('markdown')!, lines.start('sh')!)).toBe(false);
  });
});

describe('Markdown, read from the first line an edit changed', () => {
  /** What a text area keeps for each line: the state it starts in, and what was said of it. */
  interface Lexed {
    begun: unknown[];
    spans: (readonly HighlightSpan[])[];
  }

  function lexAll(rows: string[]): Lexed {
    const begun: unknown[] = [];
    const spans: (readonly HighlightSpan[])[] = [];
    let state = lines.start('markdown');
    for (const [at, text] of rows.entries()) {
      begun.push(state);
      const done = lines.line(text, state, lines.peeks!(state) ? rows[at + 1] : undefined);
      spans.push(done.spans);
      state = done.state;
    }
    return { begun, spans };
  }

  /**
   * What a text area does for an edit: lex from the line above the first changed one
   * where that reads on, and stop at the first line past the edit that starts in the
   * state it started in before.
   */
  function relex(
    rows: string[],
    old: Lexed,
    first: number,
    removed: number,
    inserted: string[]
  ): { count: number; lexed: Lexed; rows: string[] } {
    const now = [...rows.slice(0, first), ...inserted, ...rows.slice(first + removed)];
    const from = first > 0 && lines.peeks!(old.begun[first - 1]) ? first - 1 : first;
    const begun = old.begun.slice(0, from);
    const spans = old.spans.slice(0, from);
    let state = old.begun[from];
    let at = from;
    let count = 0;
    for (; at < now.length; at++) {
      if (at >= first + inserted.length) {
        const was = old.begun[at - inserted.length + removed];
        if (was !== undefined && lines.equal!(state, was)) {
          break;
        }
      }
      begun.push(state);
      const done = lines.line(now[at]!, state, lines.peeks!(state) ? now[at + 1] : undefined);
      spans.push(done.spans);
      state = done.state;
      count++;
    }
    for (; at < now.length; at++) {
      begun.push(old.begun[at - inserted.length + removed]);
      spans.push(old.spans[at - inserted.length + removed]!);
    }
    return { count, lexed: { begun, spans }, rows: now };
  }

  // the lexer's own punctuation, the words it makes decisions about, and a few things to
  // put in a fence
  const PIECES = [
    '```',
    '```',
    '```js',
    '```ts',
    '```json',
    '```sh',
    '```diff',
    '```yaml',
    '```md',
    '````',
    '~~~',
    '~~~~',
    '<!--',
    '-->',
    '\n',
    '\n',
    '\n',
    '\n',
    '\n',
    ' ',
    '  ',
    '\t',
    '\r',
    '*',
    '**',
    '_',
    '`',
    '``',
    '[',
    ']',
    '(',
    ')',
    '![',
    '\\',
    '> ',
    '- ',
    '1. ',
    '# ',
    '---',
    '===',
    '<https://x.dev>',
    'x',
    'text',
    '{"a":',
    '"b"',
    ':',
    '--- a',
    '+++ b',
    '-x',
    '+y',
    '@@ -1 +1 @@',
    'echo "$x"',
    "'",
    '/*',
    '*/',
    '`${',
    'a: |',
    '<<E',
    'E',
  ];

  function program(next: () => number, length: number): string {
    let code = '';
    for (let piece = 0; piece < length; piece++) {
      code += PIECES[Math.floor(next() * PIECES.length)]!;
    }
    return code;
  }

  it('should be what a fresh read of the edited value is, for every kind of edit', () => {
    const next = random(849);
    let reread = 0;
    let stopped = 0;
    for (let run = 0; run < 1500; run++) {
      let rows = program(next, 10 + Math.floor(next() * 60)).split('\n');
      let lexed = lexAll(rows);
      for (let edit = 0; edit < 6; edit++) {
        const first = Math.floor(next() * rows.length);
        const removed = Math.min(rows.length - first, Math.floor(next() * 3));
        const inserted = program(next, Math.floor(next() * 8)).split('\n');
        const was = rows;
        const done = relex(rows, lexed, first, removed, inserted);
        rows = done.rows;
        lexed = done.lexed;
        const fresh = lexAll(rows);
        expect(
          lexed.spans,
          `${JSON.stringify(was)} at ${first}, ${removed} lines for ${JSON.stringify(inserted)}`
        ).toEqual(fresh.spans);
        reread += done.count;
        stopped += rows.length - done.count;
      }
    }
    // reading on only as far as a state differs has to save something, or this is vacuous
    expect(stopped).toBeGreaterThan(reread);
  });

  it('should be what the whole value says, whichever line a document is cut at', () => {
    const next = random(851);
    for (let run = 0; run < 600; run++) {
      const code = program(next, 10 + Math.floor(next() * 60));
      const rows = code.split('\n');
      const fresh = lexAll(rows);
      let at = 0;
      const folded: HighlightSpan[] = [];
      for (const [k, text] of rows.entries()) {
        for (const span of fresh.spans[k]!) {
          folded.push({ end: at + span.end, start: at + span.start, token: span.token });
        }
        at += text.length + 1;
      }
      const whole = highlightCode(code, 'markdown');
      // the whole value joins what touches and stops at its own end
      const tokens = (spans: readonly HighlightSpan[]): (string | undefined)[] => {
        const out: (string | undefined)[] = Array.from({ length: code.length });
        for (const span of spans) {
          for (let k = span.start; k < Math.min(span.end, code.length); k++) {
            out[k] = span.token;
          }
        }
        return out;
      };
      expect(tokens(folded), JSON.stringify(code)).toEqual(tokens(whole));
    }
  });
});

describe('a text area over a long Markdown document', () => {
  const WIDTH = 60;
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
    const counted: LineLexer = {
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
      { lines: counted }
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

  function mount(props: Parameters<typeof TextArea>[0], height = ROWS, focus = true) {
    const area = TextArea({ props: { 'flex-grow': 1 }, ...props });
    const root = box({ 'flex-direction': 'column', height, width: WIDTH }, area);
    const term = createTestTerminal({ columns: WIDTH, rows: height });
    const input = createInput({ root, terminal: term.terminal });
    if (focus) {
      input.focus.focus(area);
    }
    const frame = (): string[] =>
      renderToLines(root, { cascade: themedCascade(), colorLevel: 1, height, width: WIDTH });
    frame();
    return { area, frame, input, term };
  }

  // a paragraph, a fenced block of every third, a list and a comment, over and over
  const SECTION = [
    '## Section',
    '',
    'Some *text*, `code` and a [link](https://x.dev).',
    '',
    '```ts',
    'const a = `x ${1}`;',
    'let b = 2;',
    '```',
    '',
    '- one',
    '- two <!-- c -->',
    '',
  ];
  const SECTIONS = 2_500;
  const source = Array.from({ length: SECTIONS * 2 }, () => SECTION).flat();

  it('should lex the lines an edit changed, and not the document, for every kind of edit', async () => {
    const counts = counting();
    const text = new State(source.join('\n'));
    // in a paragraph in the middle of the document
    const { frame, input, term } = mount({
      caret: { col: 6, line: SECTIONS * SECTION.length + 2 },
      highlight: counts.highlight,
      lang: 'markdown',
      value: text,
    });
    // the first lex reads every line once, and asks nothing of the whole-value function
    expect(counts.lexed()).toBe(source.length);
    expect(counts.whole()).toBe(0);
    counts.reset();
    await term.press('x');
    flush();
    frame();
    expect(counts.lexed()).toBe(1);

    counts.reset();
    await term.press(KEYS.enter);
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(2);

    counts.reset();
    await term.press(KEYS.backspace);
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(2);

    counts.reset();
    await term.paste(
      Array.from({ length: 40 }, (_, i) => `Line ${i} with *em* and \`c\``).join('\n')
    );
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(41);
    expect(counts.whole()).toBe(0);
    expect(text.get().split('\n')).toHaveLength(source.length + 39);
    input.stop();
  });

  /** A mount over the document, the caret on a line of the middle section, and a way to count a key. */
  function over(line: number) {
    const counts = counting();
    const mounted = mount({
      caret: { col: 0, line: SECTIONS * SECTION.length + line },
      highlight: counts.highlight,
      lang: 'markdown',
      value: source.join('\n'),
    });
    return {
      ...mounted,
      lexedBy: async (key: string, paste = false): Promise<number> => {
        counts.reset();
        await (paste ? mounted.term.paste(key) : mounted.term.press(key));
        flush();
        mounted.frame();
        return counts.lexed();
      },
    };
  }

  it('should read on only as far as a fence stays open', async () => {
    // line 2 is a paragraph; the section's fence is lines 4 to 7
    const { input, lexedBy, term } = over(2);
    // typing in a paragraph changes what no line after it starts in
    expect(await lexedBy('x')).toBe(1);
    await term.press(KEYS.home);
    // an opened fence runs to the section's own closing fence: the paragraph, a blank line,
    // the opener that is body now, its two body lines and the closer, and then the state
    // is the one it was
    expect(await lexedBy('```', true)).toBe(6);
    // and the one fewer backtick puts every line back as far
    expect(await lexedBy(KEYS.backspace)).toBe(6);
    expect(await lexedBy(KEYS.backspace)).toBe(1);
    input.stop();
  });

  it('should lex the line above a key typed in a fence, which is the last line of the body if the next closes it', async () => {
    // line 6 is the second line of the body, which has the closing fence after it
    const { input, lexedBy } = over(6);
    // the line above it is in the fence, so it reads the line after it and is read again
    expect(await lexedBy('x')).toBe(2);
    // and the first line of a body is not, since the line above it is the opening fence
    input.stop();
    const first = over(5);
    expect(await first.lexedBy('x')).toBe(1);
    first.input.stop();
  });

  // the editor's keystroke test, for Markdown: every key, in any order
  const TYPED = [
    '```',
    '```js',
    '```json',
    '````',
    '~~~',
    '<!--',
    '-->',
    '*',
    '`',
    '[',
    '](u)',
    '# ',
    '"',
    '`${',
  ];
  const EDITS = [KEYS.enter, KEYS.backspace, KEYS.delete, ctrl('u'), ctrl('k'), ctrl('w')];
  const START = [
    '# T',
    '```js',
    'a = `x',
    'y`;',
    '```',
    '<!-- a',
    'b --> c',
    '```json',
    '{ "k": 1,',
    '  "b": [] }',
    '```',
    'Some *em* **st** `c` [l](u).',
    '~~~',
    'x',
    '~~~',
  ].join('\n');

  it('should draw what a fresh area draws after any run of edits', async () => {
    const next = random(849);
    const text = new State(START);
    const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
    const edited = mount({ caret, highlight: highlightCode, lang: 'markdown', value: text });
    const history: string[] = [];
    for (let step = 0; step < 200; step++) {
      const pick = next();
      let key: string;
      if (pick < 0.12) {
        key = [KEYS.up, KEYS.down, KEYS.left, KEYS.right][Math.floor(next() * 4)]!;
      } else if (pick < 0.16) {
        await edited.term.paste(
          ['```sh', 'echo "$x"', '```'].slice(0, 1 + Math.floor(next() * 3)).join('\n')
        );
        flush();
        continue;
      } else {
        key = [...TYPED, ...EDITS][Math.floor(next() * (TYPED.length + EDITS.length))]!;
      }
      history.push(JSON.stringify(key));
      if (TYPED.includes(key)) {
        await edited.term.paste(key);
      } else {
        await edited.term.press(key);
      }
      flush();
      if (step % 3 === 0) {
        edited.frame();
      }
      const fresh = mount(
        { highlight: highlightCode, lang: 'markdown', value: text.get() },
        ROWS,
        false
      );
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
  }, 60_000);
});
