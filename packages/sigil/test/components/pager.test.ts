import { strip } from '../../src/ansi/index.js';
import type { Key } from '../../src/components/keys.js';
import {
  createPager,
  MAX_MATCHES,
  page,
  type PagerOptions,
  pagerLines,
  searchLines,
  searchPattern,
  softWrap,
} from '../../src/components/pager.js';
import { scrollControl } from '../../src/components/scroll-box.js';
import { Element, renderToLines, scrollRange } from '../../src/element/index.js';
import { __, loadCatalog } from '../../src/i18n/index.js';
import { createInput, type KeyEvent } from '../../src/input/index.js';
import { State } from '../../src/signals/index.js';
import { createTestTerminal, ctrl, KEYS } from '../../src/testing/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { stringWidth } from '../../src/width/index.js';
import { until } from '../until.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The pager: a document in a scroll box, with a keymap, a gutter and a search.
 *
 * The element is driven the way the scroll box's own tests drive theirs --
 * through the handler the router would call, over a tree `renderToLines()` laid
 * out -- and `page()` through a test terminal, because what it adds is the screen
 * and the keyboard.
 */

afterEach(async () => {
  await loadCatalog(undefined, {});
});

const ESC = String.fromCharCode(0x1b);

/** Thirty lines, every third one long enough to fold at twenty columns. */
const DOC = Array.from({ length: 30 }, (_, i) =>
  i % 3 === 0 ? `line ${i + 1} alpha beta gamma delta` : `line ${i + 1}`
).join('\n');

/** A pager laid out at a size, and a way to lay it out again and read it. */
function laid(
  opts: Partial<PagerOptions> = {},
  size: { height?: number; width?: number } = {}
): {
  draw: (width?: number, colorLevel?: 0 | 1) => string[];
  key: (name: string, mods?: Partial<Key>) => boolean;
  pager: ReturnType<typeof createPager>;
  top: () => number;
  viewport: Element;
} {
  const height = size.height ?? 6;
  const pager = createPager({ content: DOC, ...opts, props: { height, ...opts.props } });
  let last = size.width ?? 24;
  const draw = (width = last, colorLevel: 0 | 1 = 0): string[] => {
    last = width;
    return renderToLines(pager.element, {
      cascade: themedCascade(),
      colorLevel,
      height,
      width,
    });
  };
  draw();
  const key = (name: string, mods: Partial<Key> = {}): boolean => {
    const event = keyEvent(name, mods);
    pager.element.onKey?.(event);
    draw();
    return event.claimed();
  };
  const { viewport } = scrollControl(pager.element.children[0]!)!;
  return { draw, key, pager, top: () => viewport.scroll?.y ?? 0, viewport };
}

/** A key event as the router builds one, with a record of whether it was stopped. */
function keyEvent(name: string, mods: Partial<Key> = {}): KeyEvent & { claimed: () => boolean } {
  let stopped = false;
  const key: Key = { ctrl: false, meta: false, name, sequence: '', shift: false, ...mods };
  return {
    claimed: () => stopped,
    current: undefined,
    key,
    paste: false,
    stop(): void {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
    target: undefined,
  };
}

/** `Element.parent` as the prototype defines it, for reading past a shadowed one. */
const PARENT = Object.getOwnPropertyDescriptor(Element.prototype, 'parent')!.get! as (
  this: Element
) => Element | undefined;

/** The pager's row elements currently in the tree, in document order. */
function pagerRows(root: Element): Element[] {
  const out: Element[] = [];
  const walk = (element: Element): void => {
    if (element.classes.includes('sigil-pager-line')) {
      out.push(element);
      return;
    }
    for (const child of element.children) {
      walk(child);
    }
  };
  walk(root);
  return out;
}

/** Types a search the way a reader does: `/`, the query, Enter. */
function type(key: (name: string) => boolean, query: string): void {
  key('/');
  for (const char of query) {
    key(char === ' ' ? 'space' : char);
  }
  key('enter');
}

/** The status line's message: the last row, without the position at its end. */
function status(lines: string[]): string {
  return (lines.at(-1) ?? '').replace(/\s*\d+%$/, '').trim();
}

describe('pagerLines()', () => {
  it('should read one trailing newline as a terminator rather than an empty line', () => {
    expect(pagerLines('a\nb\n')).to.deep.equal(['a', 'b']);
    expect(pagerLines('a\nb\n\n')).to.deep.equal(['a', 'b', '']);
    expect(pagerLines('a\r\nb')).to.deep.equal(['a', 'b']);
    expect(pagerLines('')).to.deep.equal(['']);
  });

  it('should strip escape sequences rather than show them', () => {
    expect(pagerLines(`${ESC}[31mred${ESC}[0m plain`)).to.deep.equal(['red plain']);
  });

  it('should expand a tab to the next stop of eight columns', () => {
    expect(pagerLines('a\tb')).to.deep.equal([`a${' '.repeat(7)}b`]);
    expect(pagerLines('abcdefgh\tx')).to.deep.equal([`abcdefgh${' '.repeat(8)}x`]);
    // a wide character is two columns, so the stop is six spaces away, not seven
    expect(pagerLines('日\tx')).to.deep.equal([`日${' '.repeat(6)}x`]);
  });

  it('should take the lines as given when handed an array', () => {
    expect(pagerLines(['one', 'two', ''])).to.deep.equal(['one', 'two', '']);
  });
});

describe('softWrap()', () => {
  it('should fold at the column and keep every character in order', () => {
    const line = 'the quick brown fox jumps';
    const rows = softWrap(line, 10);
    expect(rows).to.deep.equal([
      [0, 10],
      [10, 20],
      [20, 25],
    ]);
    // the fold drops nothing and moves nothing, which is what lets a match find
    // its row by offset
    expect(rows.map(([a, b]) => line.slice(a, b)).join('')).to.equal(line);
  });

  it('should move a wide character that would straddle the edge to the next row', () => {
    const line = 'ab日本';
    const rows = softWrap(line, 3);
    expect(rows.map(([a, b]) => line.slice(a, b))).to.deep.equal(['ab', '日', '本']);
    for (const [a, b] of rows) {
      expect(stringWidth(line.slice(a, b))).toBeLessThanOrEqual(3);
    }
  });

  it('should never split a grapheme cluster', () => {
    const line = 'e\u0301e\u0301e\u0301';
    expect(softWrap(line, 2).map(([a, b]) => line.slice(a, b))).to.deep.equal([
      'e\u0301e\u0301',
      'e\u0301',
    ]);
  });

  it('should give an empty line one empty row, and not fold below one column', () => {
    expect(softWrap('', 10)).to.deep.equal([[0, 0]]);
    expect(softWrap('abc', 0)).to.deep.equal([[0, 3]]);
    expect(softWrap('abc', Number.NaN)).to.deep.equal([[0, 3]]);
  });
});

describe('searchLines()', () => {
  it('should read a query literally by default', () => {
    expect(searchLines(['abc', 'a.c'], 'a.c').matches).to.deep.equal([
      { end: 3, line: 1, start: 0 },
    ]);
    // every character a pattern would read as syntax, taken as itself
    expect(
      searchLines(['f(x) [1] {2} a|b ^$ \\ /'], '(x) [1] {2} a|b ^$ \\ /').matches
    ).to.have.length(1);
  });

  // one at a time, beside a line it must not match, so that a character the
  // escape leaves out is caught by name -- a `/` included, which the pager's
  // own class once escaped and `escapeRegExp()` does not need to under `u`
  it.each([...'\\^$.*+?()[]{}|/-'])('should take %j as itself', (char) => {
    const lines = ['xyz', `x${char}y`, `${char}${char}`];
    const { error, matches } = searchLines(lines, `x${char}y`);
    expect(error).to.equal(undefined);
    expect(matches).to.deep.equal([{ end: 3, line: 1, start: 0 }]);
    expect(searchLines(lines, char).matches.map((it) => it.line)).to.deep.equal([1, 2, 2]);
  });

  it('should match either case unless the query has a capital in it', () => {
    expect(searchLines(['Alpha', 'alpha'], 'alpha').matches).to.have.length(2);
    expect(searchLines(['Alpha', 'alpha'], 'Alpha').matches).to.deep.equal([
      { end: 5, line: 0, start: 0 },
    ]);
  });

  it('should not read an escape in a pattern as a capital somebody typed', () => {
    // `\S` is not an upper-case query, so the case still folds
    expect(searchLines(['ALPHA'], '\\Sl', 'regex').matches).to.have.length(1);
    expect(searchLines(['ALPHA'], 'Al', 'regex').matches).to.have.length(0);
  });

  it('should read a regular expression in regex mode', () => {
    expect(searchLines(['v1.2', 'v10'], 'v\\d+$', 'regex').matches).to.deep.equal([
      { end: 3, line: 1, start: 0 },
    ]);
  });

  it('should report a pattern that does not compile rather than throw', () => {
    const result = searchLines(['a(b'], 'a(', 'regex');
    expect(result.matches).to.deep.equal([]);
    expect(result.error).to.be.a('string').and.not.equal('');
  });

  it('should report an engine error mid-match rather than throw', () => {
    // a line whose search throws, standing in for a pattern that recurses past
    // the stack: what is pinned is that the throw is caught, whatever caused it
    const hostile = {
      matchAll(): never {
        throw new RangeError('Maximum call stack size exceeded');
      },
    } as unknown as string;
    const result = searchLines(['fine', hostile], 'x', 'regex');
    expect(result.error).to.equal('Maximum call stack size exceeded');
    expect(result.matches).to.deep.equal([]);
  });

  it('should count a zero-length match once per line, and only where nothing else matched', () => {
    // `^$` finds the blank lines and nothing else, once each
    expect(searchLines(['a', '', 'b', ''], '^$', 'regex').matches).to.deep.equal([
      { end: 0, line: 1, start: 0 },
      { end: 0, line: 3, start: 0 },
    ]);
    // `a*` matches empty at every column; on a line with a real match only the
    // real one counts, and a line with none counts once rather than per column
    expect(searchLines(['baaa', 'xyz'], 'a*', 'regex').matches).to.deep.equal([
      { end: 4, line: 0, start: 1 },
      { end: 0, line: 1, start: 0 },
    ]);
  });

  it('should stop at MAX_MATCHES and say it stopped', () => {
    const lines = Array.from({ length: Math.ceil(MAX_MATCHES / 1000) + 1 }, () => 'a'.repeat(1000));
    const result = searchLines(lines, 'a');
    expect(result.matches).to.have.length(MAX_MATCHES);
    expect(result.truncated).to.equal(true);
  });

  it('should find nothing for an empty query', () => {
    expect(searchLines(['a'], '')).to.deep.equal({ matches: [], truncated: false });
  });
});

describe('searchPattern()', () => {
  it('should be the reading searchLines() makes of a query, for a view that holds its own lines', () => {
    // literal, so the punctuation in a path or a version is itself
    expect('a.c abc'.search(searchPattern('b'))).to.equal(5);
    expect('abc'.search(searchPattern('a.c'))).to.equal(-1);
    // smart case, and an escape is not a capital somebody typed
    expect(searchPattern('alpha').flags).to.equal('giu');
    expect(searchPattern('Alpha').flags).to.equal('gu');
    expect(searchPattern('\\Sl', 'regex').flags).to.equal('giu');
    expect(searchPattern('v\\d+$', 'regex').test('v10')).to.equal(true);
  });

  it('should throw what a regular expression that does not compile says', () => {
    expect(() => searchPattern('a(', 'regex')).to.throw(SyntaxError);
    expect(searchLines(['a(b'], 'a(', 'regex').error).to.be.a('string');
  });
});

describe('createPager()', () => {
  describe('drawing', () => {
    it('should number a folded line once, on its first row', () => {
      const { draw } = laid({ lineNumbers: true });
      const lines = draw().map((line) => line.replace(/[│█]$/, '').trimEnd());
      expect(lines.slice(0, 4)).to.deep.equal([
        ' 1 line 1 alpha beta ga',
        '   mma delta',
        ' 2 line 2',
        ' 3 line 3',
      ]);
    });

    it('should leave the gutter out where line numbers were not asked for', () => {
      const { draw } = laid();
      expect(draw()[0]).to.match(/^line 1 alpha/);
    });

    it('should fold at the room left by the gutter and the scrollbar', () => {
      const { draw } = laid({ lineNumbers: true }, { width: 16 });
      // 16 columns, less one for the bar and three for the gutter, is twelve
      expect(draw()[0]).to.equal(' 1 line 1 alpha█');
      expect(draw()[1]).to.equal('    beta gamma │');
    });

    it('should cut each line at the edge instead of folding it where wrap is off', () => {
      const { draw } = laid({ wrap: false }, { width: 12 });
      const lines = draw();
      expect(lines[0]).to.equal('line 1 alph█');
      expect(lines[1]).to.equal('line 2     │');
    });

    it('should show where the window is, as a percentage of the rows', () => {
      const { draw, key } = laid();
      expect(draw().at(-1)).to.match(/ 13%$/);
      key('G');
      expect(draw().at(-1)).to.match(/ 100%$/);
    });
  });

  describe('search', () => {
    it('should highlight every match inverse, and the current one in the accent too', () => {
      const { draw, pager } = laid();
      pager.search('line');
      const lines = draw(24, 1);
      // the first `line` is current: inverse and cyan
      expect(lines[0]).to.contain(`${ESC}[7;36mline${ESC}[27;39m`);
    });

    it('should mark a match that is not current inverse alone', () => {
      const { draw, pager } = laid();
      pager.search('line');
      const lines = draw(24, 1);
      expect(lines[2]).to.contain(`${ESC}[7mline${ESC}[27m`);
    });

    it('should widen a highlight to whole grapheme clusters rather than split an accent off', () => {
      const { draw, pager } = laid({ content: 'cafe\u0301 x' });
      pager.search('e');
      // the match is the base letter; the accent after it is drawn inside the
      // highlight rather than left as a lone combining mark nothing can draw
      expect(draw(24, 1)[0]).to.contain(`${ESC}[7;36me\u0301${ESC}[27;39m`);
    });

    it('should say which match is current and how many there are', () => {
      const { draw, pager } = laid({}, { width: 40 });
      expect(pager.search('gamma')).to.equal(10);
      expect(status(draw())).to.match(/^\/gamma {2}match 1 of 10/);
      pager.next();
      expect(status(draw())).to.match(/match 2 of 10/);
    });

    it('should say so when nothing matched, and not throw over a bad pattern', () => {
      const { draw, pager } = laid({ search: 'regex' }, { width: 40 });
      expect(pager.search('zebra')).to.equal(0);
      expect(status(draw())).to.match(/^No matches for zebra/);
      expect(() => pager.search('a(')).not.to.throw();
      expect(pager.error).to.be.a('string');
      expect(status(draw())).to.match(/^Invalid pattern: a\(/);
    });

    it('should translate what the status line says', async () => {
      await loadCatalog(
        {
          de: async () => ({
            'No matches for {0}': 'Keine Treffer für {0}',
            'match {0} of {1}': 'Treffer {0} von {1}',
          }),
        },
        {},
        'de'
      );
      const { draw, pager } = laid({}, { width: 40 });
      pager.search('zebra');
      expect(status(draw())).to.match(/^Keine Treffer für zebra/);
      pager.search('gamma');
      expect(status(draw())).to.match(/Treffer 1 von 10/);
      expect(__`match ${1} of ${2}`).to.equal('Treffer 1 von 2');
    });

    it('should start at the first match at or below the top of the window', () => {
      const { key, pager, top } = laid();
      key('G');
      const at = top();
      pager.search('gamma');
      // the current match is on screen, and is not the first one in the document
      expect(pager.current).to.be.greaterThan(0);
      expect(top()).to.equal(at);
    });

    it('should step with n and N, wrapping at both ends', () => {
      const { key, pager } = laid();
      pager.search('gamma');
      expect(pager.current).to.equal(0);
      key('N');
      expect(pager.current).to.equal(9);
      key('n');
      expect(pager.current).to.equal(0);
      key('n');
      expect(pager.current).to.equal(1);
    });

    it('should step from where the reader is after paging away, not from the last match', () => {
      const { key, pager, top } = laid();
      pager.search('gamma');
      expect(pager.current).to.equal(0);
      // well past the first few matches, without stepping through them
      key('space');
      key('space');
      key('space');
      const at = top();
      key('n');
      // the match `n` lands on is the first one at or below where the window was,
      // which is not the second match in the document
      expect(pager.current).to.be.greaterThan(1);
      expect(top()).to.be.greaterThanOrEqual(at);
    });

    it('should move the window only when the match is off screen', () => {
      const { key, pager, top } = laid({}, { height: 12 });
      pager.search('line');
      expect(top()).to.equal(0);
      key('n');
      key('n');
      // the third match is still on the first screen
      expect(top()).to.equal(0);
    });

    it('should show a folded line from its first row when that keeps the match on screen', () => {
      const { draw, pager } = laid();
      pager.search('delta');
      pager.next();
      // the second `delta` is on line 4's second row; the line arrives whole
      expect(draw()[0]).to.match(/^line 4 alpha beta/);
    });

    it('should shift the view sideways to a match past the edge where wrap is off', () => {
      const long = `${'x'.repeat(60)} needle`;
      const { draw, pager } = laid({ content: long, wrap: false }, { width: 20 });
      pager.search('needle');
      expect(draw()[0]).to.contain('needle');
    });

    it('should clear the search and its highlights on Escape', () => {
      const { draw, key, pager } = laid();
      pager.search('gamma');
      expect(key('escape')).to.equal(true);
      expect(pager.query).to.equal(undefined);
      expect(pager.matchCount).to.equal(0);
      expect(draw(24, 1).join('\n')).not.to.contain(`${ESC}[7`);
      // and with nothing to clear, Escape is not the pager's
      expect(key('escape')).to.equal(false);
    });
  });

  describe('typing a search', () => {
    it('should search for what was typed after a slash, on Enter', () => {
      const { draw, key, pager } = laid();
      key('/');
      key('g');
      key('a');
      expect(status(draw())).to.match(/^\/ga/);
      key('enter');
      expect(pager.query).to.equal('ga');
      expect(pager.matchCount).to.equal(10);
    });

    it('should take a space and claim the letters that would otherwise move the window', () => {
      const { key, pager, top } = laid();
      key('/');
      // `d`, `G` and space are all pager keys outside the field
      expect(key('d')).to.equal(true);
      expect(key('space')).to.equal(true);
      expect(key('G')).to.equal(true);
      key('enter');
      expect(top()).to.equal(0);
      expect(pager.query).to.equal('d G');
    });

    it('should drop the last character on Backspace, and leave the field when it is empty', () => {
      const { draw, key, pager } = laid();
      key('/');
      key('a');
      key('backspace');
      expect(status(draw())).to.match(/^\/$/);
      key('backspace');
      expect(status(draw())).not.to.match(/^\//);
      // out of the field, so `G` is a key again
      key('G');
      expect(pager.query).to.equal(undefined);
    });

    it('should drop a whole grapheme cluster on Backspace', () => {
      const { draw, key } = laid();
      key('/');
      key('x');
      // a decomposed e-acute arrives as two keys, the base and then its accent
      key('e');
      key(String.fromCodePoint(0x301));
      key('backspace');
      expect(status(draw())).to.match(/^\/x$/);
    });

    it('should leave the field on Escape and keep the search that was there', () => {
      const { key, pager } = laid();
      pager.search('gamma');
      key('/');
      key('z');
      key('escape');
      expect(pager.query).to.equal('gamma');
    });

    it('should repeat the last search on an empty Enter', () => {
      const { key, pager } = laid();
      type(key, 'beta');
      key('/');
      key('enter');
      expect(pager.query).to.equal('beta');
      expect(pager.matchCount).to.equal(10);
    });

    it('should leave a key it has no use for to whatever is around it', () => {
      const { key } = laid();
      key('/');
      expect(key('tab')).to.equal(false);
      expect(key('c', { ctrl: true })).to.equal(false);
    });
  });

  describe('keys', () => {
    it('should page down a window less a row on space, f and PageDown, and back on b', () => {
      const { key, top } = laid();
      // six rows, less the status line, is a viewport of five and a page of four
      key('space');
      expect(top()).to.equal(4);
      key('f');
      expect(top()).to.equal(8);
      key('pagedown');
      expect(top()).to.equal(12);
      key('b');
      expect(top()).to.equal(8);
      key('pageup');
      expect(top()).to.equal(4);
    });

    it('should move half a window on d and u', () => {
      const { key, top } = laid();
      key('d');
      expect(top()).to.equal(2);
      key('d');
      expect(top()).to.equal(4);
      key('u');
      expect(top()).to.equal(2);
    });

    it('should move a row on j, k, Enter and the arrows', () => {
      const { key, top } = laid();
      key('j');
      key('down');
      key('enter');
      expect(top()).to.equal(3);
      key('k');
      key('up');
      expect(top()).to.equal(1);
    });

    it('should go to the end on G and back to the top on g', () => {
      const { draw, key, top } = laid();
      key('G');
      expect(top()).to.be.greaterThan(20);
      expect(strip(draw().at(-2) ?? '')).to.match(/^line 30/);
      key('g');
      expect(top()).to.equal(0);
      key('end');
      expect(top()).to.be.greaterThan(20);
      key('home');
      expect(top()).to.equal(0);
    });

    it('should claim a key at the end of the range, where the move is zero', () => {
      const { key } = laid();
      expect(key('g')).to.equal(true);
      expect(key('k')).to.equal(true);
    });

    it('should hand every scrolling key on when the document fits', () => {
      const { key } = laid({ content: 'short' });
      for (const name of ['space', 'b', 'd', 'u', 'g', 'G', 'j', 'k']) {
        expect(key(name), name).to.equal(false);
      }
    });

    it('should leave a key with Ctrl or Alt held alone', () => {
      const { key, top } = laid();
      expect(key('d', { ctrl: true })).to.equal(false);
      expect(key('b', { meta: true })).to.equal(false);
      expect(top()).to.equal(0);
    });

    it('should call onQuit on q, and leave q alone without one', () => {
      const onQuit = vi.fn();
      expect(laid({ onQuit }).key('q')).to.equal(true);
      expect(onQuit).toHaveBeenCalledTimes(1);
      expect(laid().key('q')).to.equal(false);
    });

    it('should leave n and N alone before anything was searched for', () => {
      const { key } = laid();
      expect(key('n')).to.equal(false);
      expect(key('N')).to.equal(false);
    });

    it('should shift sideways by half the window on Left and Right where wrap is off', () => {
      const long = `0123456789${'abcdefghij'.repeat(4)}`;
      const { draw, key } = laid({ content: long, wrap: false }, { width: 11 });
      expect(draw()[0]).to.equal('0123456789█');
      expect(key('right')).to.equal(true);
      expect(draw()[0]).to.equal('56789abcde█');
      key('left');
      key('left');
      expect(draw()[0]).to.equal('0123456789█');
    });

    it('should leave Left and Right alone where lines fold', () => {
      const { key } = laid();
      expect(key('right')).to.equal(false);
    });

    it('should forget the rows a page down scrolled out of the window', () => {
      const { key, pager } = laid();
      // every row built on the way down, with its `parent` getter shadowed so
      // that the pager's own reads of it are counted; the tree reads the private
      // field and is not affected
      const reads = new Map<Element, number>();
      const watch = (): void => {
        for (const row of pagerRows(pager.element)) {
          if (reads.has(row)) {
            continue;
          }
          reads.set(row, 0);
          Object.defineProperty(row, 'parent', {
            configurable: true,
            get(this: Element) {
              reads.set(this, (reads.get(this) ?? 0) + 1);
              return PARENT.call(this);
            },
          });
        }
      };
      watch();
      for (let i = 0; i < 6; i++) {
        key('space');
        watch();
      }

      // a row stays in its slot; it is the slot the scroll box takes out
      const gone = [...reads.keys()].filter((row) => !PARENT.call(PARENT.call(row)!));
      expect(gone.length).to.be.greaterThan(10);
      for (const row of reads.keys()) {
        reads.set(row, 0);
      }

      // a search redraws every row the pager still holds; one it let go of on
      // the scroll that took it out is never looked at again
      pager.search('line');
      expect(gone.filter((row) => reads.get(row)! > 0)).to.deep.equal([]);
    });
  });

  describe('a new width', () => {
    it('should fold again and keep the line the window started on', () => {
      const { draw, key } = laid({ lineNumbers: true });
      key('space');
      key('space');
      const before = strip(draw()[0] ?? '');
      const line = /^\s*(\d+)/.exec(before)?.[1];
      expect(line).to.be.a('string');
      // wider: nothing folds now, and the top line is the one it was
      const after = strip(draw(60)[0] ?? '');
      expect(after.trim().startsWith(`${line} `)).to.equal(true);
    });

    it('should re-window for the count a new fold came to, where the top row stayed', () => {
      // the order the pager owes the scroll box, which re-windowed for the old
      // count before telling it about the width: refold, then `resync()`. At the
      // top the re-anchor lands where the window already is and writes no
      // offset, so nothing else would make the window read the new count -- and
      // the spacer below went on measuring forty rows of a thirty-row document
      const { draw, top, viewport } = laid();
      // ten of the thirty lines fold at 23 columns, in a window of five rows
      expect(scrollRange(viewport).y).toBe(40 - 5);
      draw(60);
      expect(top()).toBe(0);
      expect(scrollRange(viewport).y).toBe(30 - 5);
    });

    it('should hear the scroll box re-window on a scroll, and say where it is', () => {
      // the status line is redrawn from `onScroll`, so a writer the pager does not
      // own -- here an app's own `scrollTo()` -- still moves the percentage
      const { draw, viewport } = laid();
      expect(draw().at(-1)).toMatch(/13%$/);
      viewport.scrollTo(0, 35);
      expect(draw().at(-1)).toMatch(/100%$/);
    });

    it('should keep a wide line inside the room it was given', () => {
      const { draw } = laid({ content: '日本語のテキスト'.repeat(4) }, { width: 9 });
      for (const line of draw().slice(0, -1)) {
        expect(stringWidth(strip(line))).toBeLessThanOrEqual(9);
      }
    });
  });

  describe('describe()', () => {
    it("should list the pager's keys while it holds the focus, and q only with onQuit", () => {
      const ui = createTestTerminal();
      const without = createPager({ content: DOC });
      const input = createInput({ root: without.element, terminal: ui.terminal });
      const off = without.describe(input);
      input.focus.focus(without.element);
      const keys = input.bindings().map((b) => b.keys);
      expect(keys).to.include.members(['space', 'b', 'd', 'u', 'g', 'G', '/', 'n', 'N']);
      expect(keys).not.to.include('q');
      off();
      expect(input.bindings()).to.deep.equal([]);

      const withQuit = createPager({ content: DOC, onQuit: () => {} });
      const second = createInput({ root: withQuit.element, terminal: ui.terminal });
      withQuit.describe(second);
      second.focus.focus(withQuit.element);
      expect(second.bindings().map((b) => b.keys)).to.include('q');
      input.stop();
      second.stop();
    });

    it('should list nothing while the focus is somewhere else', () => {
      const ui = createTestTerminal();
      const pager = createPager({ content: DOC });
      const input = createInput({ root: pager.element, terminal: ui.terminal });
      pager.describe(input);
      expect(input.bindings()).to.deep.equal([]);
      input.stop();
    });
  });
});

/** What a row says when it is drawn, less the scrollbar and trailing blanks. */
const drawn = (lines: string[]): string[] =>
  lines.slice(0, -1).map((line) => line.replace(/[│█]$/, '').trimEnd());

/** A pager over `count` numbered lines at a size, with a way to draw it and press keys. */
function growing(
  opts: Partial<PagerOptions> = {},
  count = 20,
  size: { height?: number; width?: number } = {}
): ReturnType<typeof laid> & { rows: () => string[] } {
  const content = Array.from({ length: count }, (_, i) => `line ${i + 1}`);
  const made = laid({ content, wrap: false, ...opts }, { height: 6, width: 30, ...size });
  return { ...made, rows: () => drawn(made.draw()) };
}

describe('a pager over a document that grows', () => {
  describe('append()', () => {
    it('should add lines at the end without moving the reader', () => {
      const { pager, rows, key } = growing();
      key('j');
      key('j');
      const before = rows();
      pager.append(['line 21', 'line 22']);
      expect(pager.lineCount).to.equal(22);
      expect(rows()).to.deep.equal(before);
      key('G');
      expect(rows().at(-1)).to.equal('line 22');
    });

    it('should take a string split on its newlines, and nothing for an empty one', () => {
      const { pager } = growing({}, 2);
      pager.append('c\nd\n');
      expect(pager.lineCount).to.equal(4);
      pager.append('');
      expect(pager.lineCount).to.equal(4);
      pager.append([]);
      expect(pager.lineCount).to.equal(4);
      pager.append('\n');
      expect(pager.lineCount).to.equal(5);
    });

    it('should strip what content strips from a line it is given', () => {
      const { pager, key, rows } = growing({}, 2);
      pager.append([`${ESC}[31mred${ESC}[0m`, 'a\tb']);
      key('G');
      expect(rows().slice(2, 4)).to.deep.equal(['red', `a${' '.repeat(7)}b`]);
    });

    it('should start from an empty document', () => {
      const pager = createPager({ content: [], props: { height: 4 } });
      expect(pager.lineCount).to.equal(0);
      pager.append(['one', 'two']);
      expect(pager.lineCount).to.equal(2);
    });

    it('should fold an appended line at the width the others were folded at', () => {
      const { pager, key, rows } = growing({ wrap: true }, 3, { width: 12, height: 4 });
      pager.append('abcdefghijklmnopqrstuvwxyz');
      key('G');
      expect(rows().slice(-3)).to.deep.equal(['abcdefghijk', 'lmnopqrstuv', 'wxyz']);
    });
  });

  describe('write()', () => {
    /** An empty pager at a size, the way a stream starts one. */
    const empty = (opts: Partial<PagerOptions> = {}, width = 30) =>
      growing({ content: [], ...opts }, 0, { width });

    it('should draw the part of a line that has arrived, and replace it as the rest does', () => {
      const { pager, rows } = empty();
      pager.write('2026 INF');
      expect(pager.lineCount).to.equal(1);
      expect(rows()[0]).to.equal('2026 INF');
      pager.write('O start');
      expect(pager.lineCount).to.equal(1);
      expect(rows()[0]).to.equal('2026 INFO start');
      pager.write('ed\n');
      expect(pager.lineCount).to.equal(1);
      expect(rows()[0]).to.equal('2026 INFO started');
      pager.write('next');
      expect(pager.lineCount).to.equal(2);
      expect(rows().slice(0, 2)).to.deep.equal(['2026 INFO started', 'next']);
    });

    it('should split a chunk into whole lines and an open one', () => {
      const { pager, rows } = empty();
      pager.write('a\nb\nc');
      expect(pager.lineCount).to.equal(3);
      pager.write('d\ne\n');
      expect(pager.lineCount).to.equal(4);
      expect(rows().slice(0, 4)).to.deep.equal(['a', 'b', 'cd', 'e']);
    });

    it('should change nothing for an empty chunk, or for a bare carriage return', () => {
      const { pager } = empty();
      pager.write('');
      pager.write('\r');
      expect(pager.lineCount).to.equal(0);
      pager.write('abc');
      pager.write('\r');
      expect(pager.lineCount).to.equal(1);
    });

    it('should read a break cut between \\r and \\n as one, with no blank line', () => {
      const { pager, rows } = empty();
      pager.write('one\r');
      expect(rows().slice(0, 2)).to.deep.equal(['one', '']);
      pager.write('\ntwo\r');
      pager.write('\n');
      expect(pager.lineCount).to.equal(2);
      expect(rows().slice(0, 2)).to.deep.equal(['one', 'two']);
    });

    it('should never draw the front half of an escape sequence that is cut between chunks', () => {
      const { pager, rows } = empty();
      pager.write(`red ${ESC}[3`);
      expect(rows()[0]).to.equal('red');
      pager.write(`1mgreen${ESC}`);
      expect(rows()[0]).to.equal('red green');
      pager.write(`[0m!\n`);
      expect(rows()[0]).to.equal('red green!');
      expect(pager.lineCount).to.equal(1);
    });

    it('should let append() close an open line, and then add to it', () => {
      const { pager, rows } = empty();
      pager.write('half');
      pager.append(['whole']);
      expect(pager.lineCount).to.equal(2);
      pager.write(' and more');
      expect(rows().slice(0, 3)).to.deep.equal(['half', 'whole', ' and more']);
      pager.append('');
      pager.write('!');
      expect(rows().slice(2, 3)).to.deep.equal([' and more!']);
    });

    it('should ask lineClass again for the open line, with the same index, and recolour the row', () => {
      const asked: Array<[string, number]> = [];
      const { pager, draw } = empty({
        lineClass: (line, index) => {
          asked.push([line, index]);
          return line.startsWith('ERROR') ? 'sigil-error' : undefined;
        },
      });
      pager.write('one\nER');
      draw();
      expect(pagerRows(pager.element)[1]?.classes).not.to.include('sigil-error');
      pager.write('ROR bad');
      draw();
      expect(pagerRows(pager.element)[1]?.classes).to.include('sigil-error');
      expect(asked).to.deep.equal([
        ['one', 0],
        ['ER', 1],
        ['ERROR bad', 1],
      ]);
      pager.write('x\n');
      pager.write('next');
      expect(asked.at(-1)).to.deep.equal(['next', 2]);
    });

    it('should read only the open line again, never the lines already held', () => {
      const accepted: string[] = [];
      const { pager } = empty({
        accept: (line) => {
          accepted.push(line);
          return true;
        },
      });
      pager.write('a\nb\nc\nd');
      accepted.length = 0;
      pager.write('e');
      pager.write('f');
      expect(accepted).to.deep.equal(['de', 'def']);
      // a carriage return that may be half of a break is not a change to the line
      pager.write('\r');
      expect(accepted).to.deep.equal(['de', 'def']);
    });

    it('should show the open line only while the filter lets it through', () => {
      const { pager, rows } = empty();
      pager.write('INFO a\n');
      pager.filter('ERROR');
      pager.write('ERR');
      expect(pager.shownCount).to.equal(0);
      expect(pager.lineCount).to.equal(2);
      pager.write('OR b');
      expect(pager.shownCount).to.equal(1);
      expect(rows()[0]).to.equal('ERROR b');
      pager.filter('');
      pager.filter('!ERROR');
      expect(pager.shownCount).to.equal(1);
      pager.write('\n');
      pager.write('INFO');
      expect(pager.shownCount).to.equal(2);
      pager.write(' ERROR');
      expect(pager.shownCount).to.equal(1);
    });

    it('should hold the app’s own accept to the line as it is now', () => {
      const { pager } = empty({ accept: (line) => !line.includes('debug') });
      pager.write('de');
      expect(pager.shownCount).to.equal(1);
      pager.write('bug x');
      expect(pager.shownCount).to.equal(0);
      pager.write('\nnext');
      expect(pager.shownCount).to.equal(1);
    });

    it('should search the open line as it changes, without counting it twice', () => {
      const { pager, draw } = empty();
      pager.write('one\nfoo');
      expect(pager.search('foo')).to.equal(1);
      pager.write(' foo');
      expect(pager.matchCount).to.equal(2);
      pager.write(' bar');
      expect(pager.matchCount).to.equal(2);
      pager.write('\nfoo\n');
      expect(pager.matchCount).to.equal(3);
      expect(status(draw())).to.match(/match 1 of 3/);
    });

    it('should drop matches the open line no longer has, and keep the current one where it is', () => {
      const { pager } = empty({}, 40);
      pager.write('xx\nab');
      pager.search('ab');
      expect(pager.matchCount).to.equal(1);
      expect(pager.current).to.equal(0);
      pager.write('ab');
      expect(pager.matchCount).to.equal(2);
      expect(pager.current).to.equal(0);
      pager.search('abab');
      expect(pager.matchCount).to.equal(1);
      pager.write('\nabab');
      expect(pager.matchCount).to.equal(2);
    });

    it('should carry on a search that stopped at the cap, over a line that held some of it', () => {
      const { pager } = empty({}, 40);
      pager.search('a');
      pager.append(Array.from({ length: MAX_MATCHES - 2 }, () => 'a'));
      pager.write('a');
      expect(pager.matchCount).to.equal(MAX_MATCHES - 1);
      pager.write('a');
      expect(pager.matchCount).to.equal(MAX_MATCHES);
      pager.write('a');
      expect(pager.matchCount).to.equal(MAX_MATCHES);
      pager.write('\nb');
      expect(pager.matchCount).to.equal(MAX_MATCHES);
    });

    it('should number the open line as the one line it is, through maxLines', () => {
      const asked: number[] = [];
      const { pager, key, rows } = empty({
        lineClass: (_line, index) => {
          asked.push(index);
          return undefined;
        },
        lineNumbers: true,
        maxLines: 3,
      });
      pager.append(['a', 'b', 'c']);
      pager.write('d');
      pager.write('e');
      expect(pager.lineCount).to.equal(3);
      key('G');
      expect(rows().slice(0, 3)).to.deep.equal(['2 b', '3 c', '4 de']);
      expect(asked).to.deep.equal([0, 1, 2, 3, 3]);
    });

    it('should stay on the end while following, as the open line folds onto more rows', () => {
      const { pager, rows } = growing({ tail: true, wrap: true }, 3, { height: 4, width: 12 });
      pager.write('abcdefghij');
      expect(rows().at(-1)).to.equal('abcdefghij');
      pager.write('klmnopqrstuvwxyz0123456789');
      expect(pager.following).to.equal(true);
      expect(rows().slice(-3)).to.deep.equal(['lmnopqrstuv', 'wxyz0123456', '789']);
      pager.write('01');
      expect(rows().at(-1)).to.equal('78901');
      expect(pager.following).to.equal(true);
    });

    it('should not move a reader who has scrolled away, whichever way the open line goes', () => {
      const { pager, rows, key } = growing({ tail: true }, 20);
      key('g');
      const before = rows();
      pager.write('partial');
      pager.write(' line');
      pager.write('\nanother');
      expect(rows()).to.deep.equal(before);
      expect(pager.following).to.equal(false);
    });

    it('should leave a paused reader paused when the open line they were on the end of is hidden', () => {
      const { pager, key, draw } = growing(
        { accept: (line) => !line.includes('x'), tail: true },
        20
      );
      pager.write('ab');
      draw();
      key('G');
      key('F');
      expect(pager.following).to.equal(false);
      pager.write('x');
      expect(pager.shownCount).to.equal(20);
      draw();
      expect(pager.following).to.equal(false);
    });

    it('should not highlight a stale match when the open line has fewer matches as it grows', () => {
      const { pager, draw } = empty({ search: 'regex' }, 40);
      pager.search('a(?!b)');
      pager.write('a\nxa a');
      expect(pager.matchCount).to.equal(3);
      pager.write('b');
      expect(pager.matchCount).to.equal(2);
      pager.write('\nxxxa');
      expect(pager.matchCount).to.equal(3);
      // the second line holds one match, at column one, and the third one at column three:
      // the second must not be drawn with the third's
      const second = draw(40, 1)[1] as string;
      expect(second.split(`${ESC}[27m`).length - 1).to.equal(1);
    });

    it('should refuse what is not a string', () => {
      const { pager } = empty();
      expect(() => pager.write(5 as unknown as string)).to.throw(TypeError);
    });
  });

  describe('tail', () => {
    it('should keep the newest line in view while it is following', () => {
      const { pager, rows } = growing({ tail: true });
      expect(rows().at(-1)).to.equal('line 20');
      pager.append(['line 21', 'line 22', 'line 23']);
      expect(rows().at(-1)).to.equal('line 23');
      expect(pager.following).to.equal(true);
    });

    it('should stop following when the reader scrolls up, and leave them where they are', () => {
      const { pager, rows, key, draw } = growing({ tail: true });
      key('k');
      expect(pager.following).to.equal(false);
      expect(status(draw())).to.match(/paused/);
      const before = rows();
      pager.append(['line 21', 'line 22']);
      expect(rows()).to.deep.equal(before);
      expect(pager.following).to.equal(false);
    });

    it('should follow again when the reader reaches the end', () => {
      const { pager, rows, key, draw } = growing({ tail: true });
      key('k');
      pager.append(['line 21']);
      key('G');
      expect(pager.following).to.equal(true);
      expect(status(draw())).to.match(/following/);
      pager.append(['line 22']);
      expect(rows().at(-1)).to.equal('line 22');
    });

    it('should toggle on F, and claim it only where there is a tail to follow', () => {
      const { pager, key, draw, rows } = growing({ tail: true });
      expect(key('F')).to.equal(true);
      expect(pager.following).to.equal(false);
      expect(status(draw())).to.match(/paused/);
      pager.append(['line 21']);
      expect(rows().at(-1)).to.equal('line 20');
      expect(key('F')).to.equal(true);
      expect(pager.following).to.equal(true);
      expect(rows().at(-1)).to.equal('line 21');
      expect(growing().key('F')).to.equal(false);
    });

    it('should resume following on G, End and > at the end of a paused pager', () => {
      for (const jump of ['G', 'end', '>']) {
        const { pager, key, rows } = growing({ tail: true });
        // paused with the reader already on the last line, so a move to the end is a move of nothing
        key('F');
        expect(pager.following).to.equal(false);
        key(jump);
        expect(pager.following).to.equal(true);
        pager.append(['line 21']);
        expect(rows().at(-1)).to.equal('line 21');
      }
    });

    it('should take a pager that is not at the end there, and following again', () => {
      const { pager, key, rows } = growing({ tail: true });
      key('k');
      key('k');
      expect(pager.following).to.equal(false);
      key('G');
      expect(pager.following).to.equal(true);
      expect(rows().at(-1)).to.equal('line 20');
    });

    it('should be the app’s State when it hands one over, written as the reader scrolls', () => {
      const following = new State(true);
      const { pager, key, rows } = growing({ tail: following });
      key('k');
      expect(following.get()).to.equal(false);
      following.set(true);
      pager.append(['line 21']);
      expect(rows().at(-1)).to.equal('line 21');
    });

    it('should say nothing about following where there is no tail', () => {
      const { draw, pager } = growing();
      expect(status(draw())).not.to.match(/following|paused/);
      expect(pager.following).to.equal(false);
    });

    it('should stay on the end through a resize, rather than pausing to keep its place', () => {
      const { pager, draw, rows } = growing({ tail: true, wrap: true }, 20, { width: 30 });
      pager.append('x'.repeat(100));
      expect(pager.following).to.equal(true);
      draw(14);
      expect(pager.following).to.equal(true);
      expect(rows().at(-1)).to.match(/^x+$/);
    });
  });

  describe('&', () => {
    it('should show only the lines that match, and number them as the document does', () => {
      const { pager, key, rows, draw } = growing({ lineNumbers: true }, 30, { width: 40 });
      expect(pager.filter('line 1')).to.equal(11);
      expect(pager.shownCount).to.equal(11);
      expect(pager.lineCount).to.equal(30);
      expect(rows().slice(0, 3)).to.deep.equal([' 1 line 1', '10 line 10', '11 line 11']);
      expect(status(draw())).to.match(/^&line 1 {2}showing 11 of 30/);
      key('G');
      expect(rows().at(-1)).to.equal('19 line 19');
    });

    it('should be typed on the status line, and an empty Enter clears it', () => {
      const { pager, key, draw } = growing({}, 30, { width: 40 });
      key('&');
      expect(status(draw())).to.equal('&');
      for (const char of 'line 2') {
        key(char === ' ' ? 'space' : char);
      }
      expect(status(draw())).to.match(/^&line 2/);
      key('enter');
      expect(pager.filterQuery).to.equal('line 2');
      expect(pager.shownCount).to.equal(11);
      key('&');
      key('enter');
      expect(pager.filterQuery).to.equal(undefined);
      expect(pager.shownCount).to.equal(30);
    });

    it('should read a query as search does: literal, and smart case', () => {
      const { pager } = growing({ content: ['a.c', 'abc', 'A.C'] });
      expect(pager.filter('a.c')).to.equal(2);
      expect(pager.filter('A.C')).to.equal(1);
    });

    it('should search only the lines that are shown, and say where the matches are', () => {
      const { pager, key, draw } = growing({}, 30, { width: 60 });
      pager.filter('line 2');
      expect(pager.search('9')).to.equal(1);
      expect(status(draw())).to.match(/^&line 2 {2}showing 11 of 30 {2}\/9 {2}match 1 of 1/);
      expect(key('escape')).to.equal(true);
      expect(pager.query).to.equal(undefined);
      expect(pager.filterQuery).to.equal('line 2');
      expect(key('escape')).to.equal(true);
      expect(pager.filterQuery).to.equal(undefined);
      expect(key('escape')).to.equal(false);
    });

    it('should say so when no line matches, and keep the document', () => {
      const { pager, draw, rows } = growing({}, 5, { width: 40 });
      expect(pager.filter('zebra')).to.equal(0);
      expect(status(draw())).to.match(/^&zebra {2}No matches for zebra/);
      expect(rows().every((line) => line === '')).to.equal(true);
      pager.filter('');
      expect(rows()[0]).to.equal('line 1');
    });

    it('should report a pattern that does not compile and leave the filter in force', () => {
      const { pager, draw } = growing({ search: 'regex' }, 30, { width: 60 });
      pager.filter('line 2');
      expect(() => pager.filter('a(')).not.to.throw();
      expect(pager.filterError).to.be.a('string');
      expect(pager.filterQuery).to.equal('line 2');
      expect(pager.shownCount).to.equal(11);
      expect(status(draw())).to.match(/^&line 2 {2}showing 11 of 30 {2}Invalid pattern: a\(/);
      pager.filter('line 3');
      expect(pager.filterError).to.equal(undefined);
    });

    it('should test lines as they arrive, and add only the ones that pass', () => {
      const { pager, rows, key } = growing({}, 3);
      pager.filter('keep');
      expect(pager.shownCount).to.equal(0);
      pager.append(['drop 1', 'keep 1', 'drop 2', 'keep 2']);
      expect(pager.shownCount).to.equal(2);
      expect(pager.lineCount).to.equal(7);
      key('g');
      expect(rows().slice(0, 2)).to.deep.equal(['keep 1', 'keep 2']);
    });

    it('should keep the reader on their line when the filter changes, or the next one shown', () => {
      const { pager, key, rows } = growing({}, 30, { width: 40, height: 4 });
      for (let i = 0; i < 5; i++) {
        key('j');
      }
      expect(rows()[0]).to.equal('line 6');
      // the line the reader is on is hidden: they land on the next one shown
      pager.accept((line) => line !== 'line 6');
      expect(rows()[0]).to.equal('line 7');
      pager.filter('line 1');
      expect(rows()[0]).to.equal('line 10');
      // and with nothing at or after it left, at the end
      pager.filter('line 2');
      pager.accept(undefined);
      key('G');
      pager.filter('line 1');
      expect(rows().at(-1)).to.equal('line 19');
    });

    it('should not show a line that arrives once a bad pattern has been tried', () => {
      const { pager } = growing({ search: 'regex' }, 3);
      pager.filter('line 1');
      pager.filter('a(');
      pager.append(['other']);
      expect(pager.shownCount).to.equal(1);
    });

    it('should keep the line a search is on when the lines shown change under it', () => {
      const { pager, key } = growing({}, 20, { width: 40 });
      pager.search('line');
      key('n');
      key('n');
      expect(pager.current).to.equal(2);
      pager.accept((line) => line !== 'line 1');
      expect(pager.matchCount).to.equal(19);
      expect(pager.current).to.equal(1);
    });

    it('should draw every line again when a filter that hid most of them is cleared', () => {
      const { pager, rows } = growing({}, 5, { height: 8, width: 40 });
      pager.filter('line 1');
      expect(rows().filter(Boolean)).to.deep.equal(['line 1']);
      pager.filter('');
      expect(rows().filter(Boolean)).to.have.length(5);
    });

    it('should leave a paused reader paused, and on their line, when a filter is cleared', () => {
      const { pager, rows, key } = growing({ tail: true }, 100, { width: 40 });
      for (let i = 0; i < 90; i++) {
        key('k');
      }
      expect(pager.following).to.equal(false);
      // line 6 is hidden by the filter, so they are moved to the next one shown
      pager.filter('line 3');
      expect(rows()[0]).to.equal('line 30');
      pager.filter('');
      expect(pager.following).to.equal(false);
      expect(rows()[0]).to.equal('line 30');
    });

    it('should leave a paused reader paused through a resize that folds more rows', () => {
      const lines = Array.from({ length: 60 }, (_, i) => `line ${i + 1} alpha beta gamma delta`);
      const { pager, rows, key, draw } = growing({ content: lines, tail: true, wrap: true }, 0, {
        width: 60,
      });
      key('k');
      key('k');
      key('k');
      expect(pager.following).to.equal(false);
      draw(20);
      expect(pager.following).to.equal(false);
      // and not carried to the last line, which is where following would have gone
      expect(rows().join('\n')).not.to.contain('line 60');
    });

    it('should leave a paused reader paused when a search lands before lines that just arrived', () => {
      const { pager, key } = growing({ tail: true }, 100, { width: 40 });
      key('k');
      key('k');
      key('k');
      pager.append(['needle here', ...Array.from({ length: 49 }, (_, i) => `more ${i}`)]);
      pager.search('needle');
      expect(pager.following).to.equal(false);
    });

    it('should leave a paused reader paused when what is accepted widens', () => {
      const { pager, rows, key } = growing(
        { accept: (line) => line.endsWith('0'), tail: true },
        200,
        {
          width: 40,
        }
      );
      // one row up from the end, which is where the old range calls the end once
      // the widened view has more rows than it measured
      key('k');
      expect(pager.following).to.equal(false);
      const before = rows()[0];
      pager.accept(undefined);
      expect(pager.following).to.equal(false);
      expect(rows()[0]).to.equal(before);
    });

    it('should extend a search over a filtered line that arrives', () => {
      const { pager } = growing({}, 3);
      pager.filter('x');
      pager.append(['x one', 'y one', 'x two']);
      expect(pager.search('one')).to.equal(1);
      pager.append(['x one more', 'y one more']);
      expect(pager.matchCount).to.equal(2);
    });
  });

  describe('&!', () => {
    it('should hide the lines that match, and number the rest as the document does', () => {
      const { pager, rows, draw } = growing({ lineNumbers: true }, 30, { width: 40 });
      expect(pager.filter('!line 1')).to.equal(19);
      expect(pager.shownCount).to.equal(19);
      expect(pager.filterQuery).to.equal('!line 1');
      expect(rows().slice(0, 3)).to.deep.equal([' 2 line 2', ' 3 line 3', ' 4 line 4']);
      expect(status(draw())).to.match(/^&!line 1 {2}showing 19 of 30/);
    });

    it('should be typed on the status line like any filter', () => {
      const { pager, key } = growing({}, 30, { width: 40 });
      key('&');
      for (const char of '!line 2') {
        key(char === ' ' ? 'space' : char);
      }
      key('enter');
      expect(pager.shownCount).to.equal(19);
    });

    it('should test lines as they arrive, hiding the ones that match', () => {
      const { pager, key, rows } = growing({}, 3);
      pager.filter('!health');
      pager.append(['health ok', 'real 1', 'health ok', 'real 2']);
      expect(pager.shownCount).to.equal(5);
      key('G');
      expect(rows().slice(-2)).to.deep.equal(['real 1', 'real 2']);
    });

    it('should take a leading backslash as a literal !', () => {
      const { pager } = growing({ content: ['a!b', 'ab', '!c'] });
      expect(pager.filter('\\!c')).to.equal(1);
      expect(pager.filterQuery).to.equal('\\!c');
      expect(pager.filter('!c')).to.equal(2);
    });

    it('should clear on a ! with nothing after it, rather than hide every line', () => {
      const { pager } = growing({}, 5);
      pager.filter('line 1');
      expect(pager.filter('!')).to.equal(5);
      expect(pager.filterQuery).to.equal(undefined);
    });

    it('should leave the filter in force, and its sense, where the pattern does not compile', () => {
      const { pager } = growing({ search: 'regex' }, 30, { width: 60 });
      pager.filter('!line 2');
      pager.filter('!a(');
      expect(pager.filterError).to.be.a('string');
      expect(pager.filterQuery).to.equal('!line 2');
      expect(pager.shownCount).to.equal(19);
      pager.append(['line 2x', 'other']);
      expect(pager.shownCount).to.equal(20);
      // and a bad pattern does not turn a filter that shows into one that hides, or back
      pager.filter('line 2');
      pager.filter('!a(');
      expect(pager.filterQuery).to.equal('line 2');
      expect(pager.shownCount).to.equal(12);
      pager.filter('!line 2');
      pager.filter('a(');
      expect(pager.filterQuery).to.equal('!line 2');
      expect(pager.shownCount).to.equal(20);
    });

    it('should switch between hiding and showing, and clear', () => {
      const { pager, key } = growing({}, 30, { width: 40 });
      pager.filter('line 1');
      expect(pager.shownCount).to.equal(11);
      pager.filter('!line 1');
      expect(pager.shownCount).to.equal(19);
      pager.filter('line 1');
      expect(pager.shownCount).to.equal(11);
      pager.filter('!line 1');
      expect(key('escape')).to.equal(true);
      expect(pager.shownCount).to.equal(30);
    });

    it('should search only the lines that are left, and say so when none are', () => {
      const { pager, draw, rows } = growing({}, 5, { width: 60 });
      pager.filter('!line 1');
      expect(pager.search('line')).to.equal(4);
      expect(pager.filter('!line')).to.equal(0);
      expect(status(draw())).to.match(/^&!line {2}Nothing left after !line/);
      expect(rows().every((line) => line === '')).to.equal(true);
    });
  });

  describe('marks', () => {
    it('should return to the line m was pressed on, after the reader has gone elsewhere', () => {
      const { pager, key, rows } = growing({}, 30, { height: 4 });
      for (let i = 0; i < 5; i++) {
        key('j');
      }
      expect(key('m')).to.equal(true);
      expect(key('a')).to.equal(true);
      key('G');
      expect(rows()[0]).to.equal('line 28');
      expect(key("'")).to.equal(true);
      expect(key('a')).to.equal(true);
      expect(rows()[0]).to.equal('line 6');
      expect(pager.following).to.equal(false);
    });

    it('should keep a letter apart from another, and say a letter that was never set', () => {
      const { key, rows, draw } = growing({}, 30, { height: 4 });
      key('j');
      key('m');
      key('a');
      key('G');
      key('m');
      key('b');
      key('g');
      key("'");
      key('b');
      expect(rows()[0]).to.equal('line 28');
      key("'");
      key('a');
      expect(rows()[0]).to.equal('line 2');
      key("'");
      key('c');
      expect(rows()[0]).to.equal('line 2');
      expect(status(draw())).to.equal('Mark c is not set');
    });

    it('should tell capitals from lower case, as less does', () => {
      const { key, rows } = growing({}, 30, { height: 4 });
      key('j');
      key('m');
      key('A');
      key('G');
      key('m');
      key('a');
      key('g');
      key("'");
      key('A');
      expect(rows()[0]).to.equal('line 2');
    });

    it('should name a line and not a screen position, so an append and a refold leave it', () => {
      const { pager, key, rows, draw } = growing({ wrap: true }, 30, { height: 4, width: 12 });
      pager.append('abcdefghijklmnopqrstuvwxyz');
      key('G');
      key('k');
      key('k');
      key('m');
      key('x');
      const was = rows()[0];
      key('g');
      pager.append(['line 32']);
      draw(30);
      key("'");
      key('x');
      expect(rows()[0]).not.to.equal('line 1');
      draw(12);
      key('g');
      key("'");
      key('x');
      expect(rows()[0]).to.equal(was);
    });

    it('should survive a filter that leaves the line, and say when one hides it', () => {
      const { pager, key, rows, draw } = growing({}, 30, { height: 4, width: 40 });
      for (let i = 0; i < 9; i++) {
        key('j');
      }
      key('m');
      key('a');
      expect(rows()[0]).to.equal('line 10');
      pager.filter('line');
      key('g');
      key("'");
      key('a');
      expect(rows()[0]).to.equal('line 10');
      pager.filter('line 2');
      expect(rows()[0]).to.equal('line 20');
      key("'");
      key('a');
      expect(rows()[0]).to.equal('line 20');
      expect(status(draw())).to.match(/Mark a is on a line the filter hides/);
      pager.filter('');
      key("'");
      key('a');
      expect(rows()[0]).to.equal('line 10');
    });

    it('should say a mark is gone where maxLines dropped its line, and leave the view alone', () => {
      const { pager, key, rows, draw } = growing({ maxLines: 20 }, 20, { height: 4 });
      key('j');
      key('m');
      key('a');
      pager.append(['line 21', 'line 22']);
      key('G');
      const before = rows();
      key("'");
      key('a');
      expect(rows()).to.deep.equal(before);
      expect(status(draw())).to.match(/Mark a is gone/);
      // and a mark on a line that is still held counts from the first line ever added
      key('m');
      key('b');
      pager.append(['line 23']);
      key('g');
      key("'");
      key('b');
      expect(rows()[0]).to.equal('line 20');
    });

    it('should pause a reader who is following, which is leaving the end on purpose', () => {
      const { pager, key, rows } = growing({ tail: true }, 30, { height: 4 });
      key('g');
      key('m');
      key('a');
      key('G');
      expect(pager.following).to.equal(true);
      key("'");
      key('a');
      expect(rows()[0]).to.equal('line 1');
      expect(pager.following).to.equal(false);
      pager.append(['line 31']);
      expect(rows()[0]).to.equal('line 1');
    });

    it('should keep a paused reader paused through a mark the old range calls the end', () => {
      const { pager, key, rows } = growing({ tail: true }, 100, { width: 40 });
      key('m');
      key('a');
      const mark = rows()[0];
      key('k');
      key('k');
      key('k');
      // lines the last layout has not met, so the mark is the end of a range that is gone;
      // and no frame between the two keys, which `key()` would draw
      pager.append(Array.from({ length: 50 }, (_, i) => `more ${i}`));
      pager.element.onKey?.(keyEvent("'"));
      pager.element.onKey?.(keyEvent('a'));
      expect(pager.following).to.equal(false);
      expect(rows()[0]).to.equal(mark);
      expect(pager.following).to.equal(false);
      pager.append(['one more']);
      expect(rows()[0]).to.equal(mark);
    });

    it('should return to the row of a folded line the reader was on, at any width', () => {
      const long = 'abcdefghijklmnopqrstuvwxyz';
      const { key, rows, draw } = growing(
        { content: [long, ...Array.from({ length: 30 }, (_, i) => `line ${i + 2}`)], wrap: true },
        0,
        { height: 4, width: 12 }
      );
      key('j');
      expect(rows()[0]).to.equal('lmnopqrstuv');
      key('m');
      key('a');
      key('G');
      key("'");
      key('a');
      expect(rows()[0]).to.equal('lmnopqrstuv');
      key('G');
      draw(40);
      key("'");
      key('a');
      expect(rows()[0]).to.equal(long);
    });

    it('should clear what it said at the next key, and at a search', () => {
      const { pager, key, draw } = growing({}, 30, { height: 4, width: 40 });
      key("'");
      key('z');
      expect(status(draw())).to.equal('Mark z is not set');
      key('j');
      expect(status(draw())).to.equal('');
      key("'");
      key('z');
      pager.search('line 2');
      expect(status(draw())).to.match(/match 1 of/);
      key("'");
      key('z');
      pager.filter('line');
      expect(status(draw())).to.match(/^&line/);
    });

    it('should take only ASCII letters as names for marks', () => {
      const { key } = growing({}, 30, { height: 4 });
      key('m');
      expect(key('1')).to.equal(false);
      key('m');
      expect(key('\u212a')).to.equal(false);
      key('m');
      expect(key('k')).to.equal(true);
    });

    it('should give a mark up on Escape, and let a key that names none go on', () => {
      const { key, rows, draw } = growing({}, 30, { height: 4 });
      key('m');
      expect(status(draw())).to.equal('mark:');
      expect(key('escape')).to.equal(true);
      expect(status(draw())).not.to.match(/mark:/);
      key('m');
      // Enter names no mark: the prompt is dropped, and the key is not the prompt's to claim
      expect(key('enter')).to.equal(false);
      expect(rows()[0]).to.equal('line 1');
      expect(status(draw())).not.to.match(/mark:/);
      key('m');
      expect(key('tab')).to.equal(false);
      expect(status(draw())).not.to.match(/mark:/);
    });

    it('should show what it is waiting for, and list its keys', () => {
      const ui = createTestTerminal();
      const { key, draw, pager } = growing({}, 30, { height: 4 });
      key("'");
      expect(status(draw())).to.equal('go to mark:');
      key('escape');
      const input = createInput({ root: pager.element, terminal: ui.terminal });
      pager.describe(input);
      input.focus.focus(pager.element);
      expect(input.bindings().map((b) => b.keys)).to.include.members(['m', "'"]);
      input.stop();
    });
  });

  describe('accept', () => {
    it('should hide the lines the test refuses, together with the & filter', () => {
      const { pager } = growing({ accept: (line) => !line.endsWith('3') }, 30);
      expect(pager.shownCount).to.equal(27);
      expect(pager.filter('line 1')).to.equal(10);
      expect(pager.accept(undefined)).to.equal(11);
    });

    it('should be given the line and its number in the document', () => {
      const seen: Array<[string, number]> = [];
      const { pager } = growing(
        {
          accept: (line, index) => {
            seen.push([line, index]);
            return true;
          },
        },
        2
      );
      pager.append(['c']);
      expect(seen).to.deep.equal([
        ['line 1', 0],
        ['line 2', 1],
        ['c', 2],
      ]);
    });

    it('should refuse what is not a function, as an option and as a method', () => {
      expect(() => createPager({ accept: 'x' as never, content: [] })).to.throw(TypeError);
      expect(() => growing().pager.accept('x' as never)).to.throw(TypeError);
    });
  });

  describe('lineClass', () => {
    it('should put the line’s class on its row, and not on its neighbours', () => {
      const { pager, draw } = growing({
        lineClass: (line) => (line.endsWith('2') ? 'sigil-error' : undefined),
      });
      draw();
      const rows = pagerRows(pager.element);
      expect(rows[1]?.classes).to.include('sigil-error');
      expect(rows[0]?.classes).not.to.include('sigil-error');
      expect(rows[2]?.classes).not.to.include('sigil-error');
    });

    it('should be asked once per line, with the line as drawn and its number in the document', () => {
      const asked: Array<[string, number]> = [];
      const { pager, draw, key } = growing(
        {
          lineClass: (line, index) => {
            asked.push([line, index]);
            return undefined;
          },
        },
        2
      );
      pager.append([`${ESC}[1mbold${ESC}[0m`]);
      key('G');
      draw();
      pager.search('o');
      draw();
      expect(asked).to.deep.equal([
        ['line 1', 0],
        ['line 2', 1],
        ['bold', 2],
      ]);
    });

    it('should carry a class on every row of a folded line', () => {
      const { pager, draw } = growing(
        { content: ['x'.repeat(40)], lineClass: () => 'sigil-warn', wrap: true },
        1,
        { width: 12 }
      );
      draw();
      const rows = pagerRows(pager.element);
      expect(rows.length).to.be.greaterThan(1);
      for (const row of rows) {
        expect(row.classes).to.include('sigil-warn');
      }
    });

    it('should draw the line in the role’s colour, text and match alike', () => {
      const { pager, draw } = growing({
        content: ['calm', 'broken'],
        lineClass: (line) => (line === 'broken' ? 'sigil-error' : undefined),
      });
      pager.search('o');
      const lines = draw(30, 1);
      expect(lines[1]).to.contain(`${ESC}[31m`);
      expect(lines[0]).not.to.contain(`${ESC}[31m`);
    });

    it('should leave a row with its own line’s class once the oldest lines have gone', () => {
      const { pager, draw } = growing(
        { lineClass: (line) => (line === 'line 10' ? 'sigil-error' : undefined), maxLines: 12 },
        12,
        { height: 20 }
      );
      const flagged = (): string[] => {
        draw();
        return pagerRows(pager.element)
          .filter((row) => row.classes.includes('sigil-error'))
          .map((row) => row.children.map((c) => c.text).join(''));
      };
      expect(flagged()).to.deep.equal(['line 10']);
      // three go from the front, so the row that showed line 10 now shows line 13
      pager.append(['line 13', 'line 14', 'line 15']);
      expect(flagged()).to.deep.equal(['line 10']);
    });

    it('should count lines from the first ever added, though the oldest have gone', () => {
      const asked: number[] = [];
      const { pager } = growing(
        {
          lineClass: (_, index) => {
            asked.push(index);
            return undefined;
          },
          maxLines: 2,
        },
        2
      );
      pager.append(['c']);
      pager.append(['d']);
      expect(asked).to.deep.equal([0, 1, 2, 3]);
    });

    it('should refuse what is not a function', () => {
      expect(() => createPager({ content: [], lineClass: 'x' as never })).to.throw(TypeError);
    });
  });

  describe('maxLines', () => {
    it('should drop the oldest lines past it, and keep counting from the first', () => {
      const { pager, rows, key } = growing({ lineNumbers: true, maxLines: 10 }, 10, {
        width: 30,
      });
      pager.append(['line 11', 'line 12', 'line 13']);
      expect(pager.lineCount).to.equal(10);
      key('g');
      expect(rows()[0]).to.equal(' 4 line 4');
      key('G');
      expect(rows().at(-1)).to.equal('13 line 13');
    });

    it('should open held to it when the content is longer', () => {
      const { pager, rows } = growing({ lineNumbers: true, maxLines: 5 }, 8);
      expect(pager.lineCount).to.equal(5);
      expect(rows()[0]).to.equal('4 line 4');
    });

    it('should keep a reader who is not following on the text they were reading', () => {
      const { pager, rows, key } = growing({ maxLines: 20 }, 20, { height: 4 });
      key('G');
      key('k');
      key('k');
      expect(rows()[0]).to.equal('line 16');
      pager.append(['line 21', 'line 22', 'line 23']);
      expect(rows()[0]).to.equal('line 16');
    });

    it('should carry a reader who is following to the new end', () => {
      const { pager, rows } = growing({ maxLines: 20, tail: true }, 20, { height: 4 });
      pager.append(['line 21', 'line 22', 'line 23']);
      expect(rows().at(-1)).to.equal('line 23');
      expect(pager.following).to.equal(true);
    });

    it('should shift a search’s matches, and drop the ones that went', () => {
      const { pager, key, draw } = growing({ maxLines: 10 }, 10, { width: 40 });
      pager.search('line');
      expect(pager.matchCount).to.equal(10);
      key('N');
      expect(pager.current).to.equal(9);
      pager.append(['line 11', 'line 12']);
      expect(pager.matchCount).to.equal(10);
      // the current match was the last line, which is now two from the end
      expect(pager.current).to.equal(7);
      expect(status(draw())).to.match(/match 8 of 10/);
      pager.append(['other']);
      expect(pager.matchCount).to.equal(9);
    });

    it('should drop the oldest lines from a filtered view too, keeping the ones that match', () => {
      const { pager, rows, key } = growing({ lineNumbers: true, maxLines: 10 }, 10, {
        height: 12,
        width: 30,
      });
      pager.filter('line 1');
      expect(pager.shownCount).to.equal(2);
      // lines 3 to 12 are held, and `line 1`, `line 10`, `line 11` and `line 12` match
      pager.append(['line 11', 'other', 'line 12']);
      expect(pager.lineCount).to.equal(10);
      expect(pager.shownCount).to.equal(3);
      key('g');
      expect(rows().slice(0, 3)).to.deep.equal(['10 line 10', '11 line 11', '13 line 12']);
      // a shown line can be the one that goes, and one that matches arriving later
      // is folded after the ones that stay
      pager.append(['line 14', 'a', 'b', 'c', 'd', 'e', 'f']);
      expect(pager.shownCount).to.equal(3);
      expect(rows().slice(0, 4)).to.deep.equal(['11 line 11', '13 line 12', '14 line 14', '']);
    });

    it('should widen the gutter when the numbers outgrow it, and refold for the room it took', () => {
      const { pager, rows, key } = growing({ lineNumbers: true, wrap: true }, 98, {
        width: 12,
        height: 5,
      });
      pager.append(['aaaaaaaaaaaaaaaa']);
      key('G');
      // two digits and a space, then the scrollbar: eight columns of text
      expect(rows().slice(-2)).to.deep.equal(['99 aaaaaaaa', '   aaaaaaaa']);
      pager.append(['b']);
      key('G');
      // three digits now, so seven columns, and the long line is three rows
      expect(rows().slice(-4)).to.deep.equal([' 99 aaaaaaa', '    aaaaaaa', '    aa', '100 b']);
    });

    it('should refuse a cap that is not a positive integer', () => {
      for (const bad of [0, -1, 1.5, Number.NaN]) {
        expect(() => createPager({ content: [], maxLines: bad })).to.throw(TypeError);
      }
    });
  });

  describe('search over appended lines', () => {
    it('should add matches in the lines that arrive, and leave the current one alone', () => {
      const { pager, draw } = growing({}, 10, { width: 40 });
      pager.search('line');
      pager.next();
      expect(pager.current).to.equal(1);
      pager.append(['no', 'line again']);
      expect(pager.matchCount).to.equal(11);
      expect(pager.current).to.equal(1);
      expect(status(draw())).to.match(/match 2 of 11/);
    });

    it('should highlight a match in a line that arrived', () => {
      const { pager, draw, key } = growing({}, 3);
      pager.search('zz');
      pager.append(['a zz b']);
      key('G');
      expect(draw(30, 1).join('\n')).to.contain(`${ESC}[7mzz${ESC}[27m`);
    });

    it('should search again when the lines that went were the ones over the cap', () => {
      const { pager, draw } = growing({ content: [], maxLines: 10 }, 0, { width: 40 });
      pager.search('a');
      pager.append(Array.from({ length: MAX_MATCHES + 5 }, () => 'a'));
      pager.append(Array.from({ length: 10 }, () => 'a'));
      expect(pager.matchCount).to.equal(10);
      expect(status(draw())).to.match(/match 1 of 10$/);
    });

    it('should go on from where the cap stopped it, and not read the lines again', () => {
      const { pager } = growing({ content: [], maxLines: MAX_MATCHES }, 0, { width: 40 });
      pager.search('a');
      pager.append(Array.from({ length: MAX_MATCHES + 50 }, () => 'a'));
      expect(pager.matchCount).to.equal(MAX_MATCHES);
      const read = vi.spyOn(String.prototype, 'matchAll');
      try {
        pager.append(Array.from({ length: 10 }, () => 'a'));
        expect(pager.matchCount).to.equal(MAX_MATCHES);
        // the lines that arrived and the one the cap stopped in, which is to say a handful
        // and not the hundred thousand held
        expect(read.mock.calls.length).to.be.below(50);
      } finally {
        read.mockRestore();
      }
    });

    it('should count the line the cap fell in the middle of once', () => {
      const lines = 40_000;
      const { pager, draw } = growing({ content: [], maxLines: lines }, 0, { width: 40 });
      pager.search('a');
      pager.append(Array.from({ length: lines }, () => 'aaa'));
      expect(pager.matchCount).to.equal(MAX_MATCHES);
      // 6,700 lines go and 33,300 of the match lines are left: 99,900, under the cap
      pager.append(Array.from({ length: 6_700 }, () => 'b'));
      expect(pager.matchCount).to.equal(99_900);
      expect(status(draw())).to.match(/match 1 of 99900$/);
    });

    it('should read every line again when the trim took every match', () => {
      const { pager, draw } = growing({ content: [], maxLines: MAX_MATCHES }, 0, { width: 40 });
      pager.search('a');
      pager.append(Array.from({ length: MAX_MATCHES }, () => 'a'));
      pager.append(Array.from({ length: MAX_MATCHES }, () => 'b'));
      expect(pager.matchCount).to.equal(0);
      expect(status(draw())).to.match(/No matches for a/);
      pager.append(['a']);
      expect(pager.matchCount).to.equal(1);
    });

    it('should carry a search through a filter on from where it stopped', () => {
      const { pager } = growing({ content: [], maxLines: 50_000 }, 0, { width: 40 });
      pager.filter('!skip');
      pager.search('a');
      pager.append(Array.from({ length: 40_000 }, () => 'aaa'));
      expect(pager.matchCount).to.equal(MAX_MATCHES);
      // hidden lines after the one the cap stopped in, which the search must not read
      pager.append(Array.from({ length: 10_000 }, (_, i) => (i % 2 === 0 ? 'skip aaa' : 'aaa')));
      // 20,000 of the first lines go: 20,000 left, and 5,000 of the 10,000 after them
      pager.append(Array.from({ length: 20_000 }, () => 'b'));
      expect(pager.matchCount).to.equal(75_000);
    });

    it('should stop at the cap, and say the count is a floor', () => {
      const { pager, draw } = growing({ content: [] }, 0, { width: 40 });
      pager.search('a');
      pager.append(Array.from({ length: MAX_MATCHES + 5 }, () => 'a'));
      expect(pager.matchCount).to.equal(MAX_MATCHES);
      expect(status(draw())).to.match(/match 1 of 100000\+/);
    });
  });

  describe('keys', () => {
    it('should list & and F where they work', () => {
      const ui = createTestTerminal();
      const plain = createPager({ content: DOC });
      const first = createInput({ root: plain.element, terminal: ui.terminal });
      plain.describe(first);
      first.focus.focus(plain.element);
      const without = first.bindings().map((b) => b.keys);
      expect(without).to.include('&');
      expect(without).not.to.include('F');

      const tailed = createPager({ content: DOC, tail: true });
      const second = createInput({ root: tailed.element, terminal: ui.terminal });
      tailed.describe(second);
      second.focus.focus(tailed.element);
      expect(second.bindings().map((b) => b.keys)).to.include.members(['&', 'F']);
      first.stop();
      second.stop();
    });
  });
});

describe('a pager with a cursor (SIG-806)', () => {
  /** The text of the row the cursor is drawn on, which is what an app would act on. */
  const cursorRow = (pager: ReturnType<typeof createPager>): string | undefined => {
    const row = pagerRows(pager.element).find((r) => r.classes.includes('is-current'));
    return row?.children.map((run) => run.text).join('');
  };

  /** Lets an effect the app's write woke run. */
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  };

  it('should draw no cursor, and scroll a row on j, without the option', () => {
    const { pager, key, rows } = growing({}, 20);
    expect(pager.cursor).to.equal(undefined);
    expect(pagerRows(pager.element).some((r) => r.classes.includes('sigil-pager-cursor'))).to.equal(
      false
    );
    key('j');
    expect(rows()[0]).to.equal('line 2');
    expect(key('enter')).to.equal(true);
    expect(rows()[0]).to.equal('line 3');
    expect(pager.lineAt(0)).to.equal('line 1');
  });

  it('should start on the first line, and move a line on j, k and the arrows', () => {
    const { pager, key, rows } = growing({ cursor: true }, 20);
    expect(pager.cursor).to.equal(0);
    expect(cursorRow(pager)).to.equal('line 1');
    expect(key('j')).to.equal(true);
    expect(key('down')).to.equal(true);
    expect(pager.cursor).to.equal(2);
    expect(cursorRow(pager)).to.equal('line 3');
    key('k');
    key('up');
    key('up');
    expect(pager.cursor).to.equal(0);
    // a line is a line, so the window has not moved for any of it
    expect(rows()[0]).to.equal('line 1');
  });

  it('should scroll the window the least that keeps the cursor in it', () => {
    const { pager, key, rows } = growing({ cursor: true }, 20);
    // five rows: the cursor walks down the window and then takes it along
    for (let i = 0; i < 4; i++) {
      key('j');
    }
    expect(rows()[0]).to.equal('line 1');
    key('j');
    expect(pager.cursor).to.equal(5);
    expect(rows()[0]).to.equal('line 2');
    expect(cursorRow(pager)).to.equal('line 6');
    for (let i = 0; i < 5; i++) {
      key('k');
    }
    expect(pager.cursor).to.equal(0);
    expect(rows()[0]).to.equal('line 1');
  });

  it('should leave Enter to the app, and claim the keys that move it even where it cannot', () => {
    const { pager, key } = growing({ cursor: true }, 20);
    expect(key('enter')).to.equal(false);
    // at the top and at the bottom, the move is zero and the key is still the pager's
    expect(key('k')).to.equal(true);
    key('G');
    expect(pager.cursor).to.equal(19);
    expect(key('j')).to.equal(true);
    expect(pager.cursor).to.equal(19);
  });

  it('should move the cursor in a document that fits the window, where nothing scrolls', () => {
    const { pager, key } = growing({ cursor: true }, 3);
    expect(key('j')).to.equal(true);
    expect(pager.cursor).to.equal(1);
    expect(key('space')).to.equal(false);
  });

  it('should go to the first and last line on g and G, and say where it is', () => {
    const { pager, key, rows, draw } = growing({ cursor: true }, 20);
    key('G');
    expect(pager.cursor).to.equal(19);
    expect(rows().at(-1)).to.equal('line 20');
    expect(draw().at(-1)).to.match(/line 20 of 20/);
    key('g');
    expect(pager.cursor).to.equal(0);
    expect(rows()[0]).to.equal('line 1');
    expect(draw().at(-1)).to.match(/line 1 of 20/);
  });

  it('should keep the cursor on screen when the window pages away from it', () => {
    const { pager, key, top } = growing({ cursor: true }, 40);
    key('space');
    expect(top()).to.equal(4);
    // the cursor was on the first line, which left: it takes the first one in view
    expect(pager.cursor).to.equal(4);
    key('b');
    expect(top()).to.equal(0);
    // on line 5, which is in view again, so it stays
    expect(pager.cursor).to.equal(4);
    key('G');
    key('b');
    expect(pager.cursor).to.be.within(top(), top() + 4);
  });

  it('should hand the text of the line it is on to the app, through lineAt()', () => {
    const { pager, key } = growing({ cursor: true }, 20);
    key('j');
    key('j');
    expect(pager.lineAt(pager.cursor as number)).to.equal('line 3');
    expect(pager.lineAt(-1)).to.equal(undefined);
    expect(pager.lineAt(20)).to.equal(undefined);
    expect(pager.lineAt(0.5)).to.equal(undefined);
  });

  it('should draw the cursor as the focus does, on every row of a folded line', () => {
    const { pager, key } = growing({ cursor: true, wrap: true }, 4, { width: 12, height: 8 });
    pager.append('abcdefghijklmnopqrstuvwxyz');
    for (let i = 0; i < 4; i++) {
      key('j');
    }
    const lit = pagerRows(pager.element).filter((r) => r.classes.includes('sigil-pager-cursor'));
    expect(lit.map((r) => r.children.map((run) => run.text).join(''))).to.deep.equal([
      'abcdefghijk',
      'lmnopqrstuv',
      'wxyz',
    ]);
    for (const row of lit) {
      expect(row.classes).to.include.members(['is-current', 'sigil-focus']);
    }
  });

  it('should show a folded line whole where it fits, rather than from its last row', () => {
    const { pager, key, rows } = growing({ cursor: true, wrap: true }, 6, { width: 12, height: 5 });
    pager.append('abcdefghijklmnopqrstuvwxyz');
    for (let i = 0; i < 6; i++) {
      key('j');
    }
    expect(pager.cursor).to.equal(6);
    expect(rows().slice(-3)).to.deep.equal(['abcdefghijk', 'lmnopqrstuv', 'wxyz']);
  });

  it('should be the app’s State when it hands one over, written as the cursor moves', () => {
    const at = new State<number | undefined>(undefined);
    const { pager, key } = growing({ cursor: at }, 20);
    expect(at.get()).to.equal(0);
    key('j');
    key('j');
    expect(at.get()).to.equal(2);
    expect(pager.cursor).to.equal(2);
  });

  it('should hear the app write the State: the nearest line shown, with the window on it', async () => {
    const at = new State<number | undefined>(undefined);
    const { pager, rows, draw } = growing({ cursor: at }, 20);
    at.set(12);
    await settle();
    draw();
    expect(pager.cursor).to.equal(12);
    expect(rows()).to.include('line 13');
    // a line there is not is put on the last one, and the State says so
    at.set(99);
    await settle();
    expect(pager.cursor).to.equal(19);
    expect(at.get()).to.equal(19);
    // and a value that is no line at all leaves the cursor where it was
    at.set(undefined);
    await settle();
    expect(pager.cursor).to.equal(19);
    expect(at.get()).to.equal(19);
  });

  it('should refuse a cursor that is neither a boolean nor a State', () => {
    expect(() => createPager({ content: 'a', cursor: 3 as unknown as boolean })).to.throw(
      TypeError,
      /cursor/
    );
    expect(createPager({ content: 'a', cursor: false }).cursor).to.equal(undefined);
  });

  it('should have no cursor in an empty document, and put one on the first line that arrives', () => {
    const { pager, key } = growing({ cursor: true, content: [] }, 0);
    expect(pager.cursor).to.equal(undefined);
    expect(key('j')).to.equal(false);
    pager.append(['a', 'b']);
    expect(pager.cursor).to.equal(0);
  });

  it('should keep the cursor on screen when something other than a key moves the window', () => {
    const { pager, viewport, top, draw } = growing({ cursor: true }, 40);
    viewport.scrollTo(0, 20);
    draw();
    expect(top()).to.equal(20);
    expect(pager.cursor).to.equal(20);
    viewport.scrollTo(0, 3);
    draw();
    expect(pager.cursor).to.equal(7);
  });

  it('should pause a follow when the wheel scrolls up, and take the cursor along', () => {
    const { pager, viewport, top, draw } = growing({ cursor: true, tail: true }, 40);
    expect(pager.cursor).to.equal(39);
    viewport.scrollTo(0, 10);
    draw();
    expect(pager.following).to.equal(false);
    expect(pager.cursor).to.be.within(top(), top() + 4);
    // and the wheel back to the end is a follow again, with the cursor on the newest line
    viewport.scrollTo(0, 35);
    draw();
    expect(pager.following).to.equal(true);
    expect(pager.cursor).to.equal(39);
  });

  describe('following', () => {
    it('should be the newest line while the pager follows, and move with each append', () => {
      const { pager, draw } = growing({ cursor: true, tail: true }, 20);
      expect(pager.cursor).to.equal(19);
      pager.append(['line 21', 'line 22']);
      expect(pager.cursor).to.equal(21);
      draw();
      expect(cursorRow(pager)).to.equal('line 22');
    });

    it('should pause the follow when the cursor leaves the newest line, and stay put', () => {
      const { pager, key, rows } = growing({ cursor: true, tail: true }, 20);
      key('k');
      expect(pager.following).to.equal(false);
      expect(pager.cursor).to.equal(18);
      // the window has not moved, since the line is in it, and an append moves nothing
      const before = rows();
      pager.append(['line 21']);
      expect(rows()).to.deep.equal(before);
      expect(pager.cursor).to.equal(18);
      expect(pager.following).to.equal(false);
    });

    it('should resume the follow when j brings the cursor back to the newest line', () => {
      const { pager, key, rows } = growing({ cursor: true, tail: true }, 20);
      key('k');
      key('k');
      pager.append(['line 21']);
      key('G');
      expect(pager.following).to.equal(true);
      key('k');
      key('j');
      expect(pager.cursor).to.equal(20);
      expect(pager.following).to.equal(true);
      pager.append(['line 22']);
      expect(pager.cursor).to.equal(21);
      expect(rows().at(-1)).to.equal('line 22');
    });

    it('should not resume on a cursor that is already on the newest line of a paused pager', () => {
      const { pager, key } = growing({ cursor: true, tail: true }, 20);
      key('F');
      expect(pager.following).to.equal(false);
      expect(pager.cursor).to.equal(19);
      key('j');
      expect(pager.following).to.equal(false);
    });

    it('should leave the cursor where a paused reader had it, and on the line the oldest left', () => {
      const { pager, key } = growing({ cursor: true, tail: true, maxLines: 20 }, 20);
      key('k');
      key('k');
      // line 18 is index 17, and five lines go from the front: it is still index 17
      pager.append(['a', 'b', 'c', 'd', 'e']);
      expect(pager.cursor).to.equal(17);
      expect(pager.lineAt(17)).to.equal('line 18');
    });
  });

  describe('a view of the document', () => {
    it('should stay on its line through an append, a filter and a trim', () => {
      const { pager, key } = growing({ cursor: true, maxLines: 25 }, 20);
      for (let i = 0; i < 4; i++) {
        key('j');
      }
      pager.append(['x 21', 'x 22']);
      expect(pager.cursor).to.equal(4);
      pager.filter('line');
      expect(pager.cursor).to.equal(4);
      pager.filter('');
      pager.append(['x 23', 'x 24', 'x 25', 'x 26', 'x 27', 'x 28']);
      // three came off the front, and the cursor's line is the one it was
      expect(pager.cursor).to.equal(4);
      expect(pager.lineAt(4)).to.equal('line 5');
    });

    it('should go to the next line shown where its own is hidden, and to the oldest one dropped', () => {
      const { pager, key } = growing({ cursor: true, maxLines: 22 }, 20);
      for (let i = 0; i < 4; i++) {
        key('j');
      }
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 5');
      pager.filter('!line 5');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 6');
      pager.filter('');
      // its line is gone from the front: the oldest held is the cursor's now
      pager.append(Array.from({ length: 10 }, (_, i) => `y ${i}`));
      expect(pager.cursor).to.equal(8);
      expect(pager.lineAt(8)).to.equal('line 9');
    });

    it('should have no cursor where a filter shows nothing, and one again when it does', () => {
      const { pager } = growing({ cursor: true }, 20);
      pager.filter('nothing like this');
      expect(pager.cursor).to.equal(undefined);
      pager.filter('');
      expect(pager.cursor).to.equal(0);
    });

    it('should move among the lines shown and not the lines held', () => {
      const { pager, key } = growing({ cursor: true }, 20);
      pager.filter('line 1');
      // line 1, 10 to 19
      expect(pager.shownCount).to.equal(11);
      key('j');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 10');
      key('G');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 19');
    });
  });

  describe('keeping the reader on their line (review of SIG-806)', () => {
    it('should stay on its line when a filter is cleared and the rows above it grow', () => {
      const { pager, key } = growing({ cursor: true }, 200);
      pager.filter('5');
      for (let i = 0; i < 3; i++) {
        key('j');
      }
      const was = pager.lineAt(pager.cursor as number);
      pager.filter('');
      expect(pager.lineAt(pager.cursor as number)).to.equal(was);
    });

    it('should stay on its line when accept() is widened, which is the log browser’s L', () => {
      const { pager, key } = growing({ accept: (l) => l.endsWith('0'), cursor: true }, 200);
      for (let i = 0; i < 3; i++) {
        key('j');
      }
      const was = pager.lineAt(pager.cursor as number);
      pager.accept(undefined);
      expect(pager.lineAt(pager.cursor as number)).to.equal(was);
    });

    it('should stay on its line when a fold at a new width puts rows above it', () => {
      const content = Array.from({ length: 30 }, (_, i) => `line ${i + 1} ${'x'.repeat(30)}`);
      const { pager, key, draw } = growing({ content, cursor: true, wrap: true }, 30, {
        height: 8,
        width: 60,
      });
      for (let i = 0; i < 6; i++) {
        key('j');
      }
      const was = pager.lineAt(pager.cursor as number);
      draw(14);
      expect(pager.lineAt(pager.cursor as number)).to.equal(was);
    });

    it('should keep a paused reader on their line through a filter cleared or widened, with a tail', () => {
      const widened = growing({ accept: (l) => l.endsWith('0'), cursor: true, tail: true }, 200);
      widened.key('g');
      for (let i = 0; i < 3; i++) {
        widened.key('j');
      }
      const was = widened.pager.lineAt(widened.pager.cursor as number);
      widened.pager.accept(undefined);
      expect(widened.pager.lineAt(widened.pager.cursor as number)).to.equal(was);
      expect(widened.pager.following).to.equal(false);

      const cleared = growing({ cursor: true, tail: true }, 200);
      cleared.pager.filter('7');
      cleared.draw();
      for (let i = 0; i < 3; i++) {
        cleared.key('k');
      }
      const picked = cleared.pager.lineAt(cleared.pager.cursor as number);
      cleared.pager.filter('');
      expect(cleared.pager.lineAt(cleared.pager.cursor as number)).to.equal(picked);
      expect(cleared.pager.following).to.equal(false);
    });

    it('should stay on its line when the window is made shorter and nothing else changes', () => {
      const { pager, key } = growing({ cursor: true }, 100, { height: 12 });
      for (let i = 0; i < 9; i++) {
        key('j');
      }
      expect(pager.cursor).to.equal(9);
      // the same width, so only the height moves
      pager.element.setProps({ height: 6 });
      renderToLines(pager.element, { cascade: themedCascade(), height: 6, width: 30 });
      expect(pager.cursor).to.equal(9);
    });

    it('should not hold the cursor as the place while the reader is inside a line taller than the window', () => {
      const content = ['a', 'b', 'c', 'x'.repeat(120), 'e', 'f', 'g'];
      const { pager, key, top } = growing({ content, cursor: true, wrap: true }, 7, {
        height: 5,
        width: 14,
      });
      key('j');
      key('space');
      key('space');
      const before = top();
      pager.accept((l) => l !== 'g');
      expect(top()).to.equal(before);
    });

    it('should not pull the window back to a cursor left above it by a line taller than the window', () => {
      // the reader pages past `d`, which takes the cursor with it, and on into the folded line
      // below, where no line starts in the window: the cursor stays on `d`, off screen, and is
      // not the place to keep
      const content = ['a', 'b', 'c', 'd', 'x'.repeat(120), 'e'];
      const at = (): ReturnType<typeof laid> => {
        const made = laid({ content, cursor: true, wrap: true }, { height: 5, width: 14 });
        made.key('space');
        made.key('space');
        expect(made.pager.cursor).to.equal(3);
        expect(made.draw().join('\n')).not.toContain('d');
        return made;
      };

      const filtered = at();
      const before = filtered.top();
      filtered.pager.accept(undefined);
      expect(filtered.top()).to.equal(before);

      // a height-only resize, which reveals a cursor the shorter window has put below it
      const shorter = at();
      const was = shorter.top();
      shorter.pager.element.setProps({ height: 4 });
      renderToLines(shorter.pager.element, { cascade: themedCascade(), height: 4, width: 14 });
      expect(shorter.top()).to.equal(was);

      // a refold, which keeps the place in the folded line rather than going back to `d`
      const wider = at();
      expect(wider.draw(16).join('\n')).not.toContain('d');
    });

    it('should not resume a follow when the app writes the State to the newest line', async () => {
      const at = new State<number | undefined>(undefined);
      const { pager, key } = growing({ cursor: at, tail: true }, 40);
      key('g');
      expect(pager.following).to.equal(false);
      at.set(39);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(pager.cursor).to.equal(39);
      expect(pager.following).to.equal(false);
    });

    it('should open on the line a State already holds, and on one written before a layout', async () => {
      const held = growing({ cursor: new State<number | undefined>(15) }, 20);
      expect(held.pager.cursor).to.equal(15);
      expect(held.rows()).to.include('line 16');
      const at = new State<number | undefined>(undefined);
      const early = createPager({ content: DOC, cursor: at, props: { height: 6 } });
      at.set(12);
      await new Promise((resolve) => setTimeout(resolve, 5));
      renderToLines(early.element, { cascade: themedCascade(), height: 6, width: 24 });
      expect(early.cursor).to.equal(12);
    });

    it('should put the cursor on the newest line when F resumes a follow from the end', () => {
      const { pager, key } = growing({ cursor: true, tail: true }, 20);
      key('k');
      key('k');
      expect(pager.cursor).to.equal(17);
      key('F');
      expect(pager.following).to.equal(true);
      expect(pager.cursor).to.equal(19);
    });

    it('should do the same when the app writes true to a tail it handed over', async () => {
      const tail = new State(true);
      const { pager, key } = growing({ cursor: true, tail }, 20);
      key('k');
      key('k');
      tail.set(true);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(pager.following).to.equal(true);
      expect(pager.cursor).to.equal(19);
    });

    it('should keep a paused cursor on the line it was moved to when lines arrived since the last layout', () => {
      const { pager, key } = growing({ cursor: true, tail: true }, 20);
      key('k');
      const press = (name: string): void => {
        pager.element.onKey?.(keyEvent(name));
      };
      pager.append(['a', 'b', 'c']);
      press('j');
      pager.append(['d', 'e', 'f']);
      press('j');
      expect(pager.cursor).to.equal(20);
      expect(pager.following).to.equal(false);
    });

    it('should leave a State written while no line is shown reading as no cursor', async () => {
      const at = new State<number | undefined>(undefined);
      const { pager } = growing({ content: [], cursor: at }, 0);
      at.set(5);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(pager.cursor).to.equal(undefined);
      expect(at.get()).to.equal(undefined);
    });
  });

  describe('search and marks', () => {
    it('should put the cursor on the line a search lands on, and on each n', () => {
      const { pager, key } = growing({ cursor: true }, 30);
      type(key, 'line 1');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 1');
      key('n');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 10');
      key('N');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 1');
    });

    it('should put the cursor on the first match a search finds, in view or not', () => {
      // line 4 is on screen already, so the window does not move and nothing else could carry it
      const { pager, key } = growing({ cursor: true }, 30);
      type(key, 'line 4');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 4');
      type(key, 'line 17');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 17');
    });

    it('should mark the line the cursor is on, and put the cursor back on it', () => {
      const { pager, key } = growing({ cursor: true }, 30);
      for (let i = 0; i < 3; i++) {
        key('j');
      }
      key('m');
      key('a');
      key('G');
      key("'");
      key('a');
      expect(pager.lineAt(pager.cursor as number)).to.equal('line 4');
    });
  });

  it('should list its keys as a cursor does, and not as a scroll', () => {
    const ui = createTestTerminal();
    const pager = createPager({ content: DOC, cursor: true });
    const input = createInput({ root: pager.element, terminal: ui.terminal });
    pager.describe(input);
    input.focus.focus(pager.element);
    const described = input.bindings().map((b) => b.description);
    expect(described).to.include.members(['next line', 'previous line']);
    expect(described).not.to.include('scroll');
    input.stop();
  });
});

describe('page()', () => {
  it('should write the document as given and resolve where there is no terminal', async () => {
    const ui = createTestTerminal({ isTTY: false });
    await page(`${ESC}[31mred${ESC}[0m\nplain`, { terminal: ui.terminal });
    // as given: `less` writes its input through unchanged when it is piped
    expect(ui.output).to.equal(`${ESC}[31mred${ESC}[0m\nplain\n`);
  });

  it('should write it out where stdin is not a terminal, even on a terminal', async () => {
    const ui = createTestTerminal({ inputTTY: false });
    await page(['a', 'b'], { terminal: ui.terminal });
    expect(ui.output).to.equal('a\nb\n');
    expect(ui.screen.alternate).to.equal(false);
  });

  it('should take the alternate screen, page on keys, and give it back on q', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const done = page(DOC, {
      frameMs: 0,
      lineNumbers: true,
      terminal: ui.terminal,
    });
    await until(() => expect(ui.viewport[0]).to.match(/^ 1 line 1 alpha/));
    expect(ui.screen.alternate).to.equal(true);

    await ui.press(' ');
    await until(() => expect(ui.viewport[0]).not.to.match(/^ 1 line 1/));

    await ui.press('/', 'gamma', KEYS.enter);
    await until(() => expect(ui.viewport.at(-1)).to.match(/match \d+ of 10/));

    await ui.press('q');
    await done;
    expect(ui.screen.alternate).to.equal(false);
    expect(ui.lines).to.deep.equal([]);
  });

  it('should draw every line again when a filter is cleared, on a screen', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const done = page(['one', 'two', 'three', 'four', 'five'], {
      frameMs: 0,
      terminal: ui.terminal,
    });
    await until(() => expect(ui.viewport[0]).to.match(/^one/));
    await ui.press('&', 'one', KEYS.enter);
    await until(() =>
      expect(ui.viewport.filter((line) => /^(one|two|three)/.test(line))).to.have.length(1)
    );
    await ui.press('&', KEYS.enter);
    await until(() =>
      expect(ui.viewport.slice(0, 5).map((line) => line.replace(/\s*[█│]$/, ''))).to.deep.equal([
        'one',
        'two',
        'three',
        'four',
        'five',
      ])
    );
    await ui.press('q');
    await done;
  });

  it('should give the screen back on Ctrl-C too', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const done = page(DOC, { frameMs: 0, terminal: ui.terminal });
    await until(() => expect(ui.screen.alternate).to.equal(true));
    await ui.press(ctrl('c'));
    await done;
    expect(ui.screen.alternate).to.equal(false);
  });

  it('should fold again when the window is resized', async () => {
    const ui = createTestTerminal({ columns: 24, rows: 8 });
    const done = page(DOC, { frameMs: 0, terminal: ui.terminal });
    // 24 columns less the bar is 23, which `line 1 alpha beta gamma` fills
    await until(() => expect(ui.viewport[1]).to.match(/^ delta/));
    ui.resize(60, 8);
    await until(() => expect(ui.viewport[0]).to.match(/^line 1 alpha beta gamma delta/));
    expect(ui.viewport[1]).to.match(/^line 2/);
    await ui.press('q');
    await done;
  });

  /**
   * How `page()` settled, or `'hung'` if it had not by the time the guard ran out.
   *
   * The guard was 200 ms, which a loaded runner can spend before the first frame runs, and a
   * page that did not hang was reported as one (SIG-1172). It is only ever waited out when
   * `page()` really hangs, so a long one costs nothing in a passing run.
   */
  const settled = async (pending: Promise<void>): Promise<unknown> => {
    let guard: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        pending.then(
          () => 'resolved',
          (error: unknown) => ({ rejected: error })
        ),
        new Promise((resolve) => {
          guard = setTimeout(() => resolve('hung'), 5000);
        }),
      ]);
    } finally {
      clearTimeout(guard);
    }
  };

  it('should reject with what a handler threw during the first frame', async () => {
    // SIG-428: the renderer reports it while `render()` is still running, before
    // `page()` had a view or an input to give back, so it rejected with the
    // `ReferenceError` for touching them instead
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const thrown = new Error('layout broke');
    const outcome = await settled(
      page(DOC, {
        frameMs: 0,
        props: {
          onResize: () => {
            throw thrown;
          },
        },
        terminal: ui.terminal,
      })
    );
    expect((outcome as { rejected?: unknown }).rejected).toBe(thrown);
    expect(ui.screen.alternate).to.equal(false);
    // and reads no keys afterwards, which an input created once it had finished would
    expect(ui.stdin.listenerCount('data')).to.equal(0);
  });

  it('should give everything back when the first focus threw', async () => {
    // SIG-428: the first focus is the last thing the promise's executor does, so
    // what `onFocusChange` threw there rejected it without `finish()` -- on the
    // alternate screen, with stdin still being read
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const thrown = new Error('focus broke');
    const outcome = await settled(
      page(DOC, {
        frameMs: 0,
        props: {
          onFocusChange: () => {
            throw thrown;
          },
        },
        terminal: ui.terminal,
      })
    );
    expect((outcome as { rejected?: unknown }).rejected).toBe(thrown);
    expect(ui.screen.alternate).to.equal(false);
    expect(ui.stdin.listenerCount('data')).to.equal(0);
  });

  it('should resolve when stdin ends, since nobody is left to read', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const pending = settled(page(DOC, { frameMs: 0, terminal: ui.terminal }));
    await until(() => expect(ui.screen.alternate).to.equal(true));
    ui.stdin.end();
    expect(await pending).to.equal('resolved');
    expect(ui.screen.alternate).to.equal(false);
  });

  it('should reject rather than resolve when a handler threw undefined', async () => {
    // SIG-428: `finish()` read an `undefined` error as the reader leaving, so a
    // handler that threw one settled `page()` as though nothing had gone wrong
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const outcome = await settled(
      page(DOC, {
        frameMs: 0,
        props: {
          onResize: () => {
            throw undefined;
          },
        },
        terminal: ui.terminal,
      })
    );
    const { rejected } = outcome as { rejected?: Error };
    expect(rejected).toBeInstanceOf(Error);
    expect(rejected?.message).to.equal('Unknown error');
  });

  it('should reject with what a handler threw on a later frame, whatever it threw', async () => {
    // SIG-428: wrapping it said `String(error)`, which throws for a value with no
    // prototype -- out of `finish()`, after `done` was set, so it never settled
    const ui = createTestTerminal({ columns: 30, rows: 8 });
    const thrown = Object.assign(Object.create(null) as object, { message: 'resize broke' });
    let calls = 0;
    const pending = settled(
      page(DOC, {
        frameMs: 0,
        props: {
          onResize: () => {
            calls++;
            if (calls > 1) {
              throw thrown;
            }
            return false;
          },
        },
        terminal: ui.terminal,
      })
    );
    await until(() => expect(ui.screen.alternate).to.equal(true));
    ui.resize(40, 8);
    const outcome = (await pending) as { rejected: Error };
    expect(outcome.rejected).toBeInstanceOf(Error);
    expect(outcome.rejected.message).to.equal('resize broke');
    expect(outcome.rejected.cause).to.equal(thrown);
    expect(ui.screen.alternate).to.equal(false);
  });
});
