import { treeSitterHighlighter, type TreeSitterHighlighter } from '../src/index.js';
import type { HighlightSpan } from '@ttylabs/sigil/components';
import { afterEach, beforeEach, vi } from 'vitest';

let shared: Promise<TreeSitterHighlighter> | undefined;

/**
 * One highlighter with every built-in grammar, made once per test file: compiling
 * eight grammars is the cost a test would otherwise pay in every `it`.
 */
export function everything(): Promise<TreeSitterHighlighter> {
  shared ??= treeSitterHighlighter();
  return shared;
}

/** What each span says, as `[text, token]`, which is what a test reads. */
export function said(code: string, spans: readonly HighlightSpan[]): [string, string][] {
  return spans.map((span) => [code.slice(span.start, span.end), span.token]);
}

/** The token each character of `code` is, which is how two highlighters are compared. */
export function perCharacter(
  code: string,
  spans: readonly HighlightSpan[]
): (string | undefined)[] {
  const out: (string | undefined)[] = Array.from({ length: code.length });
  for (const span of spans) {
    out.fill(span.token, span.start, span.end);
  }
  return out;
}

/**
 * Holds the clock still in every test of the file that calls it.
 *
 * The queries of one call have a deadline, and a read that reaches it says less than a
 * whole read does. A loaded machine can pause one for that long, so a test of what a
 * read says has none (SIG-1443). `budget.test.ts` is what holds the deadline.
 */
export function holdClock(): void {
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
}
