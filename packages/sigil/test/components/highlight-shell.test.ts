import { strip } from '../../src/ansi/index.js';
import { highlightCode } from '../../src/components/highlight.js';
import { TextArea, type TextAreaCaret } from '../../src/components/text-area.js';
import type { Highlighter, HighlightSpan, LineLexer } from '../../src/components/token.js';
import { box, renderToLines } from '../../src/element/index.js';
import { createInput } from '../../src/input/index.js';
import { flush, State } from '../../src/signals/index.js';
import { createTestTerminal, ctrl, KEYS } from '../../src/testing/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { growthOf } from '../growth.js';
import { describe, expect, it } from 'vitest';

/**
 * The shell, read a line at a time (SIG-848).
 *
 * What a line leaves to the next is bigger here than anywhere else: what each open
 * parenthesis was, the here-documents whose bodies are still to come, a quote that
 * is open, a word a backslash carried over the break, and a few flags. So these
 * ask three things. What a line hands on, line by line and pinned. That a value
 * edited and read again from the first line that changed, stopping where a line ends
 * as it did, is the value read afresh -- for programs built at random from the
 * lexer's own punctuation, which is what `equal()` has to be right about. And what a
 * keystroke costs in a text area over a long script.
 *
 * The lexer is also checked against the whole-value lexer it replaced, over every
 * shell file and fenced block in the repository and 1.7 million random programs;
 * that one is not kept (there is one definition of the shell now), and its figures
 * are in `src/components/AGENTS.md`.
 */

const { lines } = highlightCode;

/** The marked stretches of some code, as the text and the token. */
function pairs(code: string): [string, string][] {
  return highlightCode(code, 'sh').map((span) => [code.slice(span.start, span.end), span.token]);
}

/** A small deterministic generator, so a failure is the same failure next time. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('the shell, a line at a time', () => {
  /** One line, in the state the line before it left; `done()` is what it left. */
  function run(...rows: string[]): { spans: readonly HighlightSpan[]; state: unknown }[] {
    let state: unknown = lines.start('sh');
    return rows.map((text) => {
      const done = lines.line(text, state);
      state = done.state;
      return done;
    });
  }

  /** The `[text, token]` of one line's spans. */
  const marked = (text: string, spans: readonly HighlightSpan[]): [string, string][] =>
    spans.map((span) => [text.slice(span.start, Math.min(span.end, text.length)), span.token]);

  it('should carry a single-quoted string over a line break, and never close it for what follows', () => {
    const [a, b, c] = run("echo 'one", 'two', "three' four");
    expect(a!.spans).toEqual([
      { end: 4, start: 0, token: 'function' },
      { end: 10, start: 5, token: 'string' },
    ]);
    expect(b!.spans).toEqual([{ end: 4, start: 0, token: 'string' }]);
    expect(lines.equal!(a!.state, b!.state)).toBe(true);
    expect(c!.spans).toEqual([{ end: 6, start: 0, token: 'string' }]);
    // an unclosed one is the rest of the value, as it was when the value was read whole
    const open = run("echo '", 'a "b" $c', '# not a comment');
    expect(open[2]!.spans).toEqual([{ end: 16, start: 0, token: 'string' }]);
    expect(lines.equal!(open[0]!.state, open[2]!.state)).toBe(true);
  });

  it('should carry a double-quoted string and read its expansions on each line', () => {
    const rows = ['echo "a $x', 'b ${y} c', 'd" $z'];
    const [, b, c] = run(...rows);
    expect(marked(rows[1]!, b!.spans)).toEqual([
      ['b ', 'string'],
      ['${y}', 'variable'],
      [' c', 'string'],
    ]);
    expect(marked(rows[2]!, c!.spans)).toEqual([
      ['d"', 'string'],
      ['$z', 'variable'],
    ]);
    // a backslash at the end of the line escapes the break, and the string goes on
    const [d, e] = run('echo "a\\', 'b"');
    expect(d!.spans.at(-1)).toEqual({ end: 9, start: 5, token: 'string' });
    expect(e!.spans).toEqual([{ end: 2, start: 0, token: 'string' }]);
  });

  it('should carry the command inside a substitution in a string over a line break', () => {
    const rows = ['echo "a $(ls', 'echo "b" c)', 'd" e'];
    const [a, b, c] = run(...rows);
    expect(marked(rows[0]!, a!.spans)).toEqual([
      ['echo', 'function'],
      ['"a ', 'string'],
      ['ls', 'function'],
    ]);
    // the `)` is the string's again, whose text is the break and carries on to the next line
    expect(marked(rows[1]!, b!.spans).slice(0, 2)).toEqual([
      ['echo', 'function'],
      ['"b"', 'string'],
    ]);
    expect(b!.spans.at(-1)).toEqual({ end: 12, start: 11, token: 'string' });
    expect(marked(rows[2]!, c!.spans)).toEqual([['d"', 'string']]);
  });

  it("should end a `$'` string at the end of its line, unless a backslash escapes the break", () => {
    const [a, b] = run("echo $'a", '"b" c');
    expect(a!.spans.at(-1)).toEqual({ end: 8, start: 5, token: 'string' });
    expect(lines.equal!(a!.state, lines.start('sh')!)).toBe(true);
    expect(b!.spans[0]).toEqual({ end: 3, start: 0, token: 'string' });
    const [c, d, e] = run("echo $'a\\", "b\\'c\\", "d' e");
    expect(c!.spans.at(-1)).toEqual({ end: 10, start: 5, token: 'string' });
    expect(d!.spans).toEqual([{ end: 6, start: 0, token: 'string' }]);
    expect(e!.spans).toEqual([{ end: 2, start: 0, token: 'string' }]);
  });

  it("should read a here-document's body as a string, and the next line as code again", () => {
    const rows = ['cat <<EOF', 'body "$x"', 'EOF', 'ls'];
    const [a, b, c, d] = run(...rows);
    expect(marked(rows[0]!, a!.spans)).toEqual([['cat', 'function']]);
    expect(b!.spans).toEqual([{ end: 10, start: 0, token: 'string' }]);
    // the delimiter is nothing, and the queue is empty after it
    expect(c!.spans).toEqual([]);
    expect(lines.equal!(c!.state, lines.start('sh')!)).toBe(true);
    expect(marked(rows[3]!, d!.spans)).toEqual([['ls', 'function']]);
  });

  it('should read the bodies of several here-documents in the order they were queued', () => {
    const [, one, firstEnd, two, secondEnd, after] = run(
      'cat <<A <<-B',
      'a',
      'A',
      '\tb',
      '\t\tB',
      'ls'
    );
    expect(one!.spans).toEqual([{ end: 2, start: 0, token: 'string' }]);
    expect(firstEnd!.spans).toEqual([]);
    expect(two!.spans).toEqual([{ end: 3, start: 0, token: 'string' }]);
    expect(secondEnd!.spans).toEqual([]);
    expect(after!.spans).toEqual([{ end: 2, start: 0, token: 'function' }]);
    // a delimiter is a line of its own, and `\r` is not part of it
    const [, body, end] = run('cat <<A', 'A b', 'A\r');
    expect(body!.spans).toEqual([{ end: 4, start: 0, token: 'string' }]);
    expect(end!.spans).toEqual([]);
  });

  it('should keep a queued here-document through a quoted string that spans the line', () => {
    const rows = ["cat <<A 'x", "y' z", 'body', 'A', 'ls'];
    const [, closing, body, end, after] = run(...rows);
    // `y' z` is code, not a body: the queue waits for a line break the lexer sees
    expect(marked(rows[1]!, closing!.spans)).toEqual([["y'", 'string']]);
    expect(body!.spans).toEqual([{ end: 5, start: 0, token: 'string' }]);
    expect(end!.spans).toEqual([]);
    expect(after!.spans).toEqual([{ end: 2, start: 0, token: 'function' }]);
  });

  it('should read a command after a substitution that was opened on an earlier line', () => {
    const rows = ['x=$(', 'echo a', ') ls'];
    const [a, b, c] = run(...rows);
    expect(marked(rows[0]!, a!.spans)).toEqual([['x', 'variable']]);
    expect(marked(rows[1]!, b!.spans)).toEqual([['echo', 'function']]);
    // a substitution's close leaves an argument, not a command
    expect(c!.spans).toEqual([]);
    expect(lines.equal!(b!.state, lines.start('sh')!)).toBe(false);
    expect(lines.equal!(c!.state, lines.start('sh')!)).toBe(true);
  });

  it('should carry a `case` over its lines, and read each pattern as a word', () => {
    const rows = ['case $x in', '  a) echo 1 ;;', '  b) ls ;;', 'esac'];
    const [a, b, c, d] = run(...rows);
    expect(marked(rows[0]!, a!.spans)).toEqual([
      ['case', 'keyword'],
      ['$x', 'variable'],
      ['in', 'keyword'],
    ]);
    expect(marked(rows[1]!, b!.spans)).toEqual([
      ['echo', 'function'],
      ['1', 'number'],
    ]);
    expect(marked(rows[2]!, c!.spans)).toEqual([['ls', 'function']]);
    expect(marked(rows[3]!, d!.spans)).toEqual([['esac', 'keyword']]);
  });

  it('should say that a state differs when the only thing a line changed is whether a pattern is next', () => {
    // `in` leaves a pattern next, `a)` ends it, and nothing else about the state moves
    const [open, branch, after] = run('case $x in', '  a) echo', '  ls');
    expect(lines.equal!(open!.state, branch!.state)).toBe(false);
    expect(after!.spans).toEqual([{ end: 4, start: 2, token: 'function' }]);
  });

  it('should carry what a string leaves for the word after it, which is the rest of its command', () => {
    // `in` belongs to the `case` whose subject is a string that spans the break
    expect(pairs("case 'a\nb' in\n  x) echo;;\nesac")).toEqual([
      ['case', 'keyword'],
      ["'a\nb'", 'string'],
      ['in', 'keyword'],
      ['echo', 'function'],
      ['esac', 'keyword'],
    ]);
    // and what follows a string is an argument, even when the string began a line earlier
    expect(pairs("echo 'a\nb' ls")).toEqual([
      ['echo', 'function'],
      ["'a\nb'", 'string'],
    ]);
    // a keyword in a substitution still wants its name when the string it is in resumes
    expect(pairs('echo "$(for)\n" x')).toEqual([
      ['echo', 'function'],
      ['"', 'string'],
      ['for', 'keyword'],
      ['\n"', 'string'],
      ['x', 'variable'],
    ]);
  });

  it('should read a second substitution in a string as it always has, with or without a break before it', () => {
    // the command after `$(` that a `)` went back to the string for is read as an argument
    // (it was before the shell was read a line at a time, and it is the same either side of a break)
    expect(pairs('echo "$(a) $(b)"')).toEqual([
      ['echo', 'function'],
      ['"', 'string'],
      ['a', 'function'],
      [' ', 'string'],
      ['"', 'string'],
    ]);
    expect(pairs('echo "$(a)\n$(b)" $(c)')).toEqual([
      ['echo', 'function'],
      ['"', 'string'],
      ['a', 'function'],
      ['\n', 'string'],
      ['"', 'string'],
      ['c', 'function'],
    ]);
  });

  it('should read the word after a backslash and a line break as the rest of the command', () => {
    const rows = ['FOO=1 \\', 'run --flag \\', '  one'];
    const [a, b, c] = run(...rows);
    // the word `\<break>run` is the command, so it is drawn over the break and on
    expect(a!.spans).toEqual([
      { end: 3, start: 0, token: 'variable' },
      { end: 8, start: 6, token: 'function' },
    ]);
    expect(b!.spans).toEqual([{ end: 3, start: 0, token: 'function' }]);
    expect(c!.spans).toEqual([]);
    // and says the same as the value read whole
    expect(pairs(rows.join('\n'))).toEqual([
      ['FOO', 'variable'],
      ['\\\nrun', 'function'],
    ]);
  });

  it('should read a subscript across a line continuation as a command, which the whole value no longer does', () => {
    // `a[x\<break>]=1` is an assignment to the shell; to a lexer that has seen one
    // line of it, a word that has not closed its subscript is a command. Deliberate
    // (AGENTS.md): the line is all there is to read, and the word is as rare as it looks.
    expect(pairs('a[x\\\n]=1')).toEqual([['a[x\\\n]=1', 'function']]);
    expect(pairs('a[x]=1')).toEqual([['a', 'variable']]);
  });

  it('should hand back the state it was given while a line changes nothing, and say two are the same', () => {
    const start = lines.start('sh')!;
    const a = lines.line('echo a', start);
    expect(a.state).toBe(start);
    const [open] = run('x=(', '  a', '  b');
    const b = lines.line('  a', open!.state);
    // a stack of one paren is the same stack, whichever line left it
    expect(lines.equal!(b.state, open!.state)).toBe(true);
    expect(lines.equal!(open!.state, start)).toBe(false);
    // two queues of the same here-documents are the same, and of different ones are not
    const same = [run('cat <<A <<B')[0]!.state, run('cat <<A <<B')[0]!.state];
    expect(lines.equal!(same[0]!, same[1]!)).toBe(true);
    expect(lines.equal!(run('cat <<A <<B')[0]!.state, run('cat <<A <<C')[0]!.state)).toBe(false);
    expect(lines.equal!(run('cat <<A')[0]!.state, run('cat <<-A')[0]!.state)).toBe(false);
    // and a here-document half read is not the one not begun
    const [queued, body, popped] = run('cat <<A <<B', 'x', 'A');
    expect(lines.equal!(queued!.state, body!.state)).toBe(true);
    expect(lines.equal!(queued!.state, popped!.state)).toBe(false);
  });

  it('should not say that a state is the one of another language', () => {
    expect(lines.equal!(lines.start('sh')!, lines.start('ts')!)).toBe(false);
    expect(lines.peeks!(lines.start('sh')!)).toBe(false);
  });
});

describe('the shell, read from the first line an edit changed', () => {
  /** What a text area keeps for each line: the state it starts in, and what was said of it. */
  interface Lexed {
    begun: unknown[];
    spans: (readonly HighlightSpan[])[];
  }

  function lexAll(rows: string[]): Lexed {
    const begun: unknown[] = [];
    const spans: (readonly HighlightSpan[])[] = [];
    let state = lines.start('sh');
    for (const text of rows) {
      begun.push(state);
      const done = lines.line(text, state);
      spans.push(done.spans);
      state = done.state;
    }
    return { begun, spans };
  }

  /**
   * What a text area does for an edit: lex from the first changed line, and stop at
   * the first line past the edit that starts in the state it started in before.
   */
  function relex(
    rows: string[],
    old: Lexed,
    first: number,
    removed: number,
    inserted: string[]
  ): { count: number; lexed: Lexed; rows: string[] } {
    const now = [...rows.slice(0, first), ...inserted, ...rows.slice(first + removed)];
    const begun = old.begun.slice(0, first);
    const spans = old.spans.slice(0, first);
    let state = old.begun[first];
    let at = first;
    let count = 0;
    for (; at < now.length; at++) {
      if (at >= first + inserted.length) {
        const was = old.begun[at - inserted.length + removed];
        if (was !== undefined && lines.equal!(state, was)) {
          break;
        }
      }
      begun.push(state);
      const done = lines.line(now[at]!, state);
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

  // the lexer's own punctuation, and the words it makes decisions about
  const PIECES = [
    "'",
    '"',
    '$(',
    '$((',
    ')',
    '))',
    '(',
    '`',
    '\n',
    '\n',
    '\n',
    '\n',
    ' ',
    ' ',
    '\\',
    '\\\n',
    '${',
    '}',
    '{',
    '$x',
    '$1',
    '$',
    "$'",
    '<<EOF',
    '<<-EOF',
    '<<"E"',
    "<<'E'",
    '<<',
    'EOF',
    'E',
    '\tEOF',
    ';',
    ';;',
    ';&',
    '&&',
    '|',
    '&',
    '&>',
    '>',
    '>&2',
    '<',
    '#',
    'case',
    'in',
    'esac',
    'for',
    'function',
    'if',
    'then',
    'fi',
    'do',
    'done',
    'x',
    'foo',
    'a=1',
    'a[1]=2',
    ']]',
    '[[',
    '\r',
    '1',
    '-',
    '*)',
    'x)',
    '"$(',
    ')"',
    '\\"',
    "\\'",
    '=',
  ];

  function program(next: () => number, length: number): string {
    let code = '';
    for (let piece = 0; piece < length; piece++) {
      code += PIECES[Math.floor(next() * PIECES.length)]! + (next() < 0.5 ? ' ' : '');
    }
    return code;
  }

  it('should be what a fresh read of the edited value is, for every kind of edit', () => {
    const next = random(848);
    let reread = 0;
    let stopped = 0;
    for (let run = 0; run < 1500; run++) {
      let rows = program(next, 5 + Math.floor(next() * 40)).split('\n');
      let lexed = lexAll(rows);
      for (let edit = 0; edit < 6; edit++) {
        const first = Math.floor(next() * rows.length);
        const removed = Math.min(rows.length - first, Math.floor(next() * 3));
        const inserted = program(next, Math.floor(next() * 6)).split('\n');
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

  it('should be what the whole value says, whichever line a program is cut at', () => {
    const next = random(850);
    for (let run = 0; run < 600; run++) {
      const code = program(next, 5 + Math.floor(next() * 40));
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
      const whole = highlightCode(code, 'sh');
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

describe('a text area over a long shell script', () => {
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

  const source = Array.from({ length: 50_000 }, (_, i) => `echo "line ${i}" "$x" # ${i}`);

  it('should lex the lines an edit changed, and not the script, for every kind of edit', async () => {
    const counts = counting();
    const text = new State(source.join('\n'));
    const { frame, input, term } = mount({
      caret: { col: 6, line: 25_000 },
      highlight: counts.highlight,
      lang: 'sh',
      value: text,
    });
    // the first lex reads every line once, and asks nothing of the whole-value function
    expect(counts.lexed()).toBe(50_000);
    expect(counts.whole()).toBe(0);
    await term.press(KEYS.pageDown);
    flush();
    frame();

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
      Array.from({ length: 40 }, (_, i) => `ls "p${i}" && echo $((${i}))`).join('\n')
    );
    flush();
    frame();
    expect(counts.lexed()).toBeLessThanOrEqual(41);
    expect(counts.whole()).toBe(0);
    expect(text.get().split('\n')).toHaveLength(50_000 + 39);
    input.stop();
  });

  it('should read on only as far as a quote or a here-document stays open', async () => {
    const counts = counting();
    const rows = [...source];
    // the one `'` below this line closes whatever is open above it
    rows[25_010] = "# a ' closes here";
    rows[25_020] = 'EOF';
    const { frame, input, term } = mount({
      caret: { col: 0, line: 25_000 },
      highlight: counts.highlight,
      lang: 'sh',
      value: rows.join('\n'),
    });
    frame();
    const lexedBy = async (key: string, paste = false): Promise<number> => {
      counts.reset();
      await (paste ? term.paste(key) : term.press(key));
      flush();
      frame();
      return counts.lexed();
    };
    // a quote opens a string, and the lines to the one that closes it start in it
    expect(await lexedBy("'")).toBe(11);
    expect(await lexedBy(KEYS.backspace)).toBe(11);
    // a here-document's body is the lines up to its delimiter, and the delimiter's own
    await term.press(KEYS.home);
    expect(await lexedBy('cat <<EOF; ', true)).toBe(21);
    // and a key typed on the line that opened it does not read the body again
    expect(await lexedBy('x')).toBe(1);
    input.stop();
  });

  // the editor's keystroke test for the shell: every key, in any order
  const TYPED = [
    "'",
    '"',
    '$(',
    ')',
    '(',
    '`',
    '\\',
    ' <<EOF',
    'EOF',
    '#',
    'case',
    ' in ',
    ';;',
    'echo ',
    '$x',
    '${',
    '}',
  ];
  const EDITS = [KEYS.enter, KEYS.backspace, KEYS.delete, ctrl('u'), ctrl('k'), ctrl('w')];
  const START = [
    'x=1',
    'cat <<EOF',
    'body $x',
    'EOF',
    'case $x in',
    '  a) echo "$(ls',
    '  )";;',
    'esac',
    "echo 'a",
    "b' && f() { echo $'c\\",
    "d'; }",
  ].join('\n');

  it('should draw what a fresh area draws after any run of edits', async () => {
    const next = random(848);
    const text = new State(START);
    const caret = new State<TextAreaCaret>({ col: 0, line: 0 });
    const edited = mount({ caret, highlight: highlightCode, lang: 'sh', value: text });
    const picture = (frameOf: () => string[]): string[] => frameOf();
    const history: string[] = [];
    for (let step = 0; step < 200; step++) {
      const pick = next();
      let key: string;
      if (pick < 0.12) {
        key = [KEYS.up, KEYS.down, KEYS.left, KEYS.right][Math.floor(next() * 4)]!;
      } else if (pick < 0.16) {
        await edited.term.paste(
          ['echo <<A', 'a', 'A'].slice(0, 1 + Math.floor(next() * 3)).join('\n')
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
        picture(edited.frame);
      }
      const fresh = mount({ highlight: highlightCode, lang: 'sh', value: text.get() }, ROWS, false);
      const was = caret.get();
      const rows = text.get().split('\n');
      caret.set({ col: rows.at(-1)!.length, line: rows.length - 1 });
      flush();
      edited.area.onFocusChange?.(edited.area, false);
      expect(
        picture(edited.frame),
        `step ${step}: ${JSON.stringify(text.get())} after ${history.join(' ')}`
      ).toEqual(picture(fresh.frame));
      fresh.input.stop();
      edited.area.onFocusChange?.(edited.area, true);
      caret.set(was);
      flush();
    }
    expect(strip(picture(edited.frame).join('\n')).length).toBeGreaterThan(0);
    edited.input.stop();
  }, 60_000);
});

describe('the shell, in linear time', () => {
  const SIZE = 32 * 1024;
  const repeat =
    (unit: string) =>
    (size: number): string =>
      unit.repeat(Math.ceil(size / unit.length));

  // each of these is a thing a line hands on, built so that one more of it is on every line
  const SHAPES: [string, (size: number) => string][] = [
    // a queue that is added to on every line while a quote is open
    ['a here-document queued from inside a string on every line', repeat("<<a '\n' ")],
    ['a word carried over every break', repeat('a \\\n')],
    ['a `$(` open on every line', repeat('$(\n')],
    ['a `$(` inside a string, on every line', repeat('"$(\n')],
    ['a `${` that never closes, on every line', repeat('${a\n')],
    ['a `case` on every line', repeat('case a in\n')],
    ["a `$'` that a backslash carries on, every line", repeat("$'\\\n")],
    ['a double quote open the whole time', repeat('"a $b ${c} \n')],
    ['a single quote open the whole time', (size) => `'${'a "$b"\n'.repeat(Math.ceil(size / 8))}`],
  ];

  it.each(SHAPES)('should read %s in linear time', (label, make) => {
    const growth = growthOf(
      (code) => highlightCode(code, 'sh'),
      make(SIZE),
      make(SIZE * 8),
      8,
      label,
      undefined,
      24
    );
    expect(growth, label).toBeLessThan(24);
  });

  /** The state each line leaves, for a head and then a line after it, `count` times. */
  function states(rows: string[]): unknown[] {
    const { lines: lexer } = highlightCode;
    let state: unknown = lexer.start('sh');
    return rows.map((text) => {
      state = lexer.line(text, state).state;
      return state;
    });
  }

  /**
   * Counts how often the work of `equal()` reaches into what a state holds, for every
   * state of `both`: a read of a parenthesis stack's `rest` is a step down it, and a
   * read of a queued here-document's `word` is one entry of a queue looked at. Those
   * are the walks the three tests below are about, counted where a clock would only
   * say that they were slow (SIG-870): a ratio of two times moves with the load on the
   * machine, and a count does not.
   */
  function watched(both: { a: unknown[]; b: unknown[] }): {
    steps: () => number;
    looks: () => number;
  } {
    let steps = 0;
    let looks = 0;
    const seen = new Set<object>();
    const count = (object: object, key: string, bump: () => void): void => {
      if (seen.has(object)) {
        return;
      }
      seen.add(object);
      const value = (object as Record<string, unknown>)[key];
      Object.defineProperty(object, key, {
        get: () => {
          bump();
          return value;
        },
      });
    };
    for (const { state } of [...both.a, ...both.b] as {
      state: { heredocs: { docs: object[] }; parens: { rest: object | null } | null };
    }[]) {
      // a node is watched once, and the chain below it was watched by the state before
      for (let node = state.parens; node !== null && !seen.has(node);) {
        const next: { rest: object | null } | null = node.rest as typeof node | null;
        count(node, 'rest', () => steps++);
        node = next;
      }
      for (const doc of state.heredocs.docs) {
        count(doc, 'word', () => looks++);
      }
    }
    return { steps: () => steps, looks: () => looks };
  }

  const compareAll = ({ a, b }: { a: unknown[]; b: unknown[] }): boolean => {
    const { lines: lexer } = highlightCode;
    return a.some((state, k) => lexer.equal!(state, b[k]!));
  };

  it('should tell two deep stacks of parentheses apart without walking them', () => {
    const { lines: lexer } = highlightCode;
    // `(` on every line is a stack as deep as the file, and two files that differ only
    // at the bottom of it share no tail. An edit to the first line is followed by a
    // comparison of every line after it for as long as they differ, so a walk per
    // comparison is the square of the file: what is counted is the steps down a stack
    const pair = (count: number): { a: unknown[]; b: unknown[] } => ({
      a: states(['$(', ...Array.from({ length: count }, () => '(')]),
      b: states(['(', ...Array.from({ length: count }, () => '(')]),
    });
    const small = pair(8);
    expect(small.a.some((state, k) => lexer.equal!(state, small.b[k]!))).toBe(false);
    expect(small.a.every((state) => lexer.equal!(state, state))).toBe(true);
    // the hash of the top node already says they differ, so not one step is taken
    const both = pair(400);
    const { steps } = watched(both);
    expect(compareAll(both)).toBe(false);
    expect(steps()).toBe(0);
  });

  it('should not walk two equal stacks that share nothing when a queue says they differ', () => {
    const { lines: lexer } = highlightCode;
    // a here-document queued before a string that every line closes and reopens, with a
    // paren pushed on each: edit the delimiter and every line after it has a stack of
    // its own nodes, equal to the old one's, and a queue that is not
    const pair = (count: number): { a: unknown[]; b: unknown[] } => {
      const rest = Array.from({ length: count }, () => '" ( "');
      return { a: states(['<<a "', ...rest]), b: states(['<<b "', ...rest]) };
    };
    const small = pair(8);
    expect(small.a.some((state, k) => lexer.equal!(state, small.b[k]!))).toBe(false);
    // the queue is read first and is not the same, so not one step is taken down a stack
    const both = pair(400);
    const { steps } = watched(both);
    expect(compareAll(both)).toBe(false);
    expect(steps()).toBe(0);
    // and it is the queue that answers, which is what makes zero mean something: the
    // stacks really are equal and would take a step for every node they hold
    const equalStacks = states(['<<a "', ...Array.from({ length: 400 }, () => '" ( "')]);
    const again = states(['<<a "', ...Array.from({ length: 400 }, () => '" ( "')]);
    const walk = watched({ a: equalStacks, b: again });
    expect(equalStacks.every((state, k) => lexer.equal!(state, again[k]!))).toBe(true);
    expect(walk.steps()).toBeGreaterThan(400);
  });

  it('should tell two long queues of here-documents apart without walking them', () => {
    const { lines: lexer } = highlightCode;
    // one line that queues them all, and a line for each delimiter: the states after
    // each of those are compared once per line, and share no array
    const pair = (count: number): { a: unknown[]; b: unknown[] } => {
      const drain = Array.from({ length: count }, () => 'a');
      return {
        a: states([`${'<<a '.repeat(count - 1)}<<a`, ...drain]),
        b: states([`${'<<a '.repeat(count - 1)}<<b`, ...drain]),
      };
    };
    const small = pair(8);
    expect(small.a.every((state, k) => lexer.equal!(state, small.b[k]!))).toBe(false);
    expect(small.a.every((state) => lexer.equal!(state, state))).toBe(true);
    // a queue longer than the walk limit is called different at once, so the only
    // entries looked at are those of the states short enough to be walked, and that
    // is the same however long the file is
    const looksAt = (count: number): number => {
      const both = pair(count);
      const { looks } = watched(both);
      compareAll(both);
      return looks();
    };
    const few = looksAt(400);
    // the 16 shortest queues are walked, an entry of each side at a time: 2 + 4 + ... + 32
    expect(few).toBe(16 * 17);
    expect(looksAt(800)).toBe(few);
  });
});

describe('the whole-value fold, and the lines it is made of (SIG-850)', () => {
  // one thing left open at the end of the value, for each language read a line at a time
  const OPEN: [string, string][] = [
    ['js', 'a; /* open'],
    ['ts', 'a; `open ${'],
    ['json', '{ /* open'],
    ['yaml', 'a: |\n  open'],
    ['diff', '+open'],
    ['sh', "echo 'open"],
    ['sh', 'cat <<EOF\nopen'],
    ['sh', 'echo "open\\'],
  ];

  it.each(OPEN)('should end no span past the value, where %s is left open: %j', (lang, code) => {
    const spans = highlightCode(code, lang);
    expect(spans.length).toBeGreaterThan(0);
    expect(Math.max(...spans.map((span) => span.end))).toBeLessThanOrEqual(code.length);
    expect(spans.at(-1)!.end).toBe(code.length);
  });

  it('should hand a line its own spans, which a line read after it does not touch', () => {
    // the fold writes every line into one list; `line()` is the protocol an app
    // implements against and a text area keeps a list per line, so it never does
    const open = lines.start('ts');
    const first = lines.line('/* a', open);
    const copy = JSON.parse(JSON.stringify(first.spans)) as HighlightSpan[];
    const second = lines.line('b */ c(); /* d', first.state);
    expect(second.spans).not.toBe(first.spans);
    expect(first.spans).toEqual(copy);
    // line-relative, however far into the value the line is
    expect(second.spans[0]).toEqual({ end: 4, start: 0, token: 'comment' });
    const again = lines.line('/* a', open);
    expect(again.spans).toEqual(copy);
    expect(again.spans).not.toBe(first.spans);
    expect(again.spans[0]).not.toBe(first.spans[0]);
  });

  it('should join a token that runs over lines into one span, and not two comments a space apart', () => {
    const code = '/* a\nb */ /* c\nd */ e';
    expect(highlightCode(code, 'ts')).toEqual([
      { end: 9, start: 0, token: 'comment' },
      { end: 19, start: 10, token: 'comment' },
    ]);
  });
});
