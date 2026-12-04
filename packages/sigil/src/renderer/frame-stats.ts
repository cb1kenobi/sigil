/**
 * What the last frame did, and the subtrees it is not allowed to count.
 *
 * `FrameStats` is the frame reporting on itself to the frame after it, and the
 * record is made of three things that belong together: the count of frames, the
 * set of subtrees `excludeFromStats()` named, and the one walk of the tree that
 * turns that set into `elements` and `changed`. It was the middle of `render()`
 * (SIG-788), reachable only through a renderer with a canvas behind it, so "an
 * excluded element's descendants are never reached" had no test that did not also
 * lay out and paint a tree to ask it.
 *
 * What it is **not** is the frame. The frame is what knows how long it took, what
 * the restyler re-resolved and whether it painted, and says so once it has
 * finished -- this takes those numbers and the root and writes the record. And it
 * does not decide _whether_ to gather: `gatherStats` is off by default for the
 * reason `FrameStats` records, and a frame that is not asked pays for nothing here
 * but a counter.
 *
 * ```js
 * const frameStats = createFrameStats({ canvasStats, clock, gather: true, root: () => root });
 * frameStats.record({ at, laidOut, painted, update, worked });
 * frameStats.current; // what that frame did
 * ```
 */

import type { CanvasStats } from '../canvas/index.js';
import type { Element } from '../element/index.js';
import type { StyleTarget, Update } from '../style/index.js';
import type { FrameStats } from './index.js';

/** What the renderer lends it. */
export interface FrameStatsContext {
  /** The canvas's own numbers, which describe its last `present()`. */
  canvasStats(): CanvasStats;
  /** The renderer's clock, which is the one `duration` is read from. */
  clock(): number;
  /** Whether every frame records what it did. */
  readonly gather: boolean;
  /** The tree the walk starts from. */
  root(): Element;
}

/** What a frame hands over when it has finished. */
export interface FrameRecord {
  /** When the frame ran, from the renderer's own clock. */
  at: number;
  /** Whether the layout ran. */
  laidOut: boolean;
  /** Whether anything was painted. */
  painted: boolean;
  /** What the settle reported. */
  update: Pick<Update, 'layout' | 'paint' | 'restyled'>;
  /** When the work began, after the observers. */
  worked: number;
}

/** The record of the last frame, and what it leaves out. */
export interface FrameStatsRecorder {
  /** Drops every excluded subtree, which is what a renderer going away does. */
  clear(): void;
  /** What the last completed frame did, when it was asked to gather. */
  readonly current: FrameStats | undefined;
  /** Leaves a subtree out of `elements` and `changed`; the return puts it back. */
  exclude(element: Element): () => void;
  /** Counts a finished frame, and records what it did when it was asked to. */
  record(frame: FrameRecord): void;
}

/**
 * Builds a recorder that has seen no frames.
 *
 * @param context - What the renderer lends it.
 * @returns The recorder.
 */
export function createFrameStats(context: FrameStatsContext): FrameStatsRecorder {
  let stats: FrameStats | undefined;
  let frames = 0;
  /** The subtrees `stats` leaves out, which is what keeps a pane off its own report. */
  const excluded = new Set<Element>();

  /**
   * Counts the tree and what moved in it, leaving out the excluded subtrees.
   *
   * One walk for both numbers rather than a walk for the count and an ancestor
   * test for the filter, because that would be two readers of "is this excluded"
   * and the day they disagree is the day a pane is half in its own report. Here
   * the question is asked once per element, at the top of the walk, and an
   * excluded element's descendants are simply never reached -- so the two answers
   * cannot come apart.
   *
   * Allocates nothing per element: the stack is reused rather than a set of
   * included elements being built, which is the difference between `O(elements)`
   * of work and `O(elements)` of garbage on a frame of a ten-thousand-row list.
   *
   * @param layout - What the settle marked for layout.
   * @param paint - What it marked for paint.
   * @returns How many elements the tree holds and how many of them moved.
   */
  function countTree(
    layout: ReadonlySet<StyleTarget>,
    paint: ReadonlySet<StyleTarget>
  ): { changed: number; elements: number } {
    let changed = 0;
    let elements = 0;
    const stack: Element[] = [context.root()];
    for (let element = stack.pop(); element !== undefined; element = stack.pop()) {
      if (excluded.has(element)) {
        continue;
      }
      elements++;
      if (paint.has(element) || layout.has(element)) {
        changed++;
      }
      for (const child of element.children) {
        stack.push(child);
      }
    }
    return { changed, elements };
  }

  return {
    clear() {
      excluded.clear();
    },

    get current() {
      return stats;
    },

    exclude(element: Element): () => void {
      excluded.add(element);
      return () => {
        excluded.delete(element);
      };
    },

    record({ at, laidOut, painted, update, worked }: FrameRecord): void {
      // what the frame did, if anybody asked. Recorded after the frame rather than
      // handed to the handlers at the top of it, because none of these numbers
      // existed when they ran: a frame reports on itself to the frame after it
      frames++;
      if (context.gather) {
        const counted = countTree(update.layout, update.paint);
        const canvas = context.canvasStats();
        stats = {
          at,
          // zero for a frame that painted nothing, rather than what the last one
          // that did cost: the canvas's numbers describe its last `present()`,
          // which for a frame that found nothing to paint is some earlier frame --
          // so reading them straight through would report every quiet frame as
          // having cost whatever the last busy one did
          bytes: painted ? canvas.bytes : 0,
          cells: painted ? canvas.cells : 0,
          changed: counted.changed,
          duration: context.clock() - worked,
          elements: counted.elements,
          frame: frames,
          laidOut,
          painted,
          resolved: update.restyled,
          styles: canvas.styles,
          sweeps: canvas.sweeps,
        };
      }
    },
  };
}
