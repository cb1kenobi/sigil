/**
 * A Markdown viewer: a document in a scrolling pane that builds only the part in
 * sight.
 *
 * `markdownView()` draws a whole document, once, for a width it is told. A
 * long one is a lot of elements, and what they cost is the layout, which a
 * frame runs again over the whole tree whenever any text in it changes. This is
 * the scrolling pane that draws what is on screen: the document is read, taken
 * apart into pieces -- a block, one item of a list, or a run of rows or lines of a long
 * table or code block -- and only the pieces in
 * view are built.
 *
 * ```js
 * import { MarkdownViewer } from '@ttylabs/sigil/components/markdown-viewer';
 *
 * const view = MarkdownViewer({ source: readme, props: { 'flex-grow': 1 } });
 * ```
 *
 * It takes its width from the layout, as `DiffView` does, and draws each piece
 * exactly as `markdownView()` would have drawn it in the whole. `AGENTS.md` has
 * the reasons under "A Markdown viewer".
 */

import { box, type Element, type ElementPropsWithout } from '../element/index.js';
import { createEffect } from '../renderer/index.js';
import { State, untrack } from '../signals/index.js';
import { type MarkdownBlock, markdownParser } from './markdown-parse.js';
import {
  type Context,
  type MarkdownOptions,
  type MarkdownPart,
  markdownContext,
  markdownParts,
} from './markdown.js';
import { ScrollBox, scrollControl, type ScrollControl, spacer } from './scroll-box.js';

export interface MarkdownViewerProps extends Omit<MarkdownOptions, 'stream' | 'width'> {
  /** The host box's own props: the height it is given, a border, a class. */
  props?: ElementPropsWithout<'onKey' | 'onMouse'>;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /**
   * The Markdown to draw, or `undefined` for nothing.
   *
   * Anything with a `get()` -- a `State`, a `Computed` -- or a function is read
   * inside an effect, so the viewer reads the document again when it changes. It
   * keeps its place when it does: the piece at the top of the view stays at the
   * top, where it is still in the new document, and the heights it has measured
   * for the pieces that did not change are kept.
   */
  source: string | undefined | { get(): string | undefined } | (() => string | undefined);
  /**
   * Stay on the end of the document, the way `ScrollBox`'s `tail` does.
   *
   * While the reader is at the bottom, a document that grows keeps the bottom in
   * view: a streamed reply, a log written as Markdown. Scrolling up stops following,
   * so what is being read stays where it is while text arrives below it, and reaching
   * the end again resumes. `true` follows from the start. A `State` is whether the
   * viewer is following now: it is written as the reader scrolls, and writing `true`
   * goes to the end and follows while `false` stops.
   *
   * The end it follows is the document's, and not the end of what has been drawn:
   * see "A Markdown viewer" in `AGENTS.md`.
   */
  tail?: boolean | State<boolean>;
}

/** A piece of the document as the viewer holds it, with the height it is placed by. */
interface Unit {
  /** Which piece it is: its content, and which of an equal run it is. */
  readonly key: string;
  /**
   * Whether `rows` is an estimate from the text, which nothing has drawn or
   * measured: not so for a piece that took the height of the one it replaced.
   */
  guessed: boolean;
  /** Whether `rows` is the layout's rather than a guess. */
  measured: boolean;
  readonly part: MarkdownPart;
  /**
   * The rows it takes, not counting the gap after it: that is where it is in the
   * document and not what it is, so a piece appended after the last one does not
   * change what the last one measured.
   */
  rows: number;
}

/**
 * The index of the unit a row falls in: the last one that starts at or before it.
 *
 * @param tops - Where each unit starts, and the total after the last.
 * @param row - The row.
 * @returns A position in `0 .. units - 1`, or 0 where there are none.
 */
function unitAt(tops: readonly number[], row: number): number {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((tops[mid] as number) <= row) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return Math.max(0, low);
}

/**
 * How much of two runs of units is the same at each end.
 *
 * An edit replaces a run in the middle and leaves what is around it, so what the
 * two share at the start and at the end says where the edit was.
 *
 * @param previous - The units before.
 * @param next - The units after.
 * @returns How many units match from the start, and from the end past those.
 */
function shared(previous: readonly Unit[], next: readonly Unit[]): { head: number; tail: number } {
  let head = 0;
  while (head < previous.length && head < next.length && previous[head]?.key === next[head]?.key) {
    head++;
  }
  let tail = 0;
  while (
    tail < previous.length - head &&
    tail < next.length - head &&
    previous[previous.length - 1 - tail]?.key === next[next.length - 1 - tail]?.key
  ) {
    tail++;
  }
  return { head, tail };
}

/**
 * Builds the viewer.
 *
 * @param props - The document, and what a `markdownView()` and a scroll box take.
 * @returns The scroll box, which takes the focus to scroll with the keys.
 */
export function MarkdownViewer(props: MarkdownViewerProps): Element {
  if (!('source' in props)) {
    throw new TypeError(`Expected a markdown viewer to have a source`);
  }
  const { props: hostProps, scrollbar, source, tail, ...options } = props;
  if (tail !== undefined && typeof tail !== 'boolean' && !(tail instanceof State)) {
    throw new TypeError('Expected markdown viewer tail to be a boolean or a State');
  }
  /** Whether the viewer follows an end at all: a `tail` that is `false` is none. */
  const follows = tail !== undefined && tail !== false;
  const read = (): string | undefined =>
    typeof source === 'function' ? source() : typeof source === 'object' ? source.get() : source;

  /** The columns the layout gave the pieces, or 0 before it has. */
  let width = 0;
  let document: readonly MarkdownBlock[] = [];
  // a key reads the blocks it changed, and hands back the rest as they were
  const parse = markdownParser();
  let units: Unit[] = [];
  /** Where each unit starts, and the height of the whole after the last: one more than there are units. */
  let tops: number[] = [0];
  /** The heights the layout gave pieces, by key, at the width they were drawn at. */
  let known = new Map<string, number>();
  /** The pieces built now, each in the box that carries its gap. */
  const built = new Map<string, Element>();
  /** The units built now: from `shown.first` up to, not including, `shown.end`. */
  const shown = { end: 0, first: 0 };
  let control: ScrollControl | undefined;
  /**
   * Whether the view is to be at the end of the document, however the heights move.
   *
   * Set by an End key and by following, and cleared by the reader scrolling off the
   * end. The end is where the heights put it and they change as pieces are drawn, so
   * it is held as an intent and acted on after every layout, rather than as an offset
   * written once. Without `tail` it ends when the view is on the last piece and that
   * piece has been drawn: a jump to the end is made, and then it is over.
   */
  let pinned = tail === true || (tail instanceof State && untrack(() => tail.get()) === true);
  /**
   * Whether the reader has scrolled onto the end of a document that is following
   * and has not yet seen it drawn, so what is there may still be a guess: it is
   * the end, and following resumes, when a layout says so. It is the reader's and
   * nobody else's -- an app that wrote `false` to the `State` at the end is not
   * a reader who arrived there.
   */
  let arriving = false;
  /** Whether the offset is being written by the viewer rather than the reader. */
  let writing = false;

  const above = spacer();
  const below = spacer();
  const body = box(
    {
      class: 'sigil-markdown sigil-markdown-viewer',
      'flex-direction': 'column',
      'min-width': 0,
      // asked after every layout, because a piece's height is something only a
      // layout knows
      onLayout: () => measure(),
    },
    above,
    below
  );

  /** The units for the document at this width, taking heights from what is known. */
  const unitsFor = (previous: readonly Unit[] | undefined): Unit[] => {
    const ctx: Context = markdownContext(options, width, true);
    const seen = new Map<string, number>();
    const next = markdownParts(document, ctx).map((part): Unit => {
      const count = seen.get(part.key) ?? 0;
      seen.set(part.key, count + 1);
      // two pieces that are equal are still two, and each is measured on its own
      const key = count === 0 ? part.key : `${part.key}#${count}`;
      const rows = known.get(key);
      return {
        guessed: rows === undefined,
        key,
        measured: rows !== undefined,
        part,
        rows: rows ?? part.estimate,
      };
    });

    // An edit changes a run of pieces in the middle and leaves what is around it,
    // so the pieces it replaced take the heights of the ones they replaced: a
    // character typed into a paragraph moves what is below it by nothing, and a
    // guess in its place would move every piece under it
    if (previous) {
      const { head, tail } = shared(previous, next);
      // and only where something is left around them: with nothing it is another
      // document that happens to have as many pieces -- unless it is one piece
      // long, where there is nothing else for the old height to be stale about
      if (
        (head + tail > 0 || next.length === 1) &&
        previous.length - head - tail === next.length - head - tail
      ) {
        for (let at = head; at < next.length - tail; at++) {
          const unit = next[at] as Unit;
          const was = previous[at] as Unit;
          if (unit.guessed) {
            unit.rows = was.rows;
            unit.guessed = was.guessed;
          }
        }
      }
    }

    known = new Map(next.filter((unit) => unit.measured).map((unit) => [unit.key, unit.rows]));
    return next;
  };

  /** The blank rows after the unit at a position: none after the last. */
  const gapAfter = (at: number): number =>
    at === units.length - 1 ? 0 : (units[at] as Unit).part.gap;

  /** Where each unit starts, after a height moved. */
  const place = (): void => {
    tops = [0];
    let top = 0;
    for (const [at, unit] of units.entries()) {
      top += unit.rows + gapAfter(at);
      tops.push(top);
    }
  };

  const offset = (): number => Math.max(0, control?.viewport.scroll?.y ?? 0);

  /** The rows the view shows. */
  const viewHeight = (): number => {
    const viewport = control?.viewport;
    return (viewport?.content ?? viewport?.box)?.height ?? 0;
  };

  /** The offset that shows the end of the document, by the heights it has now. */
  const endOffset = (): number => Math.max(0, (tops[units.length] ?? 0) - viewHeight());

  /**
   * Whether every piece in view has been drawn, so the heights there are the
   * layout's. At the end of the document with that true, the view is the last rows
   * of it and not a guess at where they are: what stops a jump, and what following
   * resumes on.
   */
  const viewMeasured = (): boolean => {
    for (let at = shown.first; at < Math.min(shown.end, units.length); at++) {
      if (!(units[at] as Unit).measured) {
        return false;
      }
    }
    return true;
  };

  /** Moves the offset as the viewer's own doing, which is not the reader leaving the end. */
  const moveTo = (y: number): void => {
    if (!control) {
      return;
    }
    const was = writing;
    writing = true;
    try {
      control.viewport.scrollTo(control.viewport.scroll?.x ?? 0, y);
    } finally {
      writing = was;
    }
  };

  /** Records whether the view is following the end, and tells the `State` that says. */
  const pin = (on: boolean): void => {
    pinned = on;
    arriving = false;
    if (tail instanceof State && untrack(() => tail.get()) !== on) {
      tail.set(on);
    }
  };

  /**
   * Puts the view on the end of the document where it is pinned and is not there.
   *
   * Asked after everything that moves a height or the document, which is where the
   * end goes. A jump to the end lands by the heights of the pieces it has not drawn,
   * which are guesses, and draws the last ones; this is what is asked once they are,
   * and it goes on until the offset is where the end is. Only an intent to be at the
   * end does this, and never an offset that happens to be at the guessed one: a Page
   * Down the scroll box clamped there has not asked to be moved past the rows between
   * it and the end.
   *
   * @returns Whether it moved the offset, which asks for another layout.
   */
  const settle = (): boolean => {
    if (!control || width <= 0 || viewHeight() <= 0) {
      return false;
    }
    if (!pinned) {
      // a reader who came back to the end of a document that changed while they
      // were away is at it only once it has been drawn, which is after the scroll
      // that brought them: so this is asked after a layout and not only by one
      if (!arriving || !viewMeasured()) {
        return false;
      }
      // drawn, and the guess was short: the reader is not at the end
      if (offset() < endOffset()) {
        arriving = false;
        return false;
      }
      pin(true);
    }
    const to = endOffset();
    if (offset() !== to) {
      moveTo(to);
      sync();
      return true;
    }
    // there, and what is there is what the layout gave: a jump is over. Following
    // is not
    if (!follows && viewMeasured()) {
      pin(false);
    }
    return false;
  };

  /**
   * Brings the built pieces to the ones in view, and the two spacers to what is
   * not built: what `ScrollBox`'s `rows` does for rows of one height, for pieces
   * of the heights they have.
   *
   * @returns Whether anything changed.
   */
  const sync = (): boolean => {
    if (width <= 0 || !control) {
      return false;
    }
    const view = viewHeight();
    const count = units.length;
    const y = offset();
    let first = 0;
    let end = 0;
    if (count > 0 && view > 0) {
      first = unitAt(tops, y);
      end = first + 1;
      while (end < count && (tops[end] as number) < y + view) {
        end++;
      }
    }

    shown.first = first;
    shown.end = end;
    const want: Element[] = [above];
    for (let at = first; at < end; at++) {
      const unit = units[at] as Unit;
      let held = built.get(unit.key);
      if (!held) {
        held = box(
          {
            class: unit.part.list ? `sigil-markdown-unit ${unit.part.list}` : 'sigil-markdown-unit',
            'flex-direction': 'column',
          },
          unit.part.build()
        );
        built.set(unit.key, held);
      }
      held.setProp('padding-bottom', gapAfter(at));
      want.push(held);
    }
    want.push(below);

    above.setProp('height', tops[first] ?? 0);
    below.setProp('height', Math.max(0, (tops[count] ?? 0) - (tops[end] ?? 0)));

    const keep = new Set(want);
    let changed = false;
    for (const [key, held] of built) {
      if (!keep.has(held)) {
        built.delete(key);
      }
    }
    // backwards, so that removing at `i` cannot move anything still to be looked at
    for (let i = body.children.length - 1; i >= 0; i--) {
      const child = body.children[i];
      if (child && !keep.has(child)) {
        body.removeChild(child);
        changed = true;
      }
    }
    for (const [i, wanted] of want.entries()) {
      if (body.children[i] !== wanted) {
        body.insertBefore(wanted, body.children[i]);
        changed = true;
      }
    }
    return changed;
  };

  /**
   * Reads the heights the layout gave the built pieces, which are the heights
   * they have: the guesses are only what a piece is held to until it is drawn.
   *
   * What a piece that starts above the top of the view changes is a change to
   * everything below it, which is where the reader is looking, so the offset moves
   * by the same amount -- the reader stays on what they were reading rather than
   * the view sliding out from under it. That is the case of scrolling up into a
   * piece that has not been drawn, and of nothing else: a piece below the top
   * moves what is below it, which was not on screen.
   *
   * @returns Whether a height moved, which asks for another layout.
   */
  const measure = (): boolean => {
    if (!control) {
      return false;
    }
    const y = offset();
    let shift = 0;
    let moved = false;
    for (let at = shown.first; at < Math.min(shown.end, units.length); at++) {
      const unit = units[at] as Unit;
      const height = built.get(unit.key)?.box?.height;
      if (height === undefined) {
        continue;
      }
      const rows = height - gapAfter(at);
      if (unit.measured && unit.rows === rows) {
        continue;
      }
      // a piece above the view that nobody has seen, or all of one that is, moves
      // what is below it. A piece that reaches into the view and has been drawn
      // before -- one being typed in -- changes at its far end, which is not the
      // reader's to be moved by
      const top = tops[at] as number;
      if (top + unit.rows <= y || (top < y && unit.guessed)) {
        shift += rows - unit.rows;
      }
      unit.guessed = false;
      unit.rows = rows;
      unit.measured = true;
      known.set(unit.key, rows);
      moved = true;
    }
    if (!moved) {
      return settle();
    }
    place();
    // pinned, the end is where the offset goes, and `settle()` says where that is
    const to = Math.max(0, y + shift);
    if (to !== y && !pinned) {
      moveTo(to);
    }
    sync();
    settle();
    return true;
  };

  /**
   * Builds the units again for the document and the width there are, and puts the
   * view back on what it was showing.
   *
   * @param keep - Whether the width is the same as before, so that what was
   *   measured and what was built still holds.
   */
  const reflow = (keep: boolean): void => {
    const y = offset();
    const at = unitAt(tops, y);
    const inner = y - (tops[at] ?? 0);
    const before = units;
    if (!keep) {
      known = new Map();
      built.clear();
    }
    units = unitsFor(keep ? before : undefined);
    place();

    if (control && before.length > 0) {
      // where the piece that was at the top is now, by what an edit left of the
      // document and not by its content, which an edit changes and a repeated
      // piece shares: before the edit it is where it was, after it it is as far
      // from the end as it was, and inside it it is the piece at that position,
      // which is the one that was typed in
      const { head, tail } = shared(before, units);
      const index = Math.max(
        0,
        Math.min(
          units.length - 1,
          at < head
            ? at
            : at >= before.length - tail
              ? at + units.length - before.length
              : Math.min(at, units.length - tail - 1)
        )
      );
      const rows = units[index]?.rows ?? 1;
      const to = Math.max(0, (tops[index] ?? 0) + Math.min(inner, Math.max(0, rows - 1)));
      if (to !== y) {
        moveTo(to);
      }
    }
    sync();
    settle();
  };

  const host = ScrollBox({
    children: () => body,
    onResize: (given) => {
      control = given;
      const next = given.viewport.content?.width ?? given.viewport.box?.width ?? 0;
      if (next <= 0) {
        return false;
      }
      if (next !== width) {
        // the pieces are laid out for a width, and a new one is a new document
        width = next;
        reflow(false);
        return true;
      }
      // the same width and a new height is a new window, and a new end
      const changed = sync();
      return settle() || changed;
    },
    onScroll: (given) => {
      control = given;
      sync();
      // the reader scrolling off the end stops it, and scrolling onto it -- where
      // what is there is as drawn, and not a guess at where it is -- starts it
      // again, or does once `settle()` finds it so after the layout. The viewer's
      // own moves are neither
      if (!writing && width > 0 && viewHeight() > 0) {
        if (pinned) {
          if (offset() < endOffset()) {
            pin(false);
          }
        } else if (follows) {
          arriving = offset() >= endOffset();
          if (arriving && viewMeasured()) {
            arriving = false;
            pin(true);
          }
        }
      }
    },
    props: hostProps,
    scrollbar,
  });
  control = scrollControl(host);

  // An End key is an intent to be at the end, which the offset it writes is not: it
  // is the end by the heights there are, and the Page Down that was clamped there
  // writes the same one. So it is the one key the viewer hears about, which it asks
  // the scroll box to answer and then holds the view to
  const scrollKeys = host.onKey;
  if (scrollKeys) {
    host.onKey = (event): void => {
      if (event.key.name !== 'end') {
        scrollKeys(event);
        return;
      }
      pin(true);
      const was = writing;
      writing = true;
      try {
        scrollKeys(event);
      } finally {
        writing = was;
      }
      settle();
    };
  }

  if (tail instanceof State) {
    // an app writing `true` goes to the end, and `false` is the reader's to be
    // where they are
    createEffect(() => {
      const on = tail.get() === true;
      untrack(() => {
        if (on !== pinned) {
          pinned = on;
          arriving = false;
          settle();
        }
      });
    });
  }

  createEffect(() => {
    const text = read();
    untrack(() => {
      document = text === undefined ? [] : parse(text);
      if (width > 0) {
        reflow(true);
      }
    });
  });

  return host;
}
