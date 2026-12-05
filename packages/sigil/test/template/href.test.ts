/**
 * `<text href>` is a prop, in the tag and in JSX (SIG-633).
 *
 * It was read by `Element.#apply()` and left out of `RESERVED`, so a template that
 * wrote one statically drew a link when `sigil build` lifted it into the
 * constructor and threw when it was interpreted. These are the interpreted
 * halves; the built half is held to the same frames by the corpus in
 * `packages/cli/test/template-corpus.ts`, which is what makes "the same built and
 * interpreted" a test rather than a sentence.
 */

import { renderToString } from '../../src/element/index.js';
import type { Element } from '../../src/element/index.js';
import { createRoot } from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { ui } from '../../src/template/index.js';
import { jsx } from '../../src/template/runtime.js';
import { sentence } from '../sentence.js';
import { describe, expect, it, vi } from 'vitest';

const ESC = String.fromCharCode(0x1b);
const open = (url: string): string => `${ESC}]8;;${url}${ESC}\\`;
const CLOSE = open('');

/** One frame at full colour, so the link is in the bytes. */
function frame(element: Element): string {
  return renderToString(element, { colorLevel: 3, width: 20 });
}

/** What building it threw, or an empty string. */
function messageOf(build: () => unknown): string {
  try {
    build();
  } catch (error) {
    return sentence((error as Error).message);
  }
  return '';
}

describe('<text href>', () => {
  it('should draw a link from a static href in the tag and in JSX alike', () => {
    createRoot((dispose) => {
      const tagged = frame(ui`<text href="https://example.com">docs</text>`);
      const jsxed = frame(jsx('text', { children: 'docs', href: 'https://example.com' }));
      dispose();

      expect(tagged).toBe(`${open('https://example.com')}docs${CLOSE}`);
      expect(jsxed).toBe(tagged);
    });
  });

  it('should follow a signal, and take the link off when the function returns nothing', () => {
    createRoot((dispose) => {
      const url = new State<string | undefined>('https://a');
      const tagged = ui`<text href=${() => url.get()}>docs</text>`;
      const jsxed = jsx('text', { children: 'docs', href: () => url.get() });

      expect(frame(tagged)).toBe(`${open('https://a')}docs${CLOSE}`);
      expect(frame(jsxed)).toBe(frame(tagged));

      url.set('https://b');
      flush();
      expect(frame(tagged)).toBe(`${open('https://b')}docs${CLOSE}`);
      expect(frame(jsxed)).toBe(frame(tagged));

      url.set(undefined);
      flush();
      expect(frame(tagged)).toBe('docs');
      expect(frame(jsxed)).toBe('docs');
      dispose();
    });
  });

  it('should toggle with a condition and a URL, as cond && url, in the tag and in JSX', () => {
    createRoot((dispose) => {
      const on = new State(false);
      const url = 'https://a';
      const tagged = ui`<text href=${() => on.get() && url}>docs</text>`;
      const jsxed = jsx('text', { children: 'docs', href: () => on.get() && url });

      expect(frame(tagged)).toBe('docs');
      expect(frame(jsxed)).toBe('docs');

      on.set(true);
      flush();
      expect(frame(tagged)).toBe(`${open(url)}docs${CLOSE}`);
      expect(frame(jsxed)).toBe(frame(tagged));

      on.set(false);
      flush();
      expect(frame(tagged)).toBe('docs');
      expect(frame(jsxed)).toBe('docs');
      dispose();
    });
  });

  it('should treat false and null by value as no link', () => {
    createRoot((dispose) => {
      for (const nothing of [false, null]) {
        expect(frame(ui`<text href=${nothing}>docs</text>`)).toBe('docs');
        expect(frame(jsx('text', { children: 'docs', href: nothing }))).toBe('docs');
      }
      dispose();
    });
  });

  it('should be set by value too, as an interpolation that is not a function', () => {
    createRoot((dispose) => {
      expect(frame(ui`<text href=${'https://a'}>docs</text>`)).toBe(
        `${open('https://a')}docs${CLOSE}`
      );
      dispose();
    });
  });

  it('should refuse a control character in a URL given by value, in the tag and in JSX', () => {
    const bad = `https://a${ESC}]2;pwned`;
    const tagged = messageOf(() => ui`<text href=${bad}>docs</text>`);

    expect(tagged).toMatch(/Invalid href: control characters/);
    expect(messageOf(() => jsx('text', { children: 'docs', href: bad }))).toBe(tagged);
  });

  it('should refuse one a function returns, and keep the link it had', () => {
    createRoot((dispose) => {
      const url = new State('https://a');
      const tagged = ui`<text href=${() => url.get()}>docs</text>`;

      expect(tagged.href).toBe('https://a');
      // an effect reports what it throws rather than raising it, on the real
      // stderr and with an exit code, which a worker must not end on
      const written: string[] = [];
      const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        written.push(String(chunk));
        return true;
      });
      const exitCode = process.exitCode;
      try {
        url.set('https://b\u0007');
        flush();
      } finally {
        spy.mockRestore();
        process.exitCode = exitCode;
      }
      expect(written.join('')).toContain('Invalid href: control characters');
      expect(tagged.href).toBe('https://a');
      dispose();
    });
  });
});

describe('href on a <box> and a <raw>', () => {
  const measure = () => ({ height: 1, width: 1 });
  const paint = () => {};

  it('should be refused, since they draw no words of their own for a link to cover', () => {
    expect(messageOf(() => ui`<box href="https://a" />`)).toBe(
      '<box> has no prop `href`: a link goes on a <text>, the words it covers (at line 1)'
    );
    expect(messageOf(() => jsx('box', { href: 'https://a' }))).toBe(
      '<box> has no prop `href`: a link goes on a <text>, the words it covers'
    );
    expect(messageOf(() => ui`<raw href="https://a" measure=${measure} paint=${paint} />`)).toMatch(
      /^<raw> has no prop `href`/
    );
  });

  it('should leave one given nothing alone, as an omitted JSX attribute is', () => {
    expect(() => jsx('box', { href: undefined })).not.toThrow();
  });
});
