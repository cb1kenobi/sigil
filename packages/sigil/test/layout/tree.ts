import type { LayoutNode } from '../../src/layout/index.js';
import type { Declarations } from '../../src/style/declare.js';
import type { Style } from '../../src/style/index.js';
import type { Spec } from './random.js';

/**
 * Building a `LayoutNode` tree, from whichever copy of the engine's own pieces it
 * is handed.
 *
 * `box()`, `text()` and `build()` are what a layout test and the fuzzer write
 * trees with, and `helpers.ts` binds them to this checkout's `src/`. They are a
 * factory over `declare()`, `stringWidth()` and `wrap()` because
 * `scripts/layout-measure.mjs` lays the same trees out with **another checkout's**
 * `dist/`, and a second copy of how a text measures there is how the two sides of
 * a comparison come to measure differently. It has only type imports, so that
 * node can read it as it is -- see `measure.ts`.
 */

/** The three functions a tree's construction reads from the engine. */
export interface Pieces {
  declare(declarations: Declarations): Style;
  stringWidth(text: string): number;
  wrap(text: string, options: { width: number }): string;
}

/** What `builders()` makes. */
export interface Builders {
  /** A tree as plain data, built into the nodes the engine takes. */
  build(spec: Spec): LayoutNode;
  /** Builds a node from declarations, so a test reads like a stylesheet. */
  box(declarations: Declarations, ...children: LayoutNode[]): LayoutNode;
  /**
   * A text node that measures the way the real one will: through `stringWidth()`
   * for the width and `wrap()` for the height.
   */
  text(content: string, declarations?: Declarations): LayoutNode;
}

/**
 * The tree builders over a set of engine pieces.
 *
 * @param pieces - The engine's `declare()`, `stringWidth()` and `wrap()`.
 * @returns `box()`, `text()` and `build()`.
 */
export function builders(pieces: Pieces): Builders {
  const { declare, stringWidth, wrap } = pieces;

  const box: Builders['box'] = (declarations, ...children) => ({
    children,
    style: declare(declarations),
  });

  const text: Builders['text'] = (content, declarations = {}) => {
    const style: Style = declare(declarations);
    return {
      measure(availableWidth: number) {
        const longestWord = Math.max(
          0,
          ...content
            .split(/\s+/)
            .filter(Boolean)
            .map((word) => stringWidth(word))
        );

        if (style.whiteSpace === 'nowrap' || availableWidth <= 0) {
          return { height: 1, minHeight: 1, minWidth: longestWord, width: stringWidth(content) };
        }

        const wrapped = wrap(content, { width: availableWidth });
        const lines = wrapped.split('\n');
        return {
          height: lines.length,
          // text is as short as it can be at the width it was given: wrapping
          // it narrower makes it taller, not shorter
          minHeight: lines.length,
          minWidth: longestWord,
          width: Math.max(0, ...lines.map((line) => stringWidth(line))),
        };
      },
      style,
    };
  };

  const build = (spec: Spec): LayoutNode => {
    if (spec.text !== undefined) {
      return text(spec.text, spec.declarations);
    }
    return box(spec.declarations, ...spec.children.map(build));
  };

  return { box, build, text };
}
