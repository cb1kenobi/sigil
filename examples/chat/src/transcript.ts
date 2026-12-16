/**
 * The transcript, built only where it is in view (SIG-857).
 *
 * A reply is about a hundred elements once its Markdown is drawn, so a conversation of
 * three hundred of them is thirty thousand, and the frame that shows the next piece of the
 * reply on the end of it laid out the whole of that: a piece took over 16.7 ms, a frame at 60 a
 * second, about half the time at three hundred replies and up to 150 ms (see the chat entry in
 * `examples/AGENTS.md`). So the transcript builds the messages in
 * view and a page either side of them, and puts two spacers where the rest are, which is
 * what `ScrollBox`'s `rows` does for rows of one height. A bubble is not one height, and
 * `rows` holds a **fixed** one on purpose, so the heights here are the layout's: a message
 * is measured the first time it is built and its height is kept, and until then it is
 * estimated from its text.
 *
 * Both roots place {@link Messages}, which is the whole of the markup this adds, and
 * `chat.ts` builds the {@link Transcript} that decides what is in it.
 */

import { bubbleRoom } from './body.ts';
import type { Message } from './chat.ts';
import { MESSAGE_GAP } from './common.ts';
import type { ScrollControl } from '@ttylabs/sigil/components';
import { box, type Element } from '@ttylabs/sigil/element';
import { createEffect, For, onCleanup } from '@ttylabs/sigil/renderer';
import { State, untrack } from '@ttylabs/sigil/signals';

/** The messages built, and the rows that stand in for the ones that are not. */
export interface TranscriptView {
  /** The rows the messages after the last one built take. */
  readonly below: number;
  /** One past the last message built. */
  readonly end: number;
  /** The first message built. */
  readonly first: number;
  /** The messages built, in order. */
  readonly shown: readonly Message[];
  /** The rows the messages before the first one built take. */
  readonly above: number;
}

/** What the window is told by the chat and by the layout. */
export interface Transcript {
  /** Which messages are built. Read in an effect: it is a `State`. */
  readonly view: State<TranscriptView>;
  /** The scroll box's own `onScroll`, which is where the window moves. */
  onScroll(control: ScrollControl): void;
  /**
   * The scroll box's own `onResize`, after the chat has taken the width.
   *
   * @param control - The scroll box.
   * @param width - The columns the content has, which the heights depend on.
   * @returns Whether the width changed, which is what lays the tree out again.
   */
  onResize(control: ScrollControl, width: number): boolean;
  /**
   * Reads the heights the layout gave the messages that are built.
   *
   * @param built - The element of each message that is built, by its `id`.
   * @param spacers - The rows the layout gave the two spacers, which say whether it
   *   was a layout of the window as it is now.
   * @returns Whether a height moved, which asks for another layout.
   */
  measure(
    built: ReadonlyMap<number, Element>,
    spacers: { readonly above: number; readonly below: number }
  ): boolean;
}

/** What the window is made of. */
export interface TranscriptOptions {
  /** The columns the transcript has until the layout says, and the rows its view has. */
  readonly fallback: { readonly columns: number; readonly rows: number };
  /** Whether the transcript follows its end: the reader has not scrolled up. */
  readonly following: State<boolean>;
  readonly messages: State<readonly Message[]>;
}

/** The index of the message a row falls in: the last one that starts at or before it. */
export function messageAt(tops: readonly number[], row: number): number {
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
 * Where each message starts, and the height of all of them after the last.
 *
 * @param heights - What each message takes, its gap included.
 * @returns One more than there are messages.
 */
export function placeMessages(heights: readonly number[]): number[] {
  const tops = [0];
  let top = 0;
  for (const rows of heights) {
    top += rows;
    tops.push(top);
  }
  return tops;
}

/**
 * Which messages a view shows, with a page of them on either side.
 *
 * A page each way, so that scrolling by a page or a wheel notch lands on messages that
 * are built already and the window moves after it, not before. The two ends are what
 * `ScrollBox` does for rows, and the page is this one's own: a message is not a row, and
 * one taller than the view is built whole.
 *
 * @param tops - What {@link placeMessages} returned.
 * @param offset - The row at the top of the view.
 * @param view - How many rows the view has.
 * @returns The first message, and one past the last.
 */
export function windowMessages(
  tops: readonly number[],
  offset: number,
  view: number
): { end: number; first: number } {
  const count = tops.length - 1;
  if (count <= 0) {
    return { end: 0, first: 0 };
  }
  const first = messageAt(tops, Math.max(0, offset - view));
  let end = first + 1;
  while (end < count && (tops[end] as number) < offset + view * 2) {
    end++;
  }
  return { end, first };
}

/** How many rows a line takes at a width: at least one, and a word is not broken here. */
function wrapped(line: string, width: number): number {
  return Math.max(1, Math.ceil(line.length / Math.max(1, width)));
}

/**
 * How many rows a message will take, from its text, for one nothing has drawn.
 *
 * The lines of the source at the width they are drawn at, and the chrome round them: a
 * label, and a bubble's two borders. Markdown draws a paragraph break as one blank row
 * and a code fence as one border, which is what the source holds, so the source is a
 * fair guess -- and only a guess, which the layout replaces the first time the message is
 * built. A table is a little taller than its source and a list is not.
 *
 * @param message - The message.
 * @param columns - The transcript's width.
 * @returns Rows, the gap after the message included.
 */
export function estimateRows(message: Message, columns: number): number {
  if (message.kind === 'note') {
    return (
      message.text.split('\n').reduce((sum, line) => sum + wrapped(line, columns - 2), 0) +
      MESSAGE_GAP
    );
  }
  const room = bubbleRoom(columns);
  const text = message.kind === 'user' ? message.text : untrack(() => message.text.get());
  const body =
    message.kind === 'assistant' && text === ''
      ? 1
      : text.split('\n').reduce((sum, line) => sum + wrapped(line, room), 0);
  // the label above, and the border either side
  return body + 3 + MESSAGE_GAP;
}

/**
 * Decides which messages are built, and keeps what the layout measured of them.
 *
 * @param options - The messages, and whether they are followed.
 * @returns What the roots and the scroll box ask.
 */
export function createTranscript(options: TranscriptOptions): Transcript {
  const { fallback, following, messages } = options;
  /** What the layout gave each message that has been built, by `id`, at `width`. */
  let known = new Map<number, number>();
  let columns = fallback.columns;
  /** What an unbuilt reply's text cost to estimate, by `id`, so a long one is not read every time. */
  const guessed = new Map<number, { length: number; rows: number }>();
  let control: ScrollControl | undefined;
  let tops: number[] = [0];
  /** Where each message is in the list, by `id`. */
  let positions = new Map<number, number>();
  /**
   * The message the reader was on when the width changed, and how far into it, until the
   * layout has the heights to put the view back on it.
   */
  let anchor: { id: number; inner: number } | undefined;

  const rowsOf = (message: Message): number => {
    const measured = known.get(message.id);
    if (measured !== undefined) {
      return measured;
    }
    const length = message.kind === 'assistant' ? untrack(() => message.text.get().length) : -1;
    const held = guessed.get(message.id);
    if (held && held.length === length) {
      return held.rows;
    }
    const rows = estimateRows(message, columns);
    guessed.set(message.id, { length, rows });
    return rows;
  };

  const offset = (): number => Math.max(0, control?.viewport.scroll?.y ?? 0);

  const viewHeight = (): number => {
    const viewport = control?.viewport;
    const height = (viewport?.content ?? viewport?.box)?.height ?? 0;
    return height > 0 ? height : fallback.rows;
  };

  const place = (list: readonly Message[]): void => {
    tops = placeMessages(list.map(rowsOf));
    positions = new Map(list.map((message, at) => [message.id, at]));
  };

  const view = new State<TranscriptView>({
    above: 0,
    below: 0,
    end: 0,
    first: 0,
    shown: [],
  });

  /** Brings the window to the offset, the view and the messages there are. */
  const sync = (): void => {
    const list = untrack(() => messages.get());
    place(list);
    const { end, first } = windowMessages(tops, offset(), viewHeight());
    const shown = list.slice(first, end);
    const total = tops[list.length] ?? 0;
    const above = tops[first] ?? 0;
    const below = Math.max(0, total - (tops[end] ?? 0));
    const was = untrack(() => view.get());
    if (
      was.above === above &&
      was.below === below &&
      was.shown.length === shown.length &&
      was.shown.every((message, at) => message === shown[at])
    ) {
      return;
    }
    view.set({ above, below, end, first, shown });
  };

  createEffect(() => {
    const list = messages.get();
    untrack(() => {
      // what was cleared is not coming back, and a long conversation should not keep
      // a height for every message it ever held
      const ids = new Set(list.map((message) => message.id));
      for (const id of known.keys()) {
        if (!ids.has(id)) {
          known.delete(id);
        }
      }
      for (const id of guessed.keys()) {
        if (!ids.has(id)) {
          guessed.delete(id);
        }
      }
      sync();
    });
  });

  return {
    measure(built, spacers): boolean {
      const list = untrack(() => messages.get());
      const y = offset();
      // anchored where the reader is: a message wholly above the top of the view that
      // turns out another height moves everything under it, which is where they are
      // reading, so the offset moves by the same rows. The end is the scroll box's to
      // follow, and the message being typed is below the top of the view
      const anchored = !untrack(() => following.get());
      let shift = 0;
      let moved = false;
      // in the order they are in, because where a message is in the layout is where the list
      // puts it plus what the ones before it turned out to be, and those are read first
      const here = [...built]
        .flatMap(([id, element]) => {
          const at = positions.get(id);
          const message = at === undefined ? undefined : list[at];
          return at === undefined || message === undefined ? [] : [{ at, element, message }];
        })
        .sort((a, b) => a.at - b.at);
      for (const { at, element, message } of here) {
        const height = element.box?.height;
        if (height === undefined) {
          continue;
        }
        const rows = height + MESSAGE_GAP;
        const was = rowsOf(message);
        if (known.get(message.id) === rows) {
          continue;
        }
        if (anchored && (tops[at] ?? 0) + was <= y) {
          shift += rows - was;
        }
        known.set(message.id, rows);
        moved = true;
      }
      if (moved) {
        place(list);
        if (shift !== 0 && control) {
          control.viewport.scrollTo(control.viewport.scroll?.x ?? 0, Math.max(0, y + shift));
        }
        sync();
      }
      // a width that changed has made every height another, and the view goes back to the
      // message it was on once the layout is of the window as it stands: an offset written
      // against a content that is still the old one is clamped to the old end, which for a
      // long conversation is the end, and that is following again
      const now = untrack(() => view.get());
      if (anchor && control && spacers.above === now.above && spacers.below === now.below) {
        const at = list.findIndex((message) => message.id === anchor?.id);
        const to =
          at < 0
            ? offset()
            : (tops[at] ?? 0) +
              Math.min(anchor.inner, Math.max(0, rowsOf(list[at] as Message) - 1));
        anchor = undefined;
        if (to !== offset()) {
          control.viewport.scrollTo(control.viewport.scroll?.x ?? 0, to);
          sync();
          return true;
        }
      }
      return moved;
    },

    onResize(given: ScrollControl, width: number): boolean {
      control = given;
      const changed = width > 0 && width !== columns;
      if (changed) {
        // every height was for another width. The message at the top of the view stays at
        // the top, and how far into it the view was is kept, as far as the new height
        // allows: the offset is what it was a guess at
        const list = untrack(() => messages.get());
        const y = offset();
        const at = messageAt(tops, y);
        const inner = y - (tops[at] ?? 0);
        columns = width;
        known = new Map();
        guessed.clear();
        place(list);
        const top = list[at];
        anchor =
          top !== undefined && !untrack(() => following.get()) ? { id: top.id, inner } : undefined;
      }
      sync();
      return changed;
    },

    onScroll(given: ScrollControl): void {
      control = given;
      sync();
    },

    view,
  };
}

/** What {@link Messages} is given. */
export interface MessagesProps {
  /** What the window decides: the messages built, and the rows for the rest. */
  readonly transcript: Transcript;
  /** Builds one message, which is what differs between the roots. */
  readonly row: (message: Message) => Element;
}

/**
 * The column the messages are in: the ones in view between two spacers, one for each end.
 *
 * Shared by the two roots, which differ in how a message is drawn and in nothing here.
 * The messages are a `For`, so one that stays in the window is the same element and keeps
 * what it built, and the heights are read in this column's own `onLayout` -- after the
 * layout, which is the only thing that knows them.
 *
 * @param props - The window, and the builder of a message.
 * @returns The column, for a scroll box to hold.
 */
export function Messages(props: MessagesProps): Element {
  const { row, transcript } = props;
  /** The elements built now, by message. */
  const built = new Map<number, Element>();
  // `flex-shrink: 0` is what holds a spacer at its height, as `ScrollBox`'s own are held
  const above = box({ class: 'spacer', 'flex-shrink': 0, height: 0 });
  const below = box({ class: 'spacer', 'flex-shrink': 0, height: 0 });

  const window = For<Message>({
    children: (message) => {
      const element = row(message);
      built.set(message.id, element);
      onCleanup(() => {
        // a message that left the window and one that came back are two elements, and the
        // second may be set before the first is cleaned up: a stale one is left alone
        if (built.get(message.id) === element) {
          built.delete(message.id);
        }
      });
      return element;
    },
    each: () => transcript.view.get().shown,
    props: {
      class: 'window',
      onLayout: () =>
        transcript.measure(built, {
          above: above.box?.height ?? 0,
          below: below.box?.height ?? 0,
        }),
    },
  });

  // in the same flush as the rows, so that the spacers and the messages are never of two
  // windows at once
  createEffect(() => {
    const { above: top, below: bottom } = transcript.view.get();
    untrack(() => {
      above.setProp('height', top);
      below.setProp('height', bottom);
    });
  });

  return box({ class: 'messages', 'flex-direction': 'column' }, above, window, below);
}
