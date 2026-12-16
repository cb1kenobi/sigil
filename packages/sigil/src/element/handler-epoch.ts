/**
 * How many times a layout hook was put on, or taken off, an element that had already been laid
 * out (SIG-771).
 *
 * An incremental layout does not walk the tree, so it cannot find an `onLayout` or an `onResize`
 * the way a whole layout does by passing over it. It remembers the ones the last whole layout
 * found, and this is what says that list is out of date: a hook assigned to an element **after**
 * it was laid out -- which a plain assignment can do, with nothing to mark and nothing to be heard
 * -- moves the count, and the next layout is a whole one that looks again. An element that has
 * never been laid out does not count: it is found the first time its parent's subtree is walked,
 * which is what attaching it marks.
 *
 * A module of its own rather than a field of `Element` because two places read it and neither
 * should reach through the other: the element writes it, and the arrange pass compares it.
 */

let epoch = 0;

/** Says a layout hook moved on an element that was already placed. */
export function handlersMoved(): void {
  epoch++;
}

/** What `handlersMoved()` has counted, for comparing against what a layout last saw. */
export function handlerEpoch(): number {
  return epoch;
}
