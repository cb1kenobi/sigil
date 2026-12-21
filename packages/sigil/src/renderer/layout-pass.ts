/**
 * The frame's layout: what size the canvas is to be, and the arrange that follows.
 *
 * An inline canvas of the renderer's own with no height named follows what it
 * draws, so laying out is not one call: the content is measured to decide how big
 * the canvas is, the canvas is resized, the tree is arranged, and where the
 * arrange reached further than the measure said it is arranged again. It was the
 * middle of `render()` (SIG-788), reachable only through a renderer, so "an
 * auto-height canvas is as tall as what was arranged, not what was measured" had
 * no test that did not also build a terminal and a restyler.
 *
 * It also owns the set of elements a layout gave a size nobody has been told
 * about (`resized`), because it is cleared where the collection begins -- here --
 * and the frame reads it after, through `settleResized()`.
 *
 * What it is **not** is the frame's decision to lay out. Whether anything moved
 * is the settle's; this is handed the root and the canvas and does what a layout
 * is.
 *
 * ```js
 * const pass = createLayoutPass({ autoHeight: true, autoWidth: false, backend, root: () => root, terminal });
 * pass.layoutInto(); // sizes the canvas to its content, then arranges
 * ```
 */

import type { CanvasBackend } from '../canvas/index.js';
import type { Element, Placed } from '../element/index.js';
import {
  Arrangement,
  arrangeChanged,
  arrangedAt,
  arrangedExtent,
  measureArranged,
} from '../element/paint.js';
import { type LayoutResult, type Measurement, measureSubtree } from '../layout/index.js';
import type { Terminal } from '../terminal/index.js';

/** What the renderer lends it. */
export interface LayoutPassContext {
  /** Whether the canvas is the renderer's own and follows the content's height. */
  readonly autoHeight: boolean;
  /** Whether the canvas is the renderer's own and follows the content's width. */
  readonly autoWidth: boolean;
  /** The canvas the tree is arranged into, and which this resizes. */
  readonly backend: Pick<CanvasBackend, 'height' | 'resize' | 'width'>;
  /** The tree to arrange, which does not exist yet when this is built. */
  root(): Element;
  /** The screen, which is the most an auto-sized canvas may have. */
  readonly terminal: Pick<Terminal, 'height' | 'width'>;
}

/** The layout, and what it left unannounced. */
export interface LayoutPass {
  /**
   * Sizes the canvas where it follows its content, then arranges the tree into it.
   *
   * @param changes - Each element whose layout changed since the last call, and whether it was its
   *   own style rather than what is inside it (SIG-771). Given them, a canvas that is not the
   *   content's size lays out only what they reached; left out, or for a canvas that follows its
   *   content, the whole tree.
   */
  layoutInto(changes?: ReadonlyMap<Element, boolean>): void;
  /**
   * What the last `layoutInto()` gave a size nothing has been told about.
   *
   * Lives across frames rather than per call because it is cleared where the
   * collection begins -- at the top of `layoutInto()`, which is the layout and
   * lays out twice for an auto-height canvas: clearing between those two would
   * lose the first one's answer to the second one agreeing with it.
   */
  readonly resized: Set<Element>;
  /**
   * The viewports a layout has moved on screen since this was last emptied, and where each was.
   *
   * Emptied by the **reader**, unlike `resized`, and for the reason `resized` is not: the place
   * kept is the one the last layout left, which is what the last paint drew, so a frame that
   * lays out twice must not lose the first pass's answer. The renderer judges it against the
   * selection after the layout and clears it (SIG-897).
   */
  readonly shifted: Map<Element, Placed>;
}

/**
 * Builds a layout pass that has announced nothing.
 *
 * @param context - What the renderer lends it.
 * @returns The pass.
 */
export function createLayoutPass(context: LayoutPassContext): LayoutPass {
  const { autoHeight, autoWidth, backend, terminal } = context;
  const resized = new Set<Element>();
  const shifted = new Map<Element, Placed>();
  const arrangement = new Arrangement();
  // whether the last layout had to change the canvas's size, which is when the next is not
  // laid out from what it kept: it was about to be laid out again at another size (SIG-1344)
  let resizing = false;
  const canvasSize = (): { height: number; width: number } => ({
    height: backend.height,
    width: backend.width,
  });

  function layoutInto(changes?: ReadonlyMap<Element, boolean>): void {
    const root = context.root();
    resized.clear();
    if (!autoHeight && !autoWidth) {
      arrangeChanged(
        arrangement,
        root,
        { height: backend.height, width: backend.width },
        resized,
        shifted,
        changes
      );
      return;
    }

    // measured rather than laid out and read back, which was the first answer and
    // was wrong in the way that matters: a root with no declared height fills
    // whatever it is given, so `box.height` after a pass at the screen's height
    // is the screen's height -- two rows of content reserved twenty-three rows
    // of terminal. `measureSubtree()` is what a node would ask for if it could
    // have whatever it wanted, which is the question being asked here
    // what a measure reports is rounded up to a whole cell before it is a size: a `raw` measure is the
    // app's own and may answer half a row, which a canvas cannot have and `layoutTree()` refuses (SIG-981)
    const room = Math.max(1, terminal.height);
    // a canvas that follows its content is measured at the screen, since that is
    // the most it may have; one whose width is settled is measured at that
    const offered = autoWidth ? Math.max(1, terminal.width) : backend.width;

    // The canvas as it is, laid out first where what the last layout kept can say what changed
    // (SIG-1344). The measure below is then asked of the measurements that layout left, which
    // are the ones a change did not reach and the ones it asked again, and not of the whole tree
    // from nothing -- which is what laying out first is for. Only where the canvas has the size
    // that layout was made at and did not change size last time: a layout at a size that is
    // about to change is thrown away, and a canvas that follows content that grows every frame
    // would pay for one each.
    let result: LayoutResult | undefined;
    let measured: Measurement;
    if (changes && !resizing && arrangedAt(arrangement, root, canvasSize())) {
      result = arrangeChanged(arrangement, root, canvasSize(), resized, shifted, changes).result;
      measured = measureArranged(arrangement, root, offered);
    } else {
      measured = measureSubtree(root, offered);
    }
    const width = autoWidth
      ? Math.min(offered, Math.max(1, Math.ceil(measured.width)))
      : backend.width;

    // and the height is asked again at the width the canvas is about to be,
    // because the two are not independent: content that fits in eighty columns
    // and is measured there wraps differently at the forty it came out as, and
    // the height of a wrap that never happens is the wrong number of rows to
    // reserve. One measure where the width did not move, since then the answer
    // above already is the answer
    const content =
      width === offered
        ? measured
        : result
          ? measureArranged(arrangement, root, width)
          : measureSubtree(root, width);
    const height = autoHeight
      ? Math.min(room, Math.max(1, Math.ceil(content.height)))
      : backend.height;

    // a layout made at the size the canvas already is stands; anything else is made again at
    // the size it is to be
    resizing = false;
    if (width !== backend.width || height !== backend.height) {
      backend.resize(width, height);
      resizing = true;
      result = undefined;
    }
    result ??= arrangeChanged(arrangement, root, canvasSize(), resized, shifted, undefined).result;

    // and laid out again where it reached further than it measured, which is the
    // same second pass `renderToString()` takes and for the same reason: a row
    // whose children flex is measured with each child offered the whole content
    // box and placed with each given a share, so a question that wraps to two
    // lines in the share it gets was one line in the room it was offered -- and
    // the canvas reserved one row, with the second line clipped off the bottom
    if (autoHeight) {
      const used = Math.min(room, Math.max(1, Math.ceil(arrangedExtent(result).height)));
      if (used > backend.height) {
        backend.resize(backend.width, used);
        resizing = true;
        arrangeChanged(arrangement, root, canvasSize(), resized, shifted, undefined);
      }
    }
  }

  return { layoutInto, resized, shifted };
}

/**
 * What a frame was told changed, in the form a layout is asked for (SIG-771).
 *
 * The three things that make a frame lay out are the three sets here, and an element is in the
 * map once however many of them name it. **Its own style** is the stronger claim -- its parent
 * reads that directly and has to be placed again -- so an element the restyler or the animator
 * names is marked so even where the tree also says its content changed.
 *
 * @param marks - What the tree recorded: a text edited or a `raw` measured again, and a parent
 *   whose children changed.
 * @param styled - The elements the restyler gave a different layout property.
 * @param animated - The elements an animation moved the geometry of.
 * @returns Each changed element, and whether it was its own style.
 */
export function layoutChanges(
  marks: { readonly children: ReadonlySet<Element>; readonly layout: ReadonlySet<Element> },
  styled: ReadonlySet<unknown>,
  animated: ReadonlySet<unknown>
): Map<Element, boolean> {
  const changes = new Map<Element, boolean>();
  for (const element of marks.layout) {
    changes.set(element, false);
  }
  for (const element of marks.children) {
    changes.set(element, false);
  }
  for (const element of styled as ReadonlySet<Element>) {
    changes.set(element, true);
  }
  for (const element of animated as ReadonlySet<Element>) {
    changes.set(element, true);
  }
  return changes;
}
