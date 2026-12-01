/**
 * A Markdown viewer: a document in a scrolling pane that builds only the part in
 * sight.
 *
 * `markdownView()` draws a whole document, once, for a width it is told. A
 * long one is a lot of elements, and what they cost is the layout, which a
 * frame runs again over the whole tree whenever any text in it changes. This is
 * the scrolling pane that draws what is on screen: the document is read, taken
 * apart into pieces -- a block, or one item of a list -- and only the pieces in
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
import { untrack } from '../signals/index.js';
import { type MarkdownBlock, parseMarkdown } from './markdown-parse.js';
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
}

/** A piece of the document as the viewer holds it, with the height it is placed by. */
interface Unit {
  /** Which piece it is: its content, and which of an equal run it is. */
  readonly key: string;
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
 * Builds the viewer.
 *
 * @param props - The document, and what a `markdownView()` and a scroll box take.
 * @returns The scroll box, which takes the focus to scroll with the keys.
 */
export function MarkdownViewer(props: MarkdownViewerProps): Element {
  if (!('source' in props)) {
    throw new TypeError(`Expected a markdown viewer to have a source`);
  }
  const { props: hostProps, scrollbar, source, ...options } = props;
  const read = (): string | undefined =>
    typeof source === 'function' ? source() : typeof source === 'object' ? source.get() : source;

  /** The columns the layout gave the pieces, or 0 before it has. */
  let width = 0;
  let document: readonly MarkdownBlock[] = [];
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
      let head = 0;
      while (
        head < previous.length &&
        head < next.length &&
        previous[head]?.key === next[head]?.key
      ) {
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
      // and only where something is left around them: with nothing, it is another
      // document that happens to have as many pieces
      if (head + tail > 0 && previous.length - head - tail === next.length - head - tail) {
        for (let at = head; at < next.length - tail; at++) {
          const unit = next[at] as Unit;
          const was = previous[at] as Unit;
          if (!unit.measured && was.measured) {
            unit.rows = was.rows;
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
    const viewport = control.viewport;
    const view = (viewport.content ?? viewport.box)?.height ?? 0;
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
    const view = (control.viewport.content ?? control.viewport.box)?.height ?? 0;
    // at the end, and so to stay at the end: a jump there lands by the guesses, and
    // what is drawn there may be taller than its guess
    const atEnd = y > 0 && y >= (tops[units.length] ?? 0) - view;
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
      if ((tops[at] as number) < y) {
        shift += rows - unit.rows;
      }
      unit.rows = rows;
      unit.measured = true;
      known.set(unit.key, rows);
      moved = true;
    }
    if (!moved) {
      return false;
    }
    place();
    const to = atEnd ? Math.max(0, (tops[units.length] ?? 0) - view) : Math.max(0, y + shift);
    if (to !== y) {
      control.viewport.scrollTo(control.viewport.scroll?.x ?? 0, to);
    }
    sync();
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
    const anchor = units[at];
    const inner = y - (tops[at] ?? 0);
    const before = keep ? units : undefined;
    if (!keep) {
      known = new Map();
      built.clear();
    }
    units = unitsFor(before);
    place();

    if (control && anchor) {
      const found = units.findIndex((unit) => unit.key === anchor.key);
      // a piece that was edited has a new key, and is the piece at this position
      // as often as not: the view stays as far into it as it was, as far as it goes
      const index = found === -1 ? Math.min(at, units.length - 1) : found;
      const rows = units[index]?.rows ?? 1;
      const into = found === -1 ? Math.min(inner, Math.max(0, rows - 1)) : inner;
      const to = Math.max(0, (tops[index] ?? 0) + into);
      if (to !== y) {
        control.viewport.scrollTo(control.viewport.scroll?.x ?? 0, to);
      }
    }
    sync();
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
      // the same width and a new height is a new window
      return sync();
    },
    onScroll: (given) => {
      control = given;
      sync();
    },
    props: hostProps,
    scrollbar,
  });
  control = scrollControl(host);

  createEffect(() => {
    const text = read();
    untrack(() => {
      document = text === undefined ? [] : parseMarkdown(text);
      if (width > 0) {
        reflow(true);
      }
    });
  });

  return host;
}
