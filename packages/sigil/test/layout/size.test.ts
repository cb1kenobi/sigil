import { layoutTree, measureSubtree } from '../../src/layout/index.js';
import { splitDiagnostic } from '../../src/util/diagnostic.js';
import { box, text } from './helpers.js';
import { describe, expect, it } from 'vitest';

/**
 * A size is a whole number of cells, 0 or more (SIG-981).
 *
 * Both entry points took any number and let the arithmetic answer: `NaN` came back as
 * a layout of `NaN`s, a fraction wrapped the text at a width the box did not have, and a
 * negative width was no more than zero without anybody having said so.
 */

const tree = () => box({ 'flex-direction': 'column' }, text('ab cd'), text('ef'));

/** What a call threw, as the coded error's code and sentence. */
function refused(call: () => unknown): { code: unknown; name: string; sentence: string } {
  try {
    call();
  } catch (error) {
    const err = error as RangeError & { code?: string };
    expect(err).toBeInstanceOf(RangeError);
    return {
      code: err.code,
      name: err.name,
      sentence: splitDiagnostic(err.message)?.sentence ?? err.message,
    };
  }
  throw new Error('nothing was thrown');
}

const bad = [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 10.5, 0.1];

describe('measureSubtree() is given a size (SIG-981)', () => {
  for (const size of bad) {
    it(`should refuse an availableWidth of ${size}, and say which argument it was`, () => {
      const thrown = refused(() => measureSubtree(tree(), size));
      expect(thrown.code).toBe('SIGIL_LAYOUT_SIZE');
      expect(thrown.sentence).toBe(
        `measureSubtree() was given availableWidth of ${size}: a size is a whole number of cells, 0 or more`
      );
    });

    it(`should refuse an availableHeight of ${size}, and say which argument it was`, () => {
      const thrown = refused(() => measureSubtree(tree(), 10, size));
      expect(thrown.code).toBe('SIGIL_LAYOUT_SIZE');
      expect(thrown.sentence).toContain(`availableHeight of ${size}`);
    });
  }

  it('should refuse what is not a number, without echoing it', () => {
    expect(refused(() => measureSubtree(tree(), '10' as never)).sentence).toContain(
      'availableWidth of type string'
    );
    expect(refused(() => measureSubtree(tree(), 10, null as never)).sentence).toContain(
      'availableHeight of type object'
    );
  });

  it('should take 0, which is a size, and a height left out or undefined', () => {
    expect(() => measureSubtree(tree(), 0)).not.toThrow();
    expect(() => measureSubtree(tree(), 10, 0)).not.toThrow();
    expect(measureSubtree(tree(), 10, undefined)).toEqual(measureSubtree(tree(), 10));
  });

  it('should refuse before it measures, so a tree is not touched', () => {
    let asked = 0;
    const leaf = text('a');
    const measure = leaf.measure as NonNullable<typeof leaf.measure>;
    leaf.measure = (...args) => ((asked += 1), measure(...args));
    const counted = box({}, leaf);
    measureSubtree(counted, 5);
    expect(asked).toBeGreaterThan(0);
    asked = 0;
    refused(() => measureSubtree(counted, -1));
    expect(asked).toBe(0);
  });
});

describe('layoutTree() is given a size (SIG-981)', () => {
  for (const size of bad) {
    it(`should refuse an opts.width of ${size}, and say which argument it was`, () => {
      const thrown = refused(() => layoutTree(tree(), { width: size }));
      expect(thrown.code).toBe('SIGIL_LAYOUT_SIZE');
      expect(thrown.sentence).toBe(
        `layoutTree() was given opts.width of ${size}: a size is a whole number of cells, 0 or more`
      );
    });

    it(`should refuse an opts.height of ${size}, and say which argument it was`, () => {
      const thrown = refused(() => layoutTree(tree(), { height: size, width: 10 }));
      expect(thrown.code).toBe('SIGIL_LAYOUT_SIZE');
      expect(thrown.sentence).toContain(`opts.height of ${size}`);
    });
  }

  it('should take 0, and a height left out or undefined', () => {
    expect(() => layoutTree(tree(), { width: 0 })).not.toThrow();
    expect(() => layoutTree(tree(), { height: 0, width: 10 })).not.toThrow();
    expect(layoutTree(tree(), { height: undefined, width: 10 }).box).toEqual(
      layoutTree(tree(), { width: 10 }).box
    );
  });
});
