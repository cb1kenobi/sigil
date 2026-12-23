import { treeSitterHighlighter, type TreeSitterHighlighter } from '../src/index.js';
import { said } from './helpers.js';
import type { HighlightSpan } from '@ttylabs/sigil/components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Query } from 'web-tree-sitter';

/**
 * The time the queries of one call may take (SIG-1418).
 *
 * The clock is a fake one that moves by `tick` milliseconds each time it is read,
 * so that what runs out of time does not depend on the machine. A query is timed by
 * one read before it and one after, and tree-sitter's progress callback reads it once
 * each time it asks.
 */
let clock = 0;
let tick = 0;
let highlight: TreeSitterHighlighter;

beforeEach(async () => {
  highlight = await treeSitterHighlighter({ languages: ['json', 'markdown'] });
  tick = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += tick));
});

afterEach(() => {
  vi.restoreAllMocks();
  highlight.dispose();
});

/** The queries started, of both kinds. */
function counting(): () => number {
  const captures = vi.spyOn(Query.prototype, 'captures');
  const matches = vi.spyOn(Query.prototype, 'matches');
  return () => {
    const count = captures.mock.calls.length + matches.mock.calls.length;
    captures.mockClear();
    matches.mockClear();
    return count;
  };
}

/**
 * What tree-sitter's progress callback was told while a kind of query ran, with the
 * clock moving only during it. `true` is the answer that stops a query.
 */
function answers(method: 'captures' | 'matches', step: number): boolean[] {
  const told: boolean[] = [];
  const real = Query.prototype[method] as Query['captures'];
  vi.spyOn(Query.prototype, method as 'captures').mockImplementation(function (
    this: Query,
    node,
    options
  ) {
    tick = step;
    const asked = options?.progressCallback as unknown as (() => boolean) | undefined;
    const found = real.call(this, node, {
      ...options,
      progressCallback: (() => {
        const stop = asked?.() ?? false;
        told.push(stop);
        return stop;
      }) as () => void,
    });
    tick = 0;
    return found;
  });
  return told;
}

/** Spans in order, none empty and none over another. */
function expectInOrder(spans: readonly HighlightSpan[]): void {
  let end = 0;
  for (const span of spans) {
    expect(span.start).toBeGreaterThanOrEqual(end);
    expect(span.end).toBeGreaterThan(span.start);
    end = span.end;
  }
}

/** A JSON array long enough that tree-sitter asks about the time many times over it. */
const LONG = `[${'1,'.repeat(5000)}1]`;

/** Six fences, which with a short Markdown document round them are eight queries. */
const FENCES = Array.from({ length: 6 }, (_, i) => `\`\`\`json\n[${i}]\n\`\`\`\n`).join('\n');

describe('the time a call may take', () => {
  it('should stop the query over unclosed brackets, and keep what it had found', () => {
    const told = answers('captures', 1000);
    const code = `{"a": 1}\n${'['.repeat(4000)}`;

    const spans = highlight(code, 'json');

    // asked once, told to stop, and not asked again
    expect(told).toStrictEqual([true]);
    expect(said(code, spans)).toStrictEqual([
      ['"a"', 'property'],
      ['1', 'number'],
    ]);
  });

  it('should stop the query for injections too, which is read by matches()', () => {
    const told = answers('matches', 1000);

    highlight('```json\n[1]\n```\n\n'.repeat(500), 'md');

    expect(told).toStrictEqual([true]);
  });

  it('should leave the rest as plain text, with the spans in order', () => {
    const all = highlight(LONG, 'json');
    const other = `${LONG} `;
    tick = 1000;

    const cut = highlight.lines.start('json');
    highlight.lines.edited?.(cut, 0, 1, 1, [other]);
    const some = highlight.lines.line(other, cut, undefined).spans;

    expect(all).toHaveLength(5001);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(all.length);
    expect(some).toStrictEqual(all.slice(0, some.length));
    expectInOrder(some);
  });

  it('should give the queries of one call one deadline between them', () => {
    const queries = counting();
    tick = 100;

    const spans = highlight(FENCES, 'md');

    // 100, 200 and then 250 is past: the document, its injections and one fence
    expect(queries()).toBe(3);
    expect(spans.filter((span) => span.token === 'number')).toHaveLength(1);
    expectInOrder(spans);
  });

  it('should not remember a fence it was cut short over', () => {
    const fence = `\`\`\`json\n${LONG}\n\`\`\`\n`;
    // the clock moves for the query over the fence's own JSON and for nothing else, so
    // that what is cut is that query, partway
    const captures = Query.prototype.captures;
    const spy = vi.spyOn(Query.prototype, 'captures');
    spy.mockImplementation(function (this: Query, node, options) {
      tick = node.firstChild?.type === 'array' ? 1000 : 0;
      return captures.call(this, node, options);
    });
    const cut = highlight(fence, 'md').filter((span) => span.token === 'number');
    spy.mockRestore();
    tick = 0;

    const again = highlight(`# other\n\n${fence}`, 'markdown');
    const lines = highlight.lines.start('md');
    highlight.lines.edited?.(lines, 0, 1, 3, ['```json', LONG, '```']);
    const first = highlight.lines.line('```json', lines, undefined);
    const body = highlight.lines.line(LONG, first.state, undefined).spans;

    // cut partway, and not merely never started
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.length).toBeLessThan(5001);
    expect(body.filter((span) => span.token === 'number')).toHaveLength(5001);
    expectInOrder(again);
  });

  it('should give less time to a keystroke in a value whose last read ran out', () => {
    const queries = counting();
    tick = 1000;
    highlight(FENCES, 'md');
    queries();
    tick = 30;

    highlight(`${FENCES}a`, 'md');
    const typed = queries();
    highlight(`${FENCES}a${'b\n'.repeat(1000)}`, 'md');
    const pasted = queries();

    // 30 is past 25, and well inside 250
    expect(typed).toBe(1);
    expect(pasted).toBeGreaterThan(1);
  });

  it('should give less time to a keystroke in a value whose last read was slow', () => {
    const queries = counting();
    const rows = ['```json', '[1]', '```'];
    const state = highlight.lines.start('md');
    // three queries of 40 each: nothing is cut short, and it is over 100
    tick = 40;
    highlight.lines.edited?.(state, 0, 1, rows.length, rows);
    expect(queries()).toBe(3);
    tick = 30;

    highlight.lines.edited?.(state, 1, 1, 1, ['```json', '[2]', '```']);
    expect(queries()).toBe(1);
  });

  it('should give a value that is quick again the whole time', () => {
    const queries = counting();
    tick = 1000;
    highlight(FENCES, 'md');
    tick = 0;
    highlight(`${FENCES}a`, 'md');
    queries();
    tick = 30;

    highlight(`${FENCES}ab`, 'md');

    expect(queries()).toBeGreaterThan(1);
  });
});
