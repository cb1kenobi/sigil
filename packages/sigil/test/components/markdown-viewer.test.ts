import { strip } from '../../src/ansi/index.js';
import { MarkdownViewer, type MarkdownViewerProps } from '../../src/components/markdown-viewer.js';
import { markdown, type MarkdownOptions } from '../../src/components/markdown.js';
import { scrollControl } from '../../src/components/scroll-box.js';
import type { HighlightSpan } from '../../src/components/token.js';
import { box, type Element, renderToLines, scrollRange } from '../../src/element/index.js';
import type { Key, KeyEvent } from '../../src/input/index.js';
import { flush, State } from '../../src/signals/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { describe, expect, it } from 'vitest';

/**
 * The Markdown viewer: a document in a scroll box that builds the part in view.
 *
 * Drawn with `renderToLines()`, which lays out and dispatches the resize the
 * viewer learns its width from, and the layout the heights are read off. Every
 * test that compares against `markdown()` draws both at one width, in an empty
 * environment, so neither the terminal the suite runs in nor its `TERM` decides a
 * character -- and without colour, since what is compared is where things are.
 */

const OPTIONS: MarkdownOptions = { env: {}, hyperlinks: false, platform: 'linux' };

/** What a view is compared against: the whole document, drawn in one go. */
function whole(source: string, width: number): string[] {
  return markdown(source, { ...OPTIONS, colorLevel: 0, width })
    .split('\n')
    .map((line) => strip(line).trimEnd());
}

/** A viewer in a box of a fixed height, which is what a pane gives it. */
function mount(
  source: MarkdownViewerProps['source'],
  height: number,
  opts: Partial<MarkdownViewerProps> = {}
): { draw: (width: number) => string[]; host: Element; root: Element } {
  const host = MarkdownViewer({
    ...OPTIONS,
    scrollbar: false,
    source,
    ...opts,
    props: { 'flex-grow': 1, 'min-height': 0 },
  });
  const root = box({ 'flex-direction': 'column', height }, host);
  const draw = (width: number): string[] =>
    renderToLines(root, { cascade: themedCascade(), colorLevel: 0, height, width }).map((line) =>
      strip(line).trimEnd()
    );
  return { draw, host, root };
}

/** A key event as the router builds one. */
function keyEvent(name: string): KeyEvent {
  const key: Key = { ctrl: false, meta: false, name, sequence: '', shift: false };
  return {
    current: undefined,
    key,
    paste: false,
    stop(): void {},
    stopped: false,
    target: undefined,
  };
}

/** Words that cannot share a row, so each paragraph is taller than its guess. */
function tall(count: number, words = 10): string {
  const paragraph = (i: number): string =>
    Array.from({ length: words }, () => String.fromCharCode(97 + (i % 26)).repeat(25)).join(' ');
  return Array.from({ length: count }, (_, i) => paragraph(i)).join('\n\n');
}

/** How many elements under a root carry a class. */
function count(root: Element, name?: string): number {
  let found = 0;
  const walk = (element: Element): void => {
    if (name === undefined || element.classes.includes(name)) {
      found++;
    }
    for (const child of element.children) {
      walk(child);
    }
  };
  walk(root);
  return found;
}

/** The rows `whole` has from `at`, padded with blank rows the way the pane is. */
function slice(rows: readonly string[], at: number, height: number): string[] {
  const out = rows.slice(at, at + height);
  while (out.length < height) {
    out.push('');
  }
  return out;
}

/**
 * A document of every kind of block, at lengths that wrap differently, so that a
 * guess at a height is wrong somewhere.
 */
function mixed(times = 1): string {
  const section = [
    '# A heading that is long enough to wrap onto a second row at a narrow width',
    '',
    'A paragraph with *emphasis*, **strong** words, `code` and a [link](https://example.com/a/long/path).',
    '',
    'Short.',
    '',
    '- one',
    '- two has a rather long line that wraps over the room it is given by the list around it',
    '- three',
    '  - nested one',
    '  - nested two',
    '',
    '1. first',
    '2. second',
    '',
    '    third has a second paragraph in it',
    '',
    '- [ ] open task',
    '- [x] done task',
    '',
    '> a quote that goes on for long enough to take more than a single row of the pane',
    '',
    '| a | b |',
    '| - | - |',
    '| one | two words here |',
    '',
    '```js',
    'const answer = 42; // a line of code which is long enough to fold onto the row below it',
    '```',
    '',
    '---',
    '',
  ].join('\n');
  return `${section.repeat(times)}Closing words.[^1]\n\n[^1]: A note.\n`;
}

/** A table of `count` rows whose cells wrap differently, a code block of `count` lines, and text around them. */
function long(count: number): string {
  const table = [
    '| id | what it is | notes |',
    '| -: | - | :-: |',
    ...Array.from(
      { length: count },
      (_, i) =>
        `| ${i} | row ${i}${' with some words'.repeat(i % 4)} | ${i % 3 === 0 ? 'a note that is longer than the rest of this row' : 'n'} |`
    ),
  ].join('\n');
  const code = Array.from(
    { length: count },
    (_, i) => `const line${i} = ${i}; // ${'x'.repeat((i % 5) * 20)}`
  ).join('\n');
  return `# Before\n\n${table}\n\nBetween the two.\n\n\`\`\`js\n${code}\n\`\`\`\n\nAfter.\n`;
}

describe('MarkdownViewer', () => {
  describe('what it draws', () => {
    it.each([30, 60, 100])('should draw a document as markdown() does, at %i columns', (width) => {
      const source = mixed(3);
      const rows = whole(source, width);
      const view = mount(source, rows.length + 4);
      expect(view.draw(width).slice(0, rows.length)).toStrictEqual(rows);
    });

    it.each([30, 60, 100])(
      'should draw a long table and a long code block as markdown() does, at %i columns',
      (width) => {
        const source = long(130);
        const rows = whole(source, width);
        const view = mount(source, rows.length + 4);
        expect(view.draw(width).slice(0, rows.length)).toStrictEqual(rows);
      }
    );

    it('should draw highlighted code as markdown() does where a span runs across two pieces', () => {
      // a comment from the middle of one piece to the middle of the next, and a
      // string inside the first, so each cut meets a span that is open
      const lines = Array.from({ length: 130 }, (_, i) => `let a${i} = 'text' + ${i};`);
      lines[40] = '/* a comment that opens here';
      lines[70] = 'and closes here */ let b = 1;';
      const code = lines.join('\n');
      const source = `\`\`\`js\n${code}\n\`\`\`\n`;
      const highlight: MarkdownOptions['highlight'] = (text) => {
        const spans: HighlightSpan[] = [];
        const comment = {
          end: text.indexOf('*/') + 2,
          start: text.indexOf('/*'),
          token: 'comment',
        };
        spans.push(comment);
        for (const m of text.matchAll(/'[^']*'/g)) {
          spans.push({ end: m.index + m[0].length, start: m.index, token: 'string' });
        }
        return spans;
      };
      const width = 60;
      const options = { ...OPTIONS, colorLevel: 3 as const, highlight, width };
      const rows = markdown(source, options).split('\n');
      const host = MarkdownViewer({
        ...OPTIONS,
        colorLevel: 3,
        highlight,
        scrollbar: false,
        source,
        props: { 'flex-grow': 1, 'min-height': 0 },
      });
      const root = box({ 'flex-direction': 'column', height: rows.length + 2 }, host);
      const drawn = renderToLines(root, {
        cascade: themedCascade(),
        colorLevel: 3,
        height: rows.length + 2,
        width,
      });
      expect(drawn.slice(0, rows.length).map((row) => row.trimEnd())).toStrictEqual(
        rows.map((row) => row.trimEnd())
      );
      // and the cut is inside the comment, which is what makes this a test of it
      expect(rows[45]).toContain('\u001B[');
    });

    it('should draw nothing for no source, and a document for one that arrives', () => {
      const source = new State<string | undefined>(undefined);
      const view = mount(source, 6);
      expect(view.draw(40).join('')).toBe('');
      source.set('# Hello\n\nWorld');
      flush();
      expect(view.draw(40).slice(0, 3)).toStrictEqual(['Hello', '', 'World']);
    });

    it('should draw the same through a function as through a State', () => {
      const view = mount(() => '# Hello', 3);
      expect(view.draw(40)[0]).toBe('Hello');
    });
  });

  describe('what it builds', () => {
    it('should build the items in view of one long list, and not the list', () => {
      const items = Array.from({ length: 5000 }, (_, i) => `- Item number ${i}`).join('\n');
      const view = mount(`# Long\n\n${items}\n`, 12);
      const rows = view.draw(40);
      expect(rows.slice(0, 3)).toStrictEqual(['Long', '', '• Item number 0']);
      // a heading and the list's first ten items fill twelve rows, and nothing past that
      const built = count(view.root, 'sigil-markdown-unit');
      expect(built).toBeGreaterThan(0);
      expect(built).toBeLessThanOrEqual(14);
      // and the whole of it is a few hundred elements, not the tens of thousands
      expect(count(view.root)).toBeLessThan(400);
    });

    it('should build the rows in view of one long table, and not the table', () => {
      const rows = Array.from({ length: 5000 }, (_, i) => `| ${i} | row ${i} |`).join('\n');
      const view = mount(`# Long\n\n| id | what |\n| - | - |\n${rows}\n`, 12);
      const drawn = view.draw(40);
      expect(drawn.slice(0, 5)).toStrictEqual([
        'Long',
        '',
        'id    what',
        '────  ────────',
        '0     row 0',
      ]);
      // the heading and the first piece, and not the five thousand rows
      expect(count(view.root, 'sigil-table-row')).toBeLessThanOrEqual(80);
      expect(count(view.root)).toBeLessThan(900);
    });

    it('should build the lines in view of one long code block, and not the block', () => {
      const code = Array.from({ length: 5000 }, (_, i) => `line ${i}`).join('\n');
      const view = mount(`\`\`\`\n${code}\n\`\`\`\n`, 12);
      const drawn = view.draw(40);
      expect(drawn.slice(0, 2)).toStrictEqual(['  line 0', '  line 1']);
      expect(count(view.root, 'sigil-code-row')).toBeLessThanOrEqual(120);
      expect(count(view.root)).toBeLessThan(900);
    });

    it('should scroll through a long table and code block and draw each screen as the whole does', () => {
      const source = long(130);
      const width = 44;
      const height = 9;
      const rows = whole(source, width);
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      let at = 0;
      for (let step = 0; step < 400; step++) {
        viewport.scrollTo(0, at);
        const shown = view.draw(width);
        at = viewport.scroll?.y ?? 0;
        expect(shown, `at row ${at}`).toStrictEqual(slice(rows, at, height));
        if (at + height >= rows.length) {
          break;
        }
        at += 17;
      }
      expect(at + height).toBeGreaterThanOrEqual(rows.length);
    });

    it('should build more of a long document as a taller pane is given', () => {
      const items = Array.from({ length: 5000 }, (_, i) => `- Item number ${i}`).join('\n');
      const short = mount(items, 10);
      short.draw(40);
      const tall = mount(items, 40);
      tall.draw(40);
      expect(count(tall.root, 'sigil-markdown-unit')).toBeGreaterThan(
        count(short.root, 'sigil-markdown-unit')
      );
    });
  });

  describe('scrolling', () => {
    it('should draw each screen as the whole document would, scrolling down through it', () => {
      const source = mixed(4);
      const width = 44;
      const height = 9;
      const rows = whole(source, width);
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      let at = 0;
      for (let step = 0; step < 100; step++) {
        viewport.scrollTo(0, at);
        const shown = view.draw(width);
        at = viewport.scroll?.y ?? 0;
        expect(shown, `at row ${at}`).toStrictEqual(slice(rows, at, height));
        if (at + height >= rows.length) {
          break;
        }
        at += 4;
      }
      expect(at + height).toBeGreaterThanOrEqual(rows.length);
    });

    it('should know how long the document is once it has been drawn through', () => {
      const source = mixed(4);
      const width = 44;
      const height = 9;
      const rows = whole(source, width);
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      for (let at = 0; at < rows.length; at += 5) {
        viewport.scrollTo(0, at);
        view.draw(width);
      }
      // the last row of the whole is the last row of the range: what was a guess
      // for each piece is what the layout gave it, and the gap after the last is none
      viewport.scrollTo(0, 100_000);
      view.draw(width);
      view.draw(width);
      expect((viewport.scroll?.y ?? 0) + height).toBe(rows.length);
    });

    it('should reach the end with a second jump there, whatever the last pieces were guessed at', () => {
      // words that cannot share a row, so each paragraph is taller than its guess;
      // each different, so that the end of the document is a place and not a phase
      const paragraph = (i: number): string =>
        Array.from({ length: 10 }, () => String.fromCharCode(97 + (i % 26)).repeat(25)).join(' ');
      const source = Array.from({ length: 40 }, (_, i) => paragraph(i)).join('\n\n');
      const width = 44;
      const height = 20;
      const rows = whole(source, width);
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      // the first lands by the guess, and draws the pieces there at their height;
      // the second is the end of what is known now, and the length of what was
      // never drawn is a guess that says nothing about what is on screen
      for (let jump = 0; jump < 2; jump++) {
        viewport.scrollTo(0, 1e9);
        for (let i = 0; i < 4; i++) {
          view.draw(width);
        }
      }
      expect(view.draw(width)).toStrictEqual(slice(rows, rows.length - height, height));
    });

    it('should land on the end with the first End, whatever the last pieces were guessed at', () => {
      const source = tall(40);
      const width = 44;
      const height = 20;
      const rows = whole(source, width);
      const view = mount(source, height);
      view.draw(width);
      view.host.onKey?.(keyEvent('end'));
      for (let i = 0; i < 6; i++) {
        view.draw(width);
      }
      // what is on screen is the end of the document, though the offset is in the
      // heights of what was never drawn above it
      expect(view.draw(width)).toStrictEqual(slice(rows, rows.length - height, height));
    });

    // ending in a piece a few rows more than its guess, which a Page Down can reach
    // the guessed end of before it was ever in view -- and where the pieces before
    // it put its start is what decides that, so each length is tried. A test each,
    // because the thirty together outran one limit on a busy runner (SIG-1456)
    it.each(Array.from({ length: 30 }, (_, i) => [4 + (i % 15), 13 + (i % 2)] as const))(
      'should not move past rows nobody was shown when a Page Down is clamped at the guessed end, after %i paragraphs and %i words',
      (before, words) => {
        const width = 44;
        const height = 12;
        const last = Array.from({ length: words }, (_, i) => String(i).padStart(25, 'z')).join(' ');
        const source = `${tall(before, 6)}\n\n${last}`;
        const rows = whole(source, width);
        const view = mount(source, height);
        const { viewport } = scrollControl(view.host) as { viewport: Element };
        view.draw(width);
        const seen = new Set<string>();
        for (let step = 0; step < 400; step++) {
          for (const row of view.draw(width)) {
            seen.add(row);
          }
          const was = viewport.scroll?.y ?? 0;
          view.host.onKey?.(keyEvent('pagedown'));
          view.draw(width);
          view.draw(width);
          if ((viewport.scroll?.y ?? 0) === was) {
            break;
          }
        }
        // a page is a row short of the view, so no row is skipped between two
        expect(rows.filter((row) => row !== '' && !seen.has(row))).toStrictEqual([]);
      }
    );

    it('should land on the end with the first End when the last piece was drawn before', () => {
      // the end piece is known and the ones above it in the last screen are not
      const footer = 'footer '.repeat(30).trim();
      const body = (count: number): string => `${tall(count)}\n\n${footer}`;
      const source = new State(body(20));
      const width = 44;
      const height = 12;
      const view = mount(source, height);
      view.draw(width);
      view.host.onKey?.(keyEvent('end'));
      for (let i = 0; i < 6; i++) {
        view.draw(width);
      }
      view.host.onKey?.(keyEvent('home'));
      view.draw(width);
      source.set(body(26));
      flush();
      view.draw(width);
      view.host.onKey?.(keyEvent('end'));
      for (let i = 0; i < 6; i++) {
        view.draw(width);
      }
      const rows = whole(source.get(), width);
      expect(view.draw(width)).toStrictEqual(slice(rows, rows.length - height, height));
    });

    it('should not follow an End that the reader leaves with a key before it settles', () => {
      const source = tall(40);
      const width = 44;
      const height = 20;
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      view.host.onKey?.(keyEvent('end'));
      view.host.onKey?.(keyEvent('up'));
      const at = viewport.scroll?.y ?? 0;
      for (let i = 0; i < 6; i++) {
        view.draw(width);
      }
      // moved by the pieces drawn above it and no more: still a row short of an end
      // it was not asked to settle on
      expect(viewport.scroll?.y ?? 0).toBeLessThan(scrollRange(viewport).y);
      expect(at).toBeGreaterThan(0);
    });

    it('should keep what is read where it is, scrolling up into what was never drawn', () => {
      const source = mixed(5);
      const width = 44;
      const height = 9;
      const rows = whole(source, width);
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      // a jump, so that everything above is a guess
      viewport.scrollTo(0, Math.floor(rows.length * 0.7));
      let before = view.draw(width);
      for (let step = 0; step < 60; step++) {
        viewport.scrollTo(0, (viewport.scroll?.y ?? 0) - 1);
        const now = view.draw(width);
        // one row up shows what was on screen a row lower, whatever the guesses were
        expect(now.slice(1), `step ${step}`).toStrictEqual(before.slice(0, -1));
        before = now;
      }
    });
  });

  describe('with tail', () => {
    const width = 44;
    const height = 12;
    /** The document drawn through enough frames for what it grows by to be laid out. */
    const settled = (view: { draw: (width: number) => string[] }): string[] => {
      let rows = view.draw(width);
      for (let i = 0; i < 6; i++) {
        rows = view.draw(width);
      }
      return rows;
    };
    const endOf = (source: string): string[] => {
      const rows = whole(source, width);
      return slice(rows, rows.length - height, height);
    };

    it('should follow a document that grows at the end', () => {
      let text = tall(12);
      const source = new State(text);
      const view = mount(source, height, { tail: true });
      expect(settled(view)).toStrictEqual(endOf(text));
      for (let i = 12; i < 16; i++) {
        text = `${text}\n\n${tall(i + 1)
          .split('\n\n')
          .at(-1)}`;
        source.set(text);
        flush();
        expect(settled(view), `after ${i - 11} appended`).toStrictEqual(endOf(text));
      }
    });

    it('should follow the paragraph being written at the end', () => {
      // a streamed reply: the last piece gets longer a word at a time
      let text = `${tall(6)}\n\nThe reply`;
      const source = new State(text);
      const view = mount(source, height, { tail: true });
      settled(view);
      for (let word = 0; word < 40; word++) {
        text = `${text} ${'w'.repeat(20)}${word}`;
        source.set(text);
        flush();
        expect(settled(view), `after ${word} words`).toStrictEqual(endOf(text));
      }
    });

    it('should stop following when the reader scrolls up, and follow again at the end', () => {
      let text = tall(12);
      const source = new State(text);
      const view = mount(source, height, { tail: true });
      settled(view);
      view.host.onKey?.(keyEvent('up'));
      view.host.onKey?.(keyEvent('up'));
      const reading = settled(view);
      expect(reading).not.toStrictEqual(endOf(text));
      // text arrives below what is being read, and does not move it
      text = `${text}\n\n${'x'.repeat(25)}\n\n${'y'.repeat(25)}`;
      source.set(text);
      flush();
      expect(settled(view)).toStrictEqual(reading);
      // the end is following again
      view.host.onKey?.(keyEvent('end'));
      expect(settled(view)).toStrictEqual(endOf(text));
      text = `${text}\n\n${'z'.repeat(25)}`;
      source.set(text);
      flush();
      expect(settled(view)).toStrictEqual(endOf(text));
    });

    it('should follow again when the reader pages down onto the end', () => {
      let text = tall(12);
      const source = new State(text);
      const view = mount(source, height, { tail: true });
      settled(view);
      view.host.onKey?.(keyEvent('home'));
      settled(view);
      // down by pages, each drawn, so that what is read has been measured
      for (let page = 0; page < 40; page++) {
        view.host.onKey?.(keyEvent('pagedown'));
        settled(view);
      }
      expect(settled(view)).toStrictEqual(endOf(text));
      text = `${text}\n\n${'x'.repeat(25)}\n\n${'y'.repeat(25)}`;
      source.set(text);
      flush();
      expect(settled(view)).toStrictEqual(endOf(text));
    });

    it('should follow again when the reader pages onto an end that changed while they were away', () => {
      let text = `${tall(12)}\n\nThe reply`;
      const source = new State(text);
      const view = mount(source, height, { tail: true });
      settled(view);
      view.host.onKey?.(keyEvent('home'));
      settled(view);
      // the end changes while the reader is at the top, so it is not drawn
      text = `${text}\n\nOne more line.`;
      source.set(text);
      flush();
      settled(view);
      for (let page = 0; page < 40; page++) {
        view.host.onKey?.(keyEvent('pagedown'));
        settled(view);
      }
      expect(settled(view)).toStrictEqual(endOf(text));
      text = `${text}\n\n${'x'.repeat(25)}\n\n${'y'.repeat(25)}`;
      source.set(text);
      flush();
      expect(settled(view)).toStrictEqual(endOf(text));
    });

    it('should say whether it is following through a State, and follow when it is written', () => {
      const following = new State(true);
      let text = tall(12);
      const source = new State(text);
      const view = mount(source, height, { tail: following });
      settled(view);
      expect(following.get()).toBe(true);

      view.host.onKey?.(keyEvent('pageup'));
      settled(view);
      expect(following.get()).toBe(false);
      text = `${text}\n\n${'x'.repeat(25)}`;
      source.set(text);
      flush();
      const reading = settled(view);
      expect(reading).not.toStrictEqual(endOf(text));

      following.set(true);
      flush();
      expect(settled(view)).toStrictEqual(endOf(text));
      following.set(false);
      flush();
      text = `${text}\n\n${'y'.repeat(25)}`;
      source.set(text);
      flush();
      expect(settled(view)).not.toStrictEqual(endOf(text));
    });

    it('should not follow until it is asked to', () => {
      let text = tall(12);
      const source = new State(text);
      const view = mount(source, height);
      const top = settled(view);
      text = `${text}\n\nmore`;
      source.set(text);
      flush();
      expect(settled(view)).toStrictEqual(top);
    });

    it('should refuse a tail that is not a boolean or a State', () => {
      expect(() => MarkdownViewer({ source: 'a', tail: 'yes' as unknown as boolean })).toThrow(
        TypeError
      );
    });
  });

  describe('a document that changes', () => {
    it('should keep the piece at the top where it is when what is above it changes', () => {
      const source = new State(mixed(4));
      const width = 44;
      const height = 9;
      const view = mount(source, height);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(width);
      const at = Math.floor(whole(source.get(), width).length / 2);
      viewport.scrollTo(0, at);
      view.draw(width);
      const before = view.draw(width);
      // a word added to the first paragraph, which is far above the view and a row longer
      source.set(
        source
          .get()
          .replace(
            'A paragraph with',
            'A paragraph, grown by enough words that it wraps one row further than it did, with'
          )
      );
      flush();
      expect(view.draw(width)).toStrictEqual(before);
    });

    it('should draw what the whole document draws after each of a run of edits', () => {
      // read incrementally (SIG-839): what an edit leaves alone is not read again,
      // so what it changes elsewhere -- a definition a reference above it uses, a
      // footnote's number, a list that grows -- has to be read again anyway
      const steps = [
        'A [reference][r] and a note[^1] and [^2].\n\n- one\n- two\n\n[^1]: First.\n\n[^2]: Second.\n',
        'A [reference][r] and a note[^1] and [^2].\n\n- one\n- two\n- three\n\n[^1]: First.\n\n[^2]: Second.\n',
        'A [reference][r] and a note[^1] and [^2].\n\n- one\n- two\n- three\n\n[r]: https://example.com\n\n[^1]: First.\n\n[^2]: Second.\n',
        'A [reference][r] and a note[^2] and [^1].\n\n- one\n\n- two\n- three\n\n[r]: https://example.com\n\n[^1]: First.\n\n[^2]: Second.\n',
        '# A title\n\nA [reference][r] and a note[^2] and [^1].\n\n- one\n\n- two\n- three\n\n[r]: https://example.com\n\n[^1]: First.\n\n[^2]: Second.\n',
        'A title\n',
      ];
      const source = new State(steps[0] as string);
      const view = mount(source, 30);
      for (const step of steps) {
        source.set(step);
        flush();
        expect(view.draw(40), step).toStrictEqual(slice(whole(step, 40), 0, 30));
      }
    });

    it('should keep what it measured of a piece an edit changed, until it draws it again', () => {
      // ten words that cannot share a row at this width, which is more rows than
      // their characters over the room make: a guess is wrong about this paragraph
      const word = (letter: string): string => letter.repeat(25);
      const paragraph = (letter: string): string =>
        Array.from({ length: 10 }, () => word(letter)).join(' ');
      const source = new State(`# Title\n\n${paragraph('a')}\n\n${'Tail.\n\n'.repeat(12)}`);
      const view = mount(source, 5);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(44);
      // drawn through to the end, so the paragraph is measured and then out of view
      for (let at = 0; at < 40; at += 3) {
        viewport.scrollTo(0, at);
        view.draw(44);
      }
      viewport.scrollTo(0, 100_000);
      view.draw(44);
      view.draw(44);
      const range = scrollRange(viewport).y;
      source.set(source.get().replace(paragraph('a'), paragraph('b')));
      flush();
      view.draw(44);
      expect(scrollRange(viewport).y).toBe(range);
    });

    it('should stay as far into the piece being edited as it was', () => {
      // the piece straddling the top of the view is the one typed in, and an
      // edited piece has a new key, so it is not found by the one it had
      const lines = Array.from({ length: 80 }, (_, i) => `line ${i}`);
      const source = new State(`\`\`\`\n${lines.join('\n')}\n\`\`\`\n`);
      const view = mount(source, 10);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(40);
      viewport.scrollTo(0, 40);
      const before = view.draw(40);
      source.set(`\`\`\`\n${lines.join('\n')}\nline 80\n\`\`\`\n`);
      flush();
      expect(view.draw(40)).toStrictEqual(before);
      expect(viewport.scroll?.y).toBe(40);
    });

    it('should not take the heights of another document for its own', () => {
      const long = (letter: string): string =>
        Array.from({ length: 10 }, () => letter.repeat(25)).join(' ');
      const many = (text: (i: number) => string): string =>
        Array.from({ length: 50 }, (_, i) => text(i)).join('\n\n');
      const first = many((i) => long(String.fromCharCode(97 + (i % 26))));
      const second = many((i) => `Short ${i}.`);
      const range = (source: string, through?: string): number => {
        const view = mount(through ?? source, 5);
        const { viewport } = scrollControl(view.host) as { viewport: Element };
        view.draw(44);
        if (through !== undefined) {
          for (let at = 0; at < 600; at += 4) {
            viewport.scrollTo(0, at);
            view.draw(44);
          }
        }
        return scrollRange(viewport).y;
      };
      expect(range(second)).toBe(range(second));
      // drawn through the first document, and then given the second, it knows
      // no more about the second than a viewer that was given it
      const state = new State(first);
      const view = mount(state, 5);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(44);
      for (let at = 0; at < 600; at += 4) {
        viewport.scrollTo(0, at);
        view.draw(44);
      }
      viewport.scrollTo(0, 0);
      view.draw(44);
      state.set(second);
      flush();
      view.draw(44);
      expect(scrollRange(viewport).y).toBe(range(second));
    });

    it('should draw nothing for a document taken away while it is scrolled, and the document when it is back', () => {
      const source = new State<string | undefined>(mixed(3));
      const view = mount(source, 8);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(44);
      viewport.scrollTo(0, 30);
      view.draw(44);
      source.set(undefined);
      flush();
      expect(view.draw(44).join('')).toBe('');
      source.set(mixed(3));
      flush();
      expect(view.draw(44).join('')).not.toBe('');
    });

    it('should stay where it is when the piece at the top is typed in, among others', () => {
      const lines = Array.from({ length: 80 }, (_, i) => `line ${i}`);
      const text = (extra: string[]): string =>
        `Before.\n\n\`\`\`\n${[...lines, ...extra].join('\n')}\n\`\`\`\n\nAfter.\n`;
      const source = new State(text([]));
      const view = mount(source, 10);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(40);
      viewport.scrollTo(0, 40);
      view.draw(40);
      const before = view.draw(40);
      const y = viewport.scroll?.y;
      // a line added below the view, in the piece the view is in: the piece grows
      // by what is below, and what is read does not move
      source.set(text(['line 80']));
      flush();
      expect(view.draw(40)).toStrictEqual(before);
      expect(viewport.scroll?.y).toBe(y);
    });

    it('should stay where it is when the only piece is typed in', () => {
      const paragraph = (extra: string): string =>
        Array.from({ length: 60 }, (_, i) => `${String(i).padStart(2, '0')}${'x'.repeat(23)}`).join(
          ' '
        ) + extra;
      const source = new State(paragraph(''));
      const view = mount(source, 6);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(44);
      viewport.scrollTo(0, 30);
      const before = view.draw(44);
      source.set(paragraph(' y'));
      flush();
      expect(view.draw(44)).toStrictEqual(before);
      expect(viewport.scroll?.y).toBe(30);
    });

    it('should stay where it is when a piece above is edited among pieces equal to it', () => {
      const items = (todo: string): string =>
        Array.from({ length: 100 }, (_, i) => (i === 2 ? todo : '- TODO')).join('\n');
      const text = (todo: string): string => `${items(todo)}\n\n${'Para.\n\n'.repeat(5)}`;
      const source = new State(text('- TODO'));
      const view = mount(source, 6);
      const { viewport } = scrollControl(view.host) as { viewport: Element };
      view.draw(30);
      viewport.scrollTo(0, 97);
      view.draw(30);
      const before = view.draw(30);
      source.set(text('- TODO!'));
      flush();
      expect(view.draw(30)).toStrictEqual(before);
    });

    it('should draw a new document from the top of what it holds', () => {
      const source = new State('# One\n\nFirst');
      const view = mount(source, 4);
      expect(view.draw(40).slice(0, 3)).toStrictEqual(['One', '', 'First']);
      source.set('# Two\n\nSecond');
      flush();
      expect(view.draw(40).slice(0, 3)).toStrictEqual(['Two', '', 'Second']);
    });
  });

  describe('the width', () => {
    it('should draw again at the width the layout gives it', () => {
      const source = mixed(2);
      const view = mount(source, whole(source, 30).length + 4);
      expect(view.draw(100).slice(0, 3)).toStrictEqual(whole(source, 100).slice(0, 3));
      const narrow = whole(source, 30);
      expect(view.draw(30).slice(0, narrow.length)).toStrictEqual(narrow);
      const wide = whole(source, 100);
      expect(view.draw(100).slice(0, wide.length)).toStrictEqual(wide);
    });
    it('should lay out again for a new width, and not with the heights of the old one', () => {
      const source = mixed(4);
      const range = (through: boolean): number => {
        const view = mount(source, 9);
        const { viewport } = scrollControl(view.host) as { viewport: Element };
        if (through) {
          view.draw(100);
          for (let at = 0; at < 200; at += 5) {
            viewport.scrollTo(0, at);
            view.draw(100);
          }
          viewport.scrollTo(0, 0);
        }
        view.draw(30);
        return scrollRange(viewport).y;
      };
      expect(range(true)).toBe(range(false));
    });
  });

  describe('its arguments', () => {
    it('should refuse to be built without a source', () => {
      expect(() => MarkdownViewer({} as MarkdownViewerProps)).toThrow(/source/u);
    });
  });
});
