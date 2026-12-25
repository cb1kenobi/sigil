/**
 * The element tree: the thing selectors match against, layout measures, paint
 * walks, and input will dispatch through.
 *
 * Not a DOM. A purpose-built tree carrying only what the layers above actually
 * ask of it, which is why an element satisfies `StyleTarget` and `LayoutNode`
 * rather than the other way round -- those two interfaces were written to be
 * satisfiable by a literal in a test, and this is the other implementation of
 * them.
 *
 * ```js
 * import { box, text, createTree } from '@ttylabs/sigil/element';
 *
 * const root = box({ class: 'panel' }, text('hello'));
 * const tree = createTree(root);
 *
 * root.append(text('world'));
 * tree.marks.children.has(root); // true -- and nothing else was marked
 * ```
 *
 * ## Three host types
 *
 * `box` lays its children out, `text` measures a string, and `raw` paints cells
 * itself. Everything else is a component that resolves to these, which is what
 * keeps the layout engine small and matches what a terminal can actually draw.
 *
 * `raw` is the deliberate trapdoor the ticket asked for: a sparkline, an image,
 * anything the layout engine cannot express. It measures like a text and paints
 * like nothing else. Designed in rather than discovered later, because the
 * alternative is somebody reaching for the canvas behind the tree's back and the
 * tree then being wrong about what is on screen.
 *
 * ## What is deliberately not here
 *
 * **No fragment.** A component produces exactly one node. A transparent node
 * would have to be transparent to layout, to `:nth-child()`, and to paint order,
 * which is three different definitions of "not there" and the sort of thing
 * found to be wrong in the third one months later. If the renderer cannot live
 * without it, it can add it knowing what it costs.
 *
 * **No reconciliation.** `key` is read and kept, and matching on it is the
 * renderer's. It is here now because a keyed list diff needs stable identity
 * across renders and retrofitting keys is worse than carrying an unused prop.
 */

import type { ColorLevel } from '../ansi/color-support.js';
import type { Painter } from '../canvas/index.js';
import type { KeyHandler, MouseHandler, PasteHandler } from '../input/index.js';
import type { Box, LayoutNode, Measurement } from '../layout/index.js';
import { raise } from '../signals/raise.js';
import { declare } from '../style/declare.js';
import type { PropValues, Style, StyleState } from '../style/index.js';
import { noteAttached } from '../util/attach-count.js';
import { diagnostic } from '../util/diagnostic.js';
import { SealedSet } from '../util/sealed-set.js';
import { graphemes, maxOf, stringWidth } from '../width/index.js';
import { words as wordsOf } from '../wrap/breaks.js';
import { wrap } from '../wrap/index.js';
import { announceFocus, checkFocusWrite } from './focus.js';
import { handlerEpoch, handlersMoved } from './handler-epoch.js';

/** The host types. Everything above resolves to these three. */
export type ElementType = 'box' | 'raw' | 'text';

/** What a `raw` element does with the cells it was given. */
export type RawPaint = (painter: RawPainter, box: Box, element: Element) => void;

/**
 * What an element does when its scroll offset moved.
 *
 * One function rather than a list, for the reason `onKey` is one. Handed the
 * element it was called about, so that one handler can answer for several
 * viewports without a closure per viewport.
 */
export type ScrollHandler = (viewport: Element) => void;

/**
 * What an element does when it gains or loses the focus.
 *
 * One function rather than a list, for the reason `onKey` is one, and handed the
 * element for the reason `ScrollHandler` is. `focused` says which way it went,
 * so one handler answers for both rather than a pair that must be kept in step.
 */
export type FocusChangeHandler = (element: Element, focused: boolean) => void;

/**
 * What an element does when the layout gave it a size it had not been told about.
 *
 * One function rather than a list, for the reason `onKey` is one, and handed the
 * element for the reason `ScrollHandler` is.
 *
 * It **returns whether it changed the tree**, which is the rule `hideCursor()`
 * and `setRawMode()` already keep: a caller that owes a second pass has one
 * question to ask, and the handler is the only thing that can answer it. `false`
 * is what a handler that found nothing to do says, and it is what keeps a frame
 * over a tree nobody resized at exactly one layout.
 */
export type ResizeHandler = (element: Element) => boolean;

/**
 * What an element does after a layout that reached it.
 *
 * `ResizeHandler`'s shape and its rule: it returns whether it changed the tree,
 * and `false` is what keeps a frame at one layout.
 */
export type LayoutHandler = (element: Element) => boolean;

/**
 * What a `raw` element is handed to paint with.
 *
 * A type-only import of the canvas's `Painter`: precise about what arrives,
 * without the tree taking a runtime dependency on the cell grid it is supposed
 * to be testable without.
 */
export type RawPainter = Painter;

/**
 * What `raw()` takes besides its props: how it measures and how it paints, and whether the cells
 * it paints are text, which decides if they can be selected.
 */
export interface RawOptions {
  /**
   * Whether the cells this paints are text, which decides what `selectable`
   * defaults to.
   *
   * A `raw` is not selectable unless something says so, because the two in this
   * library are a sparkline and a half-block image: a wall of block characters
   * nobody wants in their clipboard, which is the whole reason the prop exists.
   * A `raw` that paints *characters somebody is reading* is the other kind, and
   * it wants exactly what a `text` gets -- so this says which it is, once, where
   * the element is built.
   *
   * It changes the **default** rather than the answer, which is what keeps the
   * loss it closes closed: a `selectable={false}` on a pane reaches such a raw
   * again, the way it reaches the texts inside it, and an explicit `selectable`
   * on the element still beats both. Written here rather than as a third prop
   * value because it is a property of what the painter draws rather than of what
   * a caller or a sheet wants -- a raw that forgot to say it in its props would
   * be silently uncopyable, and a raw cannot forget what it is.
   */
  drawsText?: boolean;
  /** What this element's content would take, measured like a text's. */
  measure: (availableWidth: number) => Measurement;
  /** Paints it, given the box the layout gave it. */
  paint: RawPaint;
}

/**
 * Everything an element records for the layers above, in one place so that a
 * frame can drain it and know what to do.
 *
 * These are the questions the style invalidator asks -- props, classes,
 * children, and `within` -- plus the two the layout and paint passes ask, and
 * nothing else, plus the removals a restyler forgets: the tree records *what
 * changed*, and what that implies is `Restyler`'s. Keeping the two apart is what
 * lets either be tested without the other.
 */
export interface Marks {
  /** Elements whose class, id or state changed: a re-match of the subtree, and of its siblings where a sheet has `+` or `~`. */
  classes: Set<Element>;
  /**
   * Elements whose `focus-within` turned on or off because the focus moved into
   * or out of their subtree -- every ancestor of both ends of a move, and the
   * ones they share as well when the router's blur takes the count through
   * nought before its focus puts it back. Kept apart from `classes` because what it implies is
   * narrower: the restyler's `touchState()` re-matches the element alone unless
   * a sheet reads `:focus-within` through a combinator.
   */
  within: Set<Element>;
  /** Elements whose children changed, which `:nth-child()` and `+` can see. */
  children: Set<Element>;
  /** Elements whose intrinsic size changed: a text edited to a different size, a `raw` re-measured. */
  layout: Set<Element>;
  /** Elements whose cells changed with no other consequence. */
  paint: Set<Element>;
  /** Elements whose style props were written, which skips selector matching. */
  props: Set<Element>;
  /**
   * Elements whose content moved, which is what a selection over them has to hear.
   *
   * Written by `scrollTo()` when the offset changes and by `moved()` when the content
   * did without one. Kept apart from `layout`, which a scroll marks as well, because
   * `layout` cannot say why: a text edited and a viewport scrolled both land there, and
   * only the second one moves what is painted under a cell pair the user dragged.
   */
  scrolled: Set<Element>;
  /**
   * Elements taken out of a parent, so that a restyler can forget them.
   *
   * The fifth question, and the one that is asked about an element that is no
   * longer here: everything else names something still in the tree. `Restyler`
   * keys its caches by element identity, so without this an unmounted subtree
   * stays reachable for the life of it -- which in a long-running TUI that
   * shows and hides a panel is a leak with nothing to point at. An element that
   * was moved rather than removed is in here too, because a move is a removal
   * and an insertion; the reader is expected to check whether it ended the frame
   * attached, which is what tells the two apart.
   */
  removed: Set<Element>;
}

function emptyMarks(): Marks {
  return {
    children: new Set(),
    classes: new Set(),
    layout: new Set(),
    paint: new Set(),
    props: new Set(),
    removed: new Set(),
    scrolled: new Set(),
    within: new Set(),
  };
}

/**
 * What a `take()` of a tree nothing was recorded against hands back.
 *
 * One object for every such answer, with sets that refuse a write.
 */
const NO_MARKS = Object.freeze({
  children: new SealedSet<Element>(),
  classes: new SealedSet<Element>(),
  layout: new SealedSet<Element>(),
  paint: new SealedSet<Element>(),
  props: new SealedSet<Element>(),
  removed: new SealedSet<Element>(),
  scrolled: new SealedSet<Element>(),
  within: new SealedSet<Element>(),
}) as Marks;

function isEmpty(marks: Marks): boolean {
  return (
    marks.children.size === 0 &&
    marks.classes.size === 0 &&
    marks.layout.size === 0 &&
    marks.paint.size === 0 &&
    marks.props.size === 0 &&
    marks.removed.size === 0 &&
    marks.scrolled.size === 0 &&
    marks.within.size === 0
  );
}

/** An element tree: its root, and the marks of what has changed since a frame last drained them. */
export interface Tree {
  /** What has changed since the last `take()`. */
  readonly marks: Readonly<Marks>;
  readonly root: Element;
  /**
   * Drains the marks, which is what a frame does before it settles them.
   *
   * Drained rather than read and cleared by the caller, so that a mutation made
   * *while* a frame is settling lands in the next set rather than in the one
   * being walked.
   *
   * @returns What had changed.
   */
  take(): Marks;
}

/**
 * The seven hooks an element carries, which are props as well as properties.
 *
 * Written out, and it is the one list the handler props hang off: every name is
 * a field of `Element`, so the *types* below are read off the class and cannot
 * disagree with it, and a hook the class gains is one line here and one in
 * `ReservedProps`. Pinned from three sides: `test/element/handlers.test.ts` reads
 * the class's own `on*` fields and fails for a hook this list lacks,
 * `test/template/jsx-types.tsx` fails for a hook `HostProps` has no prop for, and
 * `test/template/props.test.ts` asserts that every name `ReservedProps` carries is
 * one `setProp()` routes to `#apply()`.
 */
export const HANDLER_PROPS: readonly [
  'onKey',
  'onMouse',
  'onPaste',
  'onFocusChange',
  'onScroll',
  'onResize',
  'onLayout',
] = Object.freeze([
  'onKey',
  'onMouse',
  'onPaste',
  'onFocusChange',
  'onScroll',
  'onResize',
  'onLayout',
] as const);

/** The name of one of the seven hooks. */
export type HandlerProp = (typeof HANDLER_PROPS)[number];

/** The hooks as an element is built with them, each typed by the field it sets. */
export type HandlerProps = { [K in HandlerProp]?: Element[K] };

/** What any one of the seven may be set to: a function, or nothing to clear it. */
export type HandlerValue = Element[HandlerProp];

const HANDLERS: ReadonlySet<string> = new Set(HANDLER_PROPS);

/**
 * Whether a prop name is one of the seven hooks.
 *
 * Exported because a template has to ask the same question before it decides a
 * function is a thunk: the list is `HANDLER_PROPS` and nowhere else.
 *
 * @param name - The prop.
 * @returns True for `onKey` and the other six.
 */
export function isHandlerProp(name: string): name is HandlerProp {
  return HANDLERS.has(name);
}

/**
 * The prop names that are not style properties.
 *
 * Reserved rather than carried in a bag of their own, because every one of them
 * is a question the layers above ask of every element: what selectors match it,
 * what the renderer reconciles it by, and whether input can land on it. A prop
 * this list does not name is a style property and is handed to the cascade,
 * which refuses one it does not know -- so a typo is an error rather than a
 * value nothing reads. The seven hooks are on it for the same reason from the
 * other side: the input router and the frame read them off every element, and
 * `box({ onKey })` and a template's `onKey=${fn}` are one path through here.
 * `href` is on it because a URL is content, not style: without it
 * `setProp('href')` stored a style property the cascade refuses while the
 * constructor, which reads it in `#apply()`, drew a link (SIG-633).
 */
const RESERVED = new Set([
  'class',
  'focusable',
  'href',
  'id',
  'key',
  'selectable',
  'tabindex',
  ...HANDLER_PROPS,
]);

/**
 * Whether a prop name is one of the ones that are not style properties.
 *
 * Exported for the question `isHandlerProp()` is exported for: a template has to
 * know which names an element takes that the cascade never sees, and the list is
 * `RESERVED` and nowhere else. Case sensitive, as `setProp()` is.
 *
 * @param name - The prop.
 * @returns True for `class`, `href`, `id`, `key`, the focus props, `selectable` and the seven hooks.
 */
export function isReservedProp(name: string): boolean {
  return RESERVED.has(name);
}

/** What a style prop or an attribute on an element may be set to. */
export type PropValue = boolean | number | string | undefined;

/**
 * Element props without some of the hooks, for a component that owns them.
 *
 * `Omit<ElementProps, 'onKey'>` would not do it: the index signature already
 * admits a hook, so omitting the key leaves `{ onKey: fn }` legal. This pins the
 * named hooks to `undefined` instead, which an optional prop passed along still
 * satisfies and a handler does not. `components/owned-hooks.ts` is the run-time
 * half, for a caller the type does not reach.
 */
export type ElementPropsWithout<K extends HandlerProp> = ElementProps & { [P in K]?: undefined };

/** What an element is built with: style props, plus the reserved names. */
export interface ElementProps extends HandlerProps {
  [name: string]: HandlerValue | PropValue | readonly string[];
  class?: string | readonly string[];
  /**
   * Whether the element can hold the focus, and a Tab stops here. A `tabindex`
   * implies it; a negative one keeps it focusable and takes it out of the ring.
   */
  focusable?: boolean;
  /**
   * Where a `text` links to, as an OSC 8 hyperlink over the cells it draws.
   *
   * Content rather than style, which is why it is a reserved name and not a
   * property: a URL is not something a theme restyles. Read by a `text` alone and
   * not inherited -- the cells a link covers are the cells its words draw, so a
   * box has none of its own to give one. Whether the destination draws a link at
   * all is the caller's question, `supportsHyperlinks()` answers it, and a string
   * rendered at colour level 0 leaves the sequence out with the colour. A URL
   * holding a control character is refused here, where it was given, rather than
   * at paint, where the canvas would refuse it a frame later and far away -- by
   * the constructor, `setProp()` and `setProps()` alike, which are one `#apply()`.
   * A template takes it on a `<text>` and refuses it on a `<box>` or a `<raw>`.
   *
   * `false`, `null` and `undefined` are no link, as `''` is, so `href={cond && url}`
   * toggles one. `null` is accepted at run time and not typed here, because an
   * index signature that does not hold `null` cannot hold a named prop that does;
   * the template's `ReservedProps` types it.
   */
  href?: false | string;
  id?: string;
  key?: number | string;
  /**
   * Whether this element's content may be selected and copied.
   *
   * Inherited down the subtree, which is what makes `selectable={false}` on a
   * pane mean the pane. `text` defaults to true and `raw` to false, so a
   * sparkline or an image does not copy as a wall of block characters -- and an
   * explicit value wins for the element and everything under it, which is how a
   * `raw` that really does draw characters opts back in.
   */
  selectable?: boolean;
  /**
   * Where in the ring, for an element that should not be in document order.
   *
   * Below zero the element is focusable -- a press lands on it, and `focus()` can
   * -- and not in the ring a Tab walks, which then carries on from where it sits.
   */
  tabindex?: number;
}

/**
 * A node in the element tree.
 *
 * Satisfies `StyleTarget` -- so the cascade and the invalidator can read it --
 * and `LayoutNode`, so the layout engine can measure and place it. Those are two
 * interfaces written for literals in tests, and this is the other thing that
 * implements them.
 */
/**
 * A text wrapped at one width: the lines, each line's display width, and the
 * measurement they add up to.
 *
 * One object because the three are one answer. Paint and layout both ask what a
 * text comes to at a width, and when each worked it out for itself they each
 * tokenized the string into grapheme clusters to do it.
 */
export interface WrappedText {
  /** The lines, already wrapped at the width this was asked for. */
  readonly lines: readonly string[];
  /** What the lines come to, which is what the layout engine reads. */
  readonly measurement: Measurement;
  /** Each line's display width, measured where the line was made. */
  readonly widths: readonly number[];
}

/**
 * The cache key a `pre` or `nowrap` text is held under, which no real width can
 * be.
 *
 * Such a text is one line per newline whatever width it is offered, so a key per
 * width would be many entries holding one answer -- and layout and paint asking
 * about different widths would each miss the other's.
 */
const UNWRAPPED = -1;

/**
 * The most widths a text's answers are worked out again for when it is edited.
 *
 * A layout asks a text about a handful of widths, and a text in a pane being
 * dragged accumulates one for every width it has been offered, which is not
 * something to work out again on every edit: past this the edit is a layout, and
 * the cache starts over with it. It is also what stops the answers kept across
 * edits from growing without bound.
 */
const MOST_WIDTHS = 8;

/**
 * What a text's measurements were taken from, and what holds at every width.
 *
 * Kept with the key rather than beside it so that whatever changes the key drops
 * these too, and nothing here can outlive the text or the style it was worked out
 * for.
 */
interface MeasuredFor {
  /**
   * `handlerEpoch()` when this was started: a layout hook put on an element that was
   * already placed since is owed a call by the next layout, which an edit that
   * lays nothing out would not give it.
   */
  readonly epoch: number;
  /** The longest word, which does not depend on the width asked about. */
  longest?: number;
  /**
   * A wrapped answer of one line, and the narrowest width it is known to hold at.
   *
   * A text that wrapped to one line at some width has no break in it that a wider
   * room could remove, and none that a narrower room, down to the line's own
   * width, adds -- a break is made only where a word does not fit, and the words
   * of a line that did fit fit in a room as wide as the line. So the answer is
   * the answer at every width from there up, and layout asking about a text at
   * three widths in one frame wrapped it once (SIG-1338).
   */
  one?: { from: number; result: WrappedText };
  readonly style: Style;
  readonly text: string;
}

/**
 * The text with `text-transform` applied, before the control characters go.
 *
 * @param text - What the element was given.
 * @param style - The style whose `text-transform` applies.
 * @returns The transformed text.
 */
function transformed(text: string, style: Style): string {
  switch (style.textTransform) {
    case 'uppercase': {
      return text.toUpperCase();
    }
    case 'lowercase': {
      return text.toLowerCase();
    }
    case 'capitalize': {
      return text.replace(/(^|\s)(\S)/g, (_, lead: string, first: string) => {
        return lead + first.toUpperCase();
      });
    }
    default: {
      return text;
    }
  }
}

/**
 * The answer already worked out for a narrower width, when it is also this one's.
 *
 * @param current - What the text has been measured for.
 * @param key - The width asked about, as the cache keys it.
 * @returns The wrapped text, or `undefined` where it has to be worked out.
 */
function sameLine(current: MeasuredFor, key: number): WrappedText | undefined {
  const one = current.one;
  return one && key !== UNWRAPPED && key >= one.from && key > 0 ? one.result : undefined;
}

/**
 * Wraps a text's content at a width and measures it.
 *
 * @param current - What the text has been measured for: where the longest word is
 *   kept, and where a one-line answer is.
 * @param content - What `displayText` came to.
 * @param key - The width, or `UNWRAPPED` for a text that does not wrap.
 * @returns The lines, their widths and the measurement.
 */
function solveText(current: MeasuredFor, content: string, key: number): WrappedText {
  const unwrapped = key === UNWRAPPED;
  const wraps = !unwrapped && key > 0;
  const isPlain = plain(content) && (unwrapped || key <= 0 || plainWidth <= key);

  // the same branch paint used to take for itself, taken once
  let lines: string[];
  let widths: number[];
  let longest: number | undefined;
  const whole = wraps && !isPlain && wrapsAsItself(content) ? stringWidth(content) : Number.NaN;
  if (isPlain) {
    // a label or a glyph that fits is its own answer, and most of a screen is one
    // (SIG-1339): `plain()` has its width and its longest word already
    lines = [content];
    widths = [plainWidth];
    longest = plainLongest;
  } else if (whole <= key) {
    // fits and has nothing to break: `wrap()` would tokenize it, walk the
    // tokens and join them back into the string it was given
    lines = [content];
    widths = [whole];
  } else {
    lines = unwrapped || key <= 0 ? content.split('\n') : wrap(content, { width: key }).split('\n');
    widths = lines.map((line) => stringWidth(line));
  }
  const widest = maxOf(widths, 0);

  const result: WrappedText = {
    lines,
    measurement: {
      height: lines.length,
      // as short as it can be at the width it was given: wrapping it
      // narrower makes it taller, not shorter
      minHeight: lines.length,
      // the widest *line* rather than the whole string: `stringWidth()` reads
      // a newline as nothing, so a two-line label reported the two lines
      // added together as the narrowest it could be -- and a row placed it
      // twice as wide as it draws, with everything after it pushed along.
      // The longest word is what a wrapping text can be squeezed to, and it
      // is worked out only there: a `pre` or `nowrap` text cannot be squeezed
      // at all, so scanning its words was work whose answer was thrown away
      minWidth: unwrapped ? widest : (current.longest ??= longest ?? longestWord(content)),
      width: widest,
    },
    widths,
  };

  // only a line that is the content itself: `wrap()` drops the blanks that open a line it
  // had to break before, so `  ab` is `ab` at a width of 2 and `  ab` again at 10, and
  // reusing the first for the second would lose the indent
  if (wraps && lines.length === 1 && lines[0] === content) {
    current.one = { from: Math.min(widest, key), result };
  }
  return result;
}

/**
 * Whether a text of one line, already stripped of control characters, comes back
 * from `wrap()` as itself when its width fits.
 *
 * A control character is what starts a sequence, and a newline starts another
 * line; with neither in it, a text that fits has nothing to break and nothing to
 * reopen, so what `wrap()` returns is the text -- except that it drops the blanks
 * at the end of a line, so one that ends in a space is not this.
 *
 * @param content - What `displayText` came to.
 * @returns Whether the text is its own wrap, at any width it fits.
 */
function wrapsAsItself(content: string): boolean {
  return (
    content !== '' && content.charCodeAt(content.length - 1) !== 0x20 && !content.includes('\n')
  );
}

/**
 * Words of printable ASCII with one space between them: the text a label is, and
 * the one kind `wrap()` is known to hand back as it was given when it fits.
 */
const PLAIN_LINE = /^[\x21-\x7E]+(?: [\x21-\x7E]+)*$/;

/**
 * A single word with no blank, control or format character in it and that is not
 * ASCII: a glyph such as the cursor of a list, which is the same string on every row.
 */
const PLAIN_WORD = /^[^\p{Cc}\p{Cf}\p{Z}]+$/u;

/** The longest text the plain fast path looks at, in code units. */
const PLAIN_LIMIT = 64;

/**
 * The width of each non-ASCII word seen so far, or `0` for one that is not a plain
 * word: a measure is by far the common question about a glyph, and the answer
 * does not change.
 */
const plainWidths = new Map<string, number>();

/** What `plain()` found out, so that it allocates nothing. */
let plainWidth = 0;
let plainLongest = 0;

/**
 * Whether a text is one line that `wrap()` returns as it is whenever it fits, and if
 * so how wide it is and how wide its longest word is (SIG-1339).
 *
 * `wrap()` and `stringWidth()` are the answer for every text, and most of what a screen
 * draws is a label of a few words or a glyph: a list of two hundred choices is
 * two hundred of the first and a cursor and a tick box on each row. For those the
 * answer is already known by looking at the text -- there is nothing to break, no
 * sequence to carry, and the width is the length for ASCII and the same figure every
 * time for a glyph. Anything else, a blank run, a tab, a control or format
 * character, an escape, a non-ASCII phrase, is left to the general path, which is
 * what `test/element/plain-text.test.ts` holds this against.
 *
 * @param content - The text as it is drawn.
 * @returns Whether it is plain, with the two widths in `plainWidth` and `plainLongest`.
 */
function plain(content: string): boolean {
  if (content.length > PLAIN_LIMIT || content.length === 0) {
    return false;
  }
  if (PLAIN_LINE.test(content)) {
    let run = 0;
    let longest = 0;
    for (let i = 0; i < content.length; i++) {
      if (content.charCodeAt(i) === 32) {
        run = 0;
      } else if (++run > longest) {
        longest = run;
      }
    }
    plainWidth = content.length;
    plainLongest = longest;
    return true;
  }

  let width = plainWidths.get(content);
  if (width === undefined) {
    width = PLAIN_WORD.test(content) ? stringWidth(content) : 0;
    if (plainWidths.size >= 256) {
      plainWidths.clear();
    }
    plainWidths.set(content, width);
  }
  plainWidth = width;
  plainLongest = width;
  return width > 0;
}

/** The narrowest a wrapping text can be squeezed to: its longest word. */
function longestWord(content: string): number {
  let longest = 0;
  for (const word of wordsOf(content)) {
    longest = Math.max(longest, stringWidth(word));
  }
  return longest;
}

/**
 * One node of the element tree: its type, props and children, the style the cascade resolved for
 * it, and the text it measures and draws.
 */
export class Element implements LayoutNode {
  readonly type: ElementType;

  /**
   * The resolved style, which the cascade writes and layout and paint read.
   *
   * Starts at the initial style rather than `undefined`, so that a tree can be
   * laid out before anything has resolved one -- a test, or a frame whose
   * stylesheet has not arrived. `LayoutNode` requires it, which is the same
   * question asked by the layer below.
   */
  style: Style;

  /**
   * The colour depth `style` was resolved at, which a `raw` painting colours of
   * its own has to degrade them to.
   *
   * Degradation happens at resolve time, so every colour a stylesheet or a prop
   * names is already one the destination can emit by the time paint reads it --
   * and a `raw` is the one thing that paints colours nobody declared. An image is
   * thousands of them, worked out from the box layout gave it, so they cannot be
   * degraded before paint; what paint needs is the depth the rest of the tree was
   * degraded to, and the result the cascade resolved carries exactly that. It is
   * written beside `style` by the same walk, so the two cannot describe
   * different frames, and asking anything else -- `ansi.level`, a component's own
   * option -- is a second answer that disagrees with the frame on the terminals a
   * refined level exists for.
   *
   * Truecolor until something resolves a style, which is what `renderToString()`
   * assumes when nobody names a level, and what an unresolved tree's initial style
   * already means: nothing degraded.
   */
  colorLevel: ColorLevel = 3;

  /** Where the arrange pass put this element, if it has run. */
  box: Box | undefined;

  /**
   * What this element's content would take at a given width.
   *
   * Present on `text` and `raw` and absent on `box`, which is exactly what
   * `measureUncached()` reads to decide whether a node measures its own content
   * or lays its children out.
   */
  measure: ((availableWidth: number) => Measurement) | undefined;

  /** The area inside padding and border, which is where children were placed. */
  content: Box | undefined;

  /**
   * The rectangle this element's own drawing lands inside, if anything clips it.
   *
   * Every ancestor's `overflow` intersected, which is what an element may reach
   * rather than what it clips *for* -- a box that clips does not clip its own
   * border, because the border is the edge and a box that erased the frame it
   * was drawing would be drawing nothing. `undefined` where no ancestor clips,
   * which is the common case and is why this costs no allocation.
   *
   * Written by `arrange()` rather than worked out during paint, because the hit
   * test needs the same rectangle: a box clipped by an ancestor is not hittable
   * where it is clipped, and two walks computing one intersection is two answers
   * to one question.
   */
  clip: Box | undefined;

  /**
   * Every cell this element's subtree could paint in, as one rectangle.
   *
   * The union of this element's own box and every descendant's, written
   * by `arrange()` on the way back up -- and bounded at a box that *clips*,
   * because nothing inside one is drawn outside its border box however far its
   * content reaches. So this is sound in both directions: it never excludes a
   * cell something will paint, and a nested scroll region does not report its
   * ten thousand rows to the box around it.
   *
   * Two readers, which is why it is a field rather than a walk either of them
   * takes. Paint culls a subtree whose extent does not meet its clip, and the hit
   * test skips one that does not contain the point -- the same question asked of
   * the same rectangle, so the two cannot come to disagree about what is off
   * screen. `scrollRange()` is the third, and it reads the children's extents to
   * learn how tall the content came out.
   *
   * `undefined` until something arranges the tree, which is why both culls are
   * written to pass a tree nothing has laid out rather than to refuse one.
   */
  extent: Box | undefined;

  /**
   * What this box's content reaches **before** it is scrolled, if it clips.
   *
   * CSS calls it the scrollable overflow region, and it is how far a scroll
   * offset may go: the content box unioned with every child's extent,
   * shifted back by the offset the placement used. `undefined` on a box that
   * does not clip, because a box that cannot scroll has no such region.
   *
   * Shifted **back** on purpose, which is the whole reason it is a field and not
   * a walk `scrollRange()` takes. The children's boxes have already moved by the
   * offset, so a reader that added it on afterwards would be right only until
   * something wrote a new offset -- and the next `scrollTo()` is exactly what a
   * handler does before any frame has arranged the tree again. Two wheel notches
   * in one read would then each see a range the first one had already grown, and
   * the second would scroll past the end of a list it had not finished reading.
   */
  scrollable: Box | undefined;

  /**
   * How far this element's content is scrolled, which the layout engine reads.
   *
   * Only honoured on a box that clips, since scrolling what is not clipped moves
   * content out from under nothing. A scrollbar is a component drawing a column
   * of box-drawing characters rather than anything here: the layout knows how
   * far it has been scrolled and how tall its content is, and what to draw about
   * that is a decision with a dozen answers.
   */
  scroll: { x: number; y: number } | undefined;

  #children: Element[] = [];
  #onLayout: LayoutHandler | undefined;
  #onResize: ResizeHandler | undefined;
  #parent: Element | undefined;
  #tree: TreeImpl | undefined;
  #classes: string[] = [];
  #id: string | undefined;
  #key: number | string | undefined;
  #states = new Set<StyleState>();
  /**
   * How many elements of this subtree, this one included, hold the `focus`
   * state; `focus-within` is reported while it is above nought.
   *
   * A count rather than a flag because it is carried, not searched for: a focus
   * change adds or takes one along the chain above it, and a subtree moved in or
   * out of a parent carries its own count with it, so `states` never walks a
   * subtree and a move never leaves an ancestor lit. Normally one or nought; a
   * direct `setState('focus')` outside the router can make it more, and the
   * count is still right then.
   */
  #focusedIn = 0;
  #props: PropValues = {};
  #text = '';
  #raw: RawOptions | undefined;
  #focusable = false;
  #href = '';
  #tabIndex: number | undefined;
  #selectable: boolean | undefined;
  #scrolling = false;

  /**
   * The last measurement, and what it was taken against.
   *
   * Keyed by width, and thrown away when the text or the *resolved style
   * object* changes. Identity rather than a property list on purpose: the
   * cascade hands back a new `Style` when anything about it changed and the
   * same one when nothing did, so comparing the reference answers "does this
   * measurement still hold" exactly, with no list of layout-affecting
   * properties to keep in agreement with `LAYOUT_PROPERTIES`.
   */
  #measured = new Map<number, WrappedText>();
  #measuredFor: MeasuredFor | undefined;

  constructor(type: ElementType, props: ElementProps = {}) {
    this.type = type;
    // one shared object rather than a fresh one per element: `declare()` builds
    // fifty-odd properties, the cascade replaces this with its own answer on the
    // first settle, and a tree of eight hundred elements was paying for two
    // styles each before anything had looked at it. Frozen, because a style is
    // the cascade's to write and an element that mutated a shared one would be
    // rewriting what every unsettled element in the process looks like -- which
    // is the reason the property table and its initial values are frozen too
    this.style = INITIAL_STYLE;
    this.#apply(props);
  }

  /** In document order, which is what `:nth-child()` and the combinators read. */
  get children(): readonly Element[] {
    return this.#children;
  }

  get classes(): readonly string[] {
    return this.#classes;
  }

  get id(): string | undefined {
    return this.#id;
  }

  /** The reconciliation key, if one was given. Read by the renderer, not here. */
  get key(): number | string | undefined {
    return this.#key;
  }

  /**
   * Whether the element can hold the focus.
   *
   * A `tabindex` implies it, because giving something a place in the ring and
   * then leaving it out of the ring is not a thing anybody means. The exception is
   * a negative one, which is the web's: focusable by a press or by `focus()`, and
   * not in the ring a Tab walks. This is the answer to "can it be focused", and
   * `focus.ring()` is the answer to "does a Tab stop here".
   */
  get focusable(): boolean {
    return this.#focusable || this.#tabIndex !== undefined;
  }

  /** Where a `text` links to, or `''` for nowhere. */
  get href(): string {
    return this.#href;
  }

  /** Where in the ring this element sits, if it asked not to be in tree order. */
  get tabIndex(): number | undefined {
    return this.#tabIndex;
  }

  /**
   * What this element said about being selectable, or `undefined` for nothing.
   *
   * Deliberately three-valued rather than resolved here. What a cell may be
   * copied from is the *subtree's* answer -- an explicit value inherits down and
   * `raw` defaults the other way from `text` -- and resolving it on the element
   * would mean every element carrying a guess at what its ancestors said.
   * `selectableAt()` does the walk, once per frame, with the boxes it needs.
   */
  get selectable(): boolean | undefined {
    return this.#selectable;
  }

  get parent(): Element | undefined {
    return this.#parent;
  }

  /** The style props, which override the sheet per property. */
  get props(): PropValues {
    return this.#props;
  }

  /**
   * The states this element is in, `focus-within` included while it or a
   * descendant has the focus.
   */
  get states(): readonly StyleState[] {
    const out = [...this.#states];
    if (this.#focusedIn > 0) {
      out.push('focus-within');
    }
    return out;
  }

  get text(): string {
    return this.#text;
  }

  /** The tree this element belongs to, if it has been attached to one. */
  get tree(): Tree | undefined {
    return this.#tree;
  }

  // -- mutation ----------------------------------------------------------

  /**
   * Adds children to the end.
   *
   * @param children - The elements to add.
   * @returns This element, so that building a tree reads as one expression.
   */
  append(...children: Element[]): this {
    for (const child of children) {
      this.insertBefore(child, undefined);
    }
    return this;
  }

  /**
   * Adds a child before another, or at the end.
   *
   * @param child - The element to add.
   * @param before - The sibling to add it in front of, or `undefined` for the end.
   * @returns This element.
   * @throws If the child is the root of a tree: a root is not moved into another element.
   */
  insertBefore(child: Element, before: Element | undefined): this {
    // a childless element contains nothing but itself, so the walk up from
    // `this` -- one step per ancestor, which made building a tree one level at a
    // time quadratic (SIG-776) -- is only asked for a child that has children
    if (child === this || (child.#children.length > 0 && child.contains(this))) {
      throw diagnostic(Error, 'SIGIL_ELEMENT_TREE', 'An element cannot contain itself');
    }
    if (this.type !== 'box') {
      throw diagnostic(Error, 'SIGIL_NO_CHILDREN', `A ${this.type} element cannot have children`);
    }
    // a tree's root is what the tree is built around, and nothing tells the tree
    // it lost it: the move told only the gaining tree, so the old one went on
    // naming an element that is now another tree's
    if (child.#tree?.root === child) {
      throw diagnostic(
        Error,
        'SIGIL_ELEMENT_TREE',
        "A tree's root element cannot be moved into another element"
      );
    }
    // every check is made before anything is detached, so a call that throws
    // leaves the tree as it found it -- the child taken out of its old parent
    // and then refused was a child in neither. The brand check keeps a `null`
    // or a foreign object on this message rather than a raw `TypeError`
    if (
      before !== undefined &&
      !(
        typeof before === 'object' &&
        before !== null &&
        #parent in before &&
        before.#parent === this
      )
    ) {
      throw diagnostic(
        Error,
        'SIGIL_ELEMENT_TREE',
        'The element to insert before is not a child of this element'
      );
    }
    // already where it was asked to go: this ends where the DOM's does, without
    // recording the removal and re-insertion the DOM would
    if (before === child) {
      return this;
    }

    // moved rather than duplicated: a child already somewhere else is taken
    // from there first, which is what makes `insertBefore` a move -- and the
    // index is read after it, because taking it out can shift `before`. The
    // taking out records and does not call the tree back: a callback that ran
    // between the two halves would find the child in no parent, and could put
    // it somewhere before this call put it here -- in two places at once
    const from = child.#parent;
    if (from) {
      from.#detach(child);
    }

    const at = before === undefined ? this.#children.length : this.#children.indexOf(before);
    if (at === -1) {
      // unreachable while `#parent` and `#children` agree, which the checks
      // above rely on; kept so a broken invariant throws instead of splicing
      // at -1 and putting the child in the wrong place without a word
      throw new Error('The element to insert before is not a child of this element');
    }
    this.#children.splice(at, 0, child);
    child.#parent = this;
    // what a layout kept of it is checked against this: a child taken out, changed and put back
    // where it was before the next frame is, by its place alone, a child that never left
    noteAttached(child);
    child.#adopt(this.#tree);
    if (child.#focusedIn > 0) {
      this.#light(this.#carry(child.#focusedIn));
    }
    // the callback runs last, with the whole move committed, and once per tree
    // that lost or gained a child -- re-entering from it sees a tree that is
    // consistent, and a re-entrant insert of this child is an ordinary move
    // both trees are told even when the first callback throws, and both are
    // read before either runs, since a callback may move this element out of
    // its tree and the answer to "is it the same one" has to be the call's own
    const joined = this.#tree;
    const left = from ? from.#tree : undefined;
    const errors: unknown[] = [];
    try {
      this.#mark('children');
    } catch (error) {
      errors.push(error);
    }
    if (from && left && left !== joined) {
      try {
        left.mark('children', from);
      } catch (error) {
        errors.push(error);
      }
    }
    raise(errors, 'More than one tree callback threw');
    return this;
  }

  /** Whether this element is `other` or an ancestor of it. */
  contains(other: Element): boolean {
    for (let at: Element | undefined = other; at; at = at.#parent) {
      if (at === this) {
        return true;
      }
    }
    return false;
  }

  /** Takes this element out of its parent. */
  remove(): void {
    this.#parent?.removeChild(this);
  }

  /**
   * Takes a child out.
   *
   * @param child - The child to remove.
   * @returns This element.
   */
  removeChild(child: Element): this {
    if (!this.#detach(child)) {
      return this;
    }
    this.#mark('children');
    return this;
  }

  /**
   * Takes a child out and records it, without calling the tree back.
   *
   * Everything a removal changes is committed here -- the child's place, its
   * tree, the focus counts -- so the callback its caller runs afterwards finds a
   * tree that agrees with itself. It used to run in the middle, with the child
   * still in `#children` and an index already read, and a callback that removed
   * the same child spliced out whichever one had moved into its place.
   *
   * @param child - The child to take out.
   * @returns Whether it was a child of this element.
   */
  #detach(child: Element): boolean {
    const at = this.#children.indexOf(child);
    if (at === -1) {
      return false;
    }

    // recorded before the child is detached, because afterwards it has no tree
    // to record against -- and it is recorded against *this* tree rather than
    // the child's own mark, for the same reason
    this.#tree?.record('removed', child);
    this.#children.splice(at, 1);
    child.#parent = undefined;
    child.#adopt(undefined);
    // the subtree keeps its own count: inside it, the focus is still where it was
    if (child.#focusedIn > 0) {
      this.#light(this.#carry(-child.#focusedIn));
    }
    this.#tree?.record('children', this);
    return true;
  }

  /**
   * Writes a prop.
   *
   * `class`, `href`, `id`, `key` and the rest of `RESERVED` route to the things
   * they name;
   * everything else is a style property and takes the fast path through the
   * cascade, because a prop cannot change what any element *matches*.
   *
   * @param name - The prop.
   * @param value - The value, or `undefined` to drop it.
   * @returns This element.
   */
  setProp(name: string, value: HandlerValue | PropValue | readonly string[]): this {
    if (RESERVED.has(name)) {
      this.#apply({ [name]: value } as ElementProps);
      return this;
    }

    if (value === undefined) {
      if (name in this.#props) {
        delete this.#props[name];
        this.#mark('props');
      }
      return this;
    }

    if (this.#props[name] !== value) {
      this.#props[name] = value as PropValue;
      this.#mark('props');
    }
    return this;
  }

  /**
   * Writes several props at once.
   *
   * @param props - The props.
   * @returns This element.
   */
  setProps(props: ElementProps): this {
    this.#apply(props);
    return this;
  }

  /**
   * Replaces the text of a `text` element.
   *
   * @param value - The new text.
   * @returns This element.
   */
  setText(value: string): this {
    if (this.type !== 'text') {
      throw new Error(`A ${this.type} element has no text`);
    }
    if (value === this.#text) {
      return this;
    }

    // a text's size is its content, so this is a layout change rather than a
    // paint one -- everything after it on the line moves -- unless the content
    // came to the same size at every width a layout asked about, which leaves
    // the cells to be redrawn and nothing to be moved
    const same = this.#measuresTheSame(value);
    this.#text = value;
    this.#mark(same ? 'paint' : 'layout');
    return this;
  }

  /**
   * Turns a state on or off, which selectors match with `:focus` and friends.
   *
   * `focus-within` is not one of them: it is reported, never set, and an element
   * is in it while it or a descendant holds `focus`. So a `focus` change here is
   * carried up the chain of ancestors, and each one it turned `focus-within` on
   * or off for is marked `within`.
   *
   * @param state - The state.
   * @param on - Whether to set it. Defaults to `true`.
   * @returns This element.
   */
  setState(state: Exclude<StyleState, 'focus-within'>, on = true): this {
    if ((state as StyleState) === 'focus-within') {
      throw diagnostic(
        Error,
        'SIGIL_SET_STATE_FOCUS',
        "Cannot setState('focus-within'): an element is in it while it or a descendant has the focus, so move the focus instead"
      );
    }
    if (on === this.#states.has(state)) {
      return this;
    }
    if (state === 'focus') {
      // the router's alone while a move is committing or being announced
      checkFocusWrite(this);
    }

    if (on) {
      this.#states.add(state);
    } else {
      this.#states.delete(state);
    }
    if (state !== 'focus') {
      this.#mark('classes');
      return this;
    }
    // carried and recorded before anything is marked, so the mark callback --
    // which runs once, for the `classes` mark below -- finds every count right
    // and every ancestor recorded. This element's own flip is covered by that
    // mark, which reaches further
    this.#light(this.#carry(on ? 1 : -1).filter((element) => element !== this));
    // told now, or once the router's move has committed both ends of it --
    // `focus.ts` has why a handler is never told in between. Told even when the
    // mark throws, because the mark runs the tree's callback and the state is
    // committed whether or not that does; and both errors kept when both throw,
    // which a `finally` would not do -- a throw from one replaces the other's
    const errors: unknown[] = [];
    try {
      this.#mark('classes');
    } catch (error) {
      errors.push(error);
    }
    try {
      announceFocus(this);
    } catch (error) {
      if (errors.length === 0) {
        throw error;
      }
      errors.push(...(error instanceof AggregateError ? error.errors : [error]));
    }
    raise(errors, 'Errors in onFocusChange');
    return this;
  }

  /**
   * Adds a class.
   *
   * @param name - The class.
   * @returns This element.
   */
  addClass(name: string): this {
    if (!this.#classes.includes(name)) {
      this.#classes.push(name);
      this.#mark('classes');
    }
    return this;
  }

  /**
   * Removes a class.
   *
   * @param name - The class.
   * @returns This element.
   */
  removeClass(name: string): this {
    const at = this.#classes.indexOf(name);
    if (at !== -1) {
      this.#classes.splice(at, 1);
      this.#mark('classes');
    }
    return this;
  }

  /**
   * Adds or removes a class.
   *
   * @param name - The class.
   * @param on - Whether it should be there. Defaults to the opposite of now.
   * @returns This element.
   */
  toggleClass(name: string, on?: boolean): this {
    const want = on ?? !this.#classes.includes(name);
    return want ? this.addClass(name) : this.removeClass(name);
  }

  /** Says the painted content changed with no consequence for its size. */
  invalidatePaint(): void {
    this.#mark('paint');
  }

  /**
   * Scrolls this element's content.
   *
   * Marks layout rather than paint: the boxes move, and a box is what everything
   * above matches to an element -- paint, and the hit testing input will want.
   * A scroll that only repainted would leave every descendant claiming a
   * position it is no longer drawn at.
   *
   * This is the **only** writer of `scroll` in the library, which is what makes
   * `onScroll` one hook rather than one per caller: `scrollBy()`,
   * `scrollIntoView()` and an app writing an offset by hand all arrive here. The
   * handler runs after the offset is written and after the mark, so what it reads
   * is the offset that will be laid out and what it mutates records marks of its
   * own on top of this one.
   *
   * A `scrollTo()` reached from **inside** this element's own handler writes and
   * marks without dispatching again. That bounds the recursion by construction
   * rather than by a depth count, and the thing it refuses -- a handler that
   * scrolls the box it was called about -- is a loop being described rather than
   * a case anybody has. The guard is per element, so a handler that scrolls a
   * *different* viewport still reaches that one's handler, which is what a
   * nested list needs.
   *
   * `carried` is the other half of `moved()`: an offset that changes **with** its content
   * leaves the text under every cell where it was, and a selection over it has nothing to
   * hear. A list that drops its first `n` rows and scrolls up by `n` is the case. The offset
   * is still written, laid out and handed to `onScroll` -- only the mark is left out, so it
   * is for the caller who knows the content moved by exactly as much as the offset did. A
   * `scrollTo()` of the same frame that is not carried still marks.
   *
   * @param x - Cells scrolled right.
   * @param y - Cells scrolled down.
   * @param options - `carried`: the content moved by exactly what the offset did, so the
   *   text on screen is the text that was.
   * @returns This element.
   */
  scrollTo(x: number, y: number, options?: { carried?: boolean }): this {
    const next = { x: Math.max(0, Math.trunc(x)), y: Math.max(0, Math.trunc(y)) };
    if (this.scroll?.x === next.x && this.scroll?.y === next.y) {
      return this;
    }
    this.scroll = next;
    if (!options?.carried) {
      this.#tree?.record('scrolled', this);
    }
    this.#mark('layout');

    if (this.onScroll && !this.#scrolling) {
      this.#scrolling = true;
      try {
        this.onScroll(this);
      } finally {
        // put back whatever the handler did to the latch, or one that threw
        // would leave this viewport deaf for the life of the process
        this.#scrolling = false;
      }
    }
    return this;
  }

  /**
   * Says this element's content moved, where its scroll offset did not change.
   *
   * What `scrollTo()` says by writing an offset, said without one: a component that draws
   * its own window of something longer -- a terminal's history, a text area's lines, a pager
   * whose oldest rows are dropped as it appends -- moves the text under a cell without
   * anything scrolling, and the renderer drops a selection over it on this mark just as it
   * does on a scroll. It is for **movement**, and not for a text that changes in place: a
   * clock ticking under a selection moves nothing, and answering every update would clear a
   * selection on each tick of anything on screen.
   *
   * Marks paint and not layout, which is why it exists: the boxes did not move, so there is
   * nothing to lay out again, and `scrollTo()` on an element whose offset layout ignores
   * cost a layout pass for every frame that moved. The paint mark is what asks for a frame,
   * so it is the caller's whole job -- a component that has already invalidated its paint
   * for the same change pays nothing more. It runs no `onScroll`: nothing scrolled.
   *
   * Said from inside a paint, it reaches the selection in that same frame: the renderer
   * looks again after the tree has drawn and before the selection is laid over it.
   *
   * `painting` is for that caller, and asks for nothing more: a component that works out where
   * its window is **while it is being drawn** has drawn the new window already, so the paint
   * mark would only buy one more frame that draws what the last one did (SIG-898). The mark
   * that a selection hears is still recorded. It is a claim the caller makes about itself, as
   * `carried` is on `scrollTo()`, and the element cannot check it: said from anywhere else it
   * leaves what is on screen showing the old window until something else asks for a frame.
   *
   * @param options - `painting`: the caller is inside this element's own paint, which has
   *   drawn the content where it now is.
   * @returns This element.
   */
  moved(options?: { painting?: boolean }): this {
    this.#tree?.record('scrolled', this);
    if (!options?.painting) {
      this.#mark('paint');
    }
    return this;
  }

  /** Says a `raw` element's content changed, so its measurement is stale. */
  invalidateMeasure(): void {
    this.#measured.clear();
    this.#mark('layout');
  }

  // -- what the layers above read ------------------------------------------

  /**
   * What this element does with a key that reaches it.
   *
   * A plain property rather than a list of listeners: one element has one
   * handler, for the reason every hook in the parser has one function -- a list
   * reads as though order mattered between entries nobody wrote, and a component
   * that wants two things to happen writes one handler that does both.
   *
   * Set by whatever built the element; read by the input router, which walks
   * from the focused element upwards until something stops the event.
   */
  onKey: KeyHandler | undefined;

  /**
   * What this element does with a mouse event that reaches it.
   *
   * One function rather than a list, for the reason `onKey` is one. Read by the
   * input router, which hit-tests the report's position and walks from the
   * element it landed on upwards until something stops the event.
   */
  onMouse: MouseHandler | undefined;

  /**
   * Whether `onMouse` is told about a drag passing over this element while
   * another element holds the pointer, or no element does.
   *
   * A press captures the pointer, so every move until the release goes to what
   * the press landed on, wherever the pointer gets to -- and an element the drag
   * crosses hears its `mouseenter` and `mouseleave` and nothing between them. Set
   * this and it is also handed each of those moves while it has `:hover`, as a
   * `mousemove` addressed to itself and not bubbled, after the element holding the
   * pointer has had it. The capture does not change: the holder still gets every
   * move and the release, and the router's own handlers see each move once.
   *
   * Under `mouse.motion` only, which is what brackets the moves with an enter and
   * a leave. Off by default, so an element that never asked is never handed a
   * move of a drag it does not own. A field rather than a prop, because the
   * component that owns `onMouse` is what knows whether it wants this.
   */
  hearsDrags = false;

  /**
   * What this element does with a bracketed paste that reaches it.
   *
   * One function rather than a list, for the reason `onKey` is one. Read by the
   * input router, which offers a paste to the focused element and then to each
   * ancestor until something stops it -- **before** the router's own `onPaste`
   * handlers, so that a focused text field has the paste rather than an app-wide
   * handler registered before the field existed. What nothing stops is typed in
   * as keys, as it always was.
   */
  onPaste: PasteHandler | undefined;

  /**
   * What this element does when it gains or loses the focus.
   *
   * One function rather than a list, for the reason `onKey` is one, and called by
   * `setState()` whenever the `focus` state flips -- which is the moment `:focus`
   * starts or stops matching, so a control that draws its focus from here and a
   * selector that matches it are keyed on one state. A Tab, a click and an app
   * calling `focus()` all arrive through the router's one `focus()`, which is
   * what sets the state, so all three reach this.
   *
   * It exists so that a control can show its focus with no router in hand. Every
   * element component is built before anything knows which router will own it,
   * and a `:focus` selector can only restyle: it cannot put a class on the one
   * part that shows the focus without also matching the same part of every
   * control nested inside, and it cannot write the content that is all colour
   * level 0 has left. `AGENTS.md` in `src/components` has the reasons under
   * "Focus on a control".
   *
   * It runs **synchronously**, once the change has been committed in full: a
   * move through the router writes both ends and `current` before either handler
   * runs, so a handler reads a router that agrees with `:focus`. A handler that
   * moves the focus again, with the router's `focus()`, is not re-entered -- its
   * move commits at once and the handlers it concerns are told after this one
   * returns -- and each element is told the state it has when its turn comes,
   * never one a later move has already taken back. While a move is committing or
   * being announced only the router may write the `focus` state, so
   * `setState('focus')` from a handler, or from an `onScroll` the move woke,
   * throws. A throw does not stop the other handlers being told: the move stands,
   * and what was thrown is raised, one error as itself and more as an
   * `AggregateError`, from the outermost focus change in the process once every
   * handler has been told -- the queue is one per process, so a `focus()` on one
   * router made from another's handler returns before its own handlers run, and
   * their errors come out of the outer call. What a throwing handler had not yet
   * drawn stays undrawn, since it is not asked again until the state flips again.
   *
   * So for focus the router moves, the state, `:focus` and `current` always
   * agree, and a control's own drawing agrees with them for as long as its
   * handler returns. A direct `setState('focus')` outside a move is still taken
   * and still tells this at once, but the router knows nothing of it: `:focus`
   * matches and `current` does not name the element.
   */
  onFocusChange: FocusChangeHandler | undefined;

  /**
   * What this element does when its scroll offset moved.
   *
   * One function rather than a list, for the reason `onKey` is one, and called
   * by `scrollTo()` -- the only writer of `scroll` there is, so one hook answers
   * for the keys, the wheel, a dragged thumb and `scrollIntoView()` alike.
   *
   * It exists because a **windowed** list has to learn that the offset moved: it
   * builds the rows the viewport can see and two spacers for the rest, so a new
   * offset is a new window. Doing it from the handlers a component owns would
   * leave `scrollIntoView()` out, and the focus ring calls that one
   * unconditionally -- a row revealed by it would scroll under a window built for
   * where the list used to be.
   *
   * It runs **synchronously**, before the frame that will lay the new offset out,
   * which is what keeps the two in step: the tree the frame arranges is the tree
   * the handler left. A throw propagates to whatever scrolled, as `onKey`'s does
   * -- a scroll handler is the component's own code and a throw in one is a bug
   * in that component rather than something for the element to swallow.
   */
  onScroll: ScrollHandler | undefined;

  /**
   * What this element does when the layout gave it a size it had not been told about.
   *
   * The twin of `onScroll`, and the pairing is the whole of why it is one hook:
   * `scrollTo()` is the only writer of `scroll` and `arrange()` is the only writer
   * of `box` and `content`, so each of the two numbers a windowed list is computed
   * from has exactly one place that can say it moved.
   *
   * It exists because the offset is not the only input to a window. The rows a
   * viewport can see are a question about the viewport's **height** as well, and
   * that height is not knowable until something has laid the tree out -- so a
   * terminal resize, which writes no offset, used to leave a windowed list holding
   * the window it had: measured, a list laid out at ten rows and then at forty held
   * ten where forty-one were needed, and thirty rows of the viewport stayed blank
   * until the next scroll.
   *
   * Unlike `onScroll` it is **not** dispatched by the writer. `arrange()` collects
   * every element carrying this hook that has not been **told** the size the layout
   * just gave it -- which is deliberately not "whose size moved": a handler that
   * threw was told nothing, so the next layout asks it again even though the box is
   * already at its new size. Whoever called `arrange()` dispatches, because a
   * handler that builds elements leaves them with no resolved style and `arrange()`
   * sits below the cascade and must stay there. So
   * what calls this is a *frame*: the renderer's `settle()` and
   * `renderToString()`, each of which can restyle what the handler built and lay
   * out again. A bare `arrange()` dispatches nothing, which is why the components'
   * own tests still describe the window a single layout produces.
   *
   * A throw propagates to whatever was laying out, as `onScroll`'s does.
   */
  get onResize(): ResizeHandler | undefined {
    return this.#onResize;
  }

  set onResize(handler: ResizeHandler | undefined) {
    this.#onResize = handler;
    // an incremental layout looks for hooks only in what it lays out again (SIG-771), so one put
    // on an element that was already placed has to say so
    if (this.box !== undefined) {
      handlersMoved();
    }
  }

  /**
   * What this element does after **every** layout that reached it.
   *
   * `onResize` asks whether this element's own size moved, which is the one
   * question its own geometry can answer. This is for an element whose place
   * depends on **another** element's box: a tooltip beside its anchor, which
   * moves when anything scrolls, wraps or animates the anchor -- and none of
   * those has a writer the tooltip could hear, nor a hook on the anchor it may
   * take, since the anchor's hooks are the app's. So nothing is compared here;
   * the handler compares what it depends on and says whether it changed the tree.
   *
   * Dispatched where `onResize` is -- by a frame, after the layout and before the
   * paint, so a handler that moves something is laid out again in the same frame
   * and nothing is ever drawn in the place it is leaving. After `onResize` when
   * an element carries both, because a size is the thing a place is computed
   * from. A handler that answers `true` is called again after the layout it
   * asked for, so it must answer `false` once what it read stops moving, or the
   * frame spends every pass `settleResized()` allows. A bare `arrange()`
   * dispatches nothing, as for `onResize`.
   *
   * A throw propagates to whatever was laying out, as `onResize`'s does.
   */
  get onLayout(): LayoutHandler | undefined {
    return this.#onLayout;
  }

  set onLayout(handler: LayoutHandler | undefined) {
    this.#onLayout = handler;
    if (this.box !== undefined) {
      handlersMoved();
    }
  }

  /** A `raw` element's painter, for the paint walk. */
  get rawPaint(): RawPaint | undefined {
    return this.#raw?.paint;
  }

  /**
   * Whether a `raw` element's cells are text, which `selectableAt()` reads.
   *
   * `false` for every other type, so the mask walk asks one question rather than
   * asking whether it is looking at a `raw` first.
   */
  get drawsText(): boolean {
    return this.#raw?.drawsText ?? false;
  }

  /**
   * The text as it is drawn: `text-transform` applied.
   *
   * Here rather than in the paint walk because the measurement has to agree
   * with it -- `uppercase` is what makes a line wider, which is why
   * `LAYOUT_PROPERTIES` carries `textTransform` at all.
   */
  get displayText(): string {
    return sanitize(transformed(this.#text, this.style));
  }

  // -- internals -----------------------------------------------------------

  #apply(props: ElementProps): void {
    for (const [name, value] of Object.entries(props)) {
      if (name === 'class') {
        const next =
          value === undefined
            ? []
            : Array.isArray(value)
              ? [...(value as readonly string[])]
              : String(value).split(/\s+/).filter(Boolean);
        if (next.join(' ') !== this.#classes.join(' ')) {
          this.#classes = next;
          this.#mark('classes');
        }
      } else if (name === 'id') {
        if (value !== this.#id) {
          this.#id = value === undefined ? undefined : String(value);
          this.#mark('classes');
        }
      } else if (name === 'key') {
        this.#key = value as number | string | undefined;
      } else if (name === 'focusable') {
        const next = value === undefined ? false : value !== false && value !== 'false';
        if (next !== this.#focusable) {
          this.#focusable = next;
          // the ring is rebuilt from the tree rather than kept, so nothing has
          // to be told -- but a selector can match on the state this enables,
          // and that is a class-level change
          this.#mark('classes');
        }
      } else if (name === 'selectable') {
        const next = value === undefined ? undefined : value !== false && value !== 'false';
        if (next !== this.#selectable) {
          this.#selectable = next;
          // paint rather than classes: no selector matches on it and no box
          // moves, and what does change is which cells the selection overlay
          // covers -- which is drawn by the paint pass, from the live selection
          this.#mark('paint');
        }
      } else if (name === 'href') {
        // nothing is no link: `href={cond && url}` is `false` while the condition
        // is, and `String(false)` was a link to the word `false`. `''` already
        // meant it; the rest is written as a string, as `id` is
        const next = value === undefined || value === null || value === false ? '' : String(value);
        // an OSC sequence runs until its terminator, so one hidden in the URL
        // ends it early and the rest reaches the terminal as commands -- and a
        // link built out of somebody's input is the ordinary case
        if (/\p{Cc}/u.test(next)) {
          throw diagnostic(
            TypeError,
            'SIGIL_PROP_VALUE',
            'Invalid href: control characters would end the link early'
          );
        }
        if (next !== this.#href) {
          this.#href = next;
          // paint rather than classes: no selector matches on it and no box
          // moves, and what changes is the style of the cells the text draws
          this.#mark('paint');
        }
      } else if (HANDLERS.has(name)) {
        // assigned, not merged: a hook is one function, and `undefined` clears
        // it. Nothing is marked, since no layer reads a hook off a mark -- the
        // router and the frame read the field when an event or a layout arrives
        if (value !== undefined && typeof value !== 'function') {
          throw diagnostic(
            TypeError,
            'SIGIL_PROP_VALUE',
            `Invalid ${name}: expected a function, got ${typeof value}`
          );
        }
        (this as unknown as Record<string, unknown>)[name] = value;
      } else if (name === 'tabindex') {
        const next = value === undefined ? undefined : Number(value);
        if (next !== this.#tabIndex) {
          this.#tabIndex = Number.isFinite(next) ? next : undefined;
          this.#mark('classes');
        }
      } else {
        this.setProp(name, value as PropValue);
      }
    }
  }

  /** Records a change against the tree, if this element is in one. */
  #mark(kind: keyof Marks): void {
    this.#tree?.mark(kind, this);
  }

  /**
   * Records `within` against the tree for each element a carry flipped, without
   * running the tree's callback: every caller marks something else straight
   * after, in the same tree, so the callback runs once for the lot -- and a
   * callback that throws throws once, as it did before there were ancestors to
   * record.
   */
  #light(flipped: readonly Element[]): void {
    for (const element of flipped) {
      element.#tree?.record('within', element);
    }
  }

  /**
   * Adds `delta` focused elements to this element's count and to each
   * ancestor's.
   *
   * @param delta - How many gained (positive) or lost (negative) the focus.
   * @returns The elements whose `focus-within` that turned on or off, nearest first.
   */
  #carry(delta: number): Element[] {
    const flipped: Element[] = [];
    const count = (at: Element): void => {
      const before = at.#focusedIn;
      at.#focusedIn += delta;
      if (before === 0 || at.#focusedIn === 0) {
        flipped.push(at);
      }
    };
    count(this);
    for (let at = this.#parent; at; at = at.#parent) {
      count(at);
    }
    return flipped;
  }

  /**
   * Carries tree membership down a subtree as it is attached or detached.
   *
   * A loop rather than a recursion, so a subtree is as deep as memory allows: it
   * overflowed the stack at about 5,000 levels, and only once the subtree was
   * attached to a `Tree` (SIG-776). A subtree already in `tree` is not entered,
   * which is what stops a re-attach walking what it already did.
   */
  #adopt(tree: TreeImpl | undefined): void {
    if (this.#tree === tree) {
      return;
    }
    const stack: Element[] = [this];
    for (let element = stack.pop(); element !== undefined; element = stack.pop()) {
      element.#tree = tree;
      for (const child of element.#children) {
        if (child.#tree !== tree) {
          stack.push(child);
        }
      }
    }
  }

  /**
   * Wraps a text at a width, honouring the resolved style, and caches it.
   *
   * Both the measurement and the lines, because paint asks the same question
   * layout already asked and used to re-wrap the string to answer it: half of
   * the grapheme segmentation a help screen did was one of the two passes
   * tokenizing what the other had just tokenized. The measurement kept the
   * height the text came to and threw away the lines it came to, which is the
   * one thing paint needs.
   *
   * Each line's width is kept for the same reason. Paint asks whether a line
   * overflows its box and then how much slack is left, and both are answers
   * this already worked out while taking the widest.
   */
  #wrap(availableWidth: number): WrappedText {
    let current = this.#measuredFor;
    if (!current || current.style !== this.style || current.text !== this.#text) {
      this.#measured.clear();
      current = this.#measuredFor = {
        epoch: handlerEpoch(),
        style: this.style,
        text: this.#text,
      };
    }

    // only `normal` wraps. `pre` and `nowrap` both keep every space and break
    // only at a newline, which is CSS's `pre` -- and asking `=== 'nowrap'` here
    // is what made `pre` a second spelling of `normal`, wrapped at the box and
    // with its trailing spaces dropped (SIG-207). Either is the same answer at
    // every width, so it is cached under one key rather than once per width it
    // is asked about. Without that, layout and paint asking about different
    // widths each missed the other's entry, and a table, whose cells are all
    // `nowrap`, paid for the wrap twice over
    const unwrapped = this.style.whiteSpace !== 'normal';
    const key = unwrapped ? UNWRAPPED : Math.max(0, availableWidth);

    const hit = this.#measured.get(key);
    if (hit) {
      return hit;
    }

    // a line that fit at a narrower width fits at this one, and is the same line
    const reused = sameLine(current, key);
    if (reused) {
      this.#measured.set(key, reused);
      return reused;
    }

    // read after the cache, not before: `displayText` transforms and scans the
    // string every time it is asked, and a hit is the common case
    const result = solveText(current, this.displayText, key);
    this.#measured.set(key, result);
    return result;
  }

  /**
   * Whether replacing the text leaves every measurement a layout has taken of it as it was.
   *
   * What layout reads of a text is what `measure()` says at the widths it asked
   * about, and nothing else, so a layout that asked the same questions and got the
   * same answers is the layout it already did. The questions are the ones this
   * text has been asked since it was last laid out, which is what the cache
   * holds; the answers are what the new text gives at those widths. A counter that
   * goes from `Step 123` to `Step 124` is the common case, and a spinner's frame is
   * the commonest: the box is what it was, and only the cells in it differ (SIG-1338).
   *
   * Conservative where it cannot be sure: a text nothing has measured, one whose
   * style has moved on since, one measured before a layout hook was put on an
   * element already placed, and any width whose answer differs, are all a layout. What it does on the way to saying yes is keep the new answers, which
   * is what the next frame would have worked out.
   *
   * @param next - The text it is about to be given.
   * @returns Whether no width that was asked about changes its answer.
   */
  #measuresTheSame(next: string): boolean {
    const held = this.#measuredFor;
    if (
      !held ||
      held.style !== this.style ||
      held.text !== this.#text ||
      held.epoch !== handlerEpoch() ||
      this.#measured.size === 0 ||
      this.#measured.size > MOST_WIDTHS
    ) {
      return false;
    }

    const content = sanitize(transformed(next, this.style));
    const fresh: MeasuredFor = { epoch: held.epoch, style: held.style, text: next };
    const answers = new Map<number, WrappedText>();
    for (const [key, before] of this.#measured) {
      const result = sameLine(fresh, key) ?? solveText(fresh, content, key);
      const was = before.measurement;
      const now = result.measurement;
      if (
        now.height !== was.height ||
        now.width !== was.width ||
        now.minHeight !== was.minHeight ||
        now.minWidth !== was.minWidth
      ) {
        return false;
      }
      answers.set(key, result);
    }

    this.#measured = answers;
    this.#measuredFor = fresh;
    return true;
  }

  /**
   * What this text draws at a width, wrapped and cached.
   *
   * Public because paint lives in another module and asks the same question
   * the layout engine does -- and asking it here is what makes the answer one
   * answer. A non-text element has no lines and says so rather than throwing,
   * since the walk already knows which branch it is in.
   *
   * @param availableWidth - The content width the text is being drawn into.
   * @returns The lines, their widths, and the measurement they come to.
   */
  wrapped(availableWidth: number): WrappedText {
    return this.type === 'text'
      ? this.#wrap(availableWidth)
      : { lines: [], measurement: { height: 0, width: 0 }, widths: [] };
  }

  /**
   * Puts a subtree into a tree.
   *
   * A static rather than a free function because it reaches a private field,
   * which is the whole point of one: nothing outside this module can put an
   * element into a tree it did not come from.
   *
   * @param element - The subtree root.
   * @param tree - The tree, or `undefined` to detach.
   */
  static attach(element: Element, tree: TreeImpl | undefined): void {
    element.#adopt(tree);
  }

  /** Attaches the measure a `raw` element was built with. */
  static raw(options: RawOptions, props: ElementProps = {}): Element {
    const element = new Element('raw', props);
    element.#raw = options;
    element.measure = (width) => options.measure(width);
    return element;
  }

  /** Builds a text element, whose measure is its own. */
  static text(value: string, props: ElementProps = {}): Element {
    const element = new Element('text', props);
    element.#text = value;
    element.measure = (width) => element.#wrap(width).measurement;
    return element;
  }
}

class TreeImpl implements Tree {
  marks: Marks = emptyMarks();
  readonly #onMark: (() => void) | undefined;
  readonly root: Element;

  constructor(root: Element, onMark?: () => void) {
    this.#onMark = onMark;
    this.root = root;
    Element.attach(root, this);
  }

  mark(kind: keyof Marks, element: Element): void {
    this.marks[kind].add(element);
    this.#onMark?.();
  }

  /** Records a change without running the callback, for a caller that marks next. */
  record(kind: keyof Marks, element: Element): void {
    this.marks[kind].add(element);
  }

  take(): Marks {
    const taken = this.marks;
    // nothing recorded is nothing to hand over, and a frame with nothing dirty is
    // most of what a bar's update asks for: eight sets built and thrown away to
    // say so were a tenth of it (SIG-1338). What is handed back is shared and
    // never written to -- the tree writes to its own, which is the one that
    // would have been swapped
    if (isEmpty(taken)) {
      return NO_MARKS;
    }
    this.marks = emptyMarks();
    return taken;
  }
}

/**
 * Builds a box, which lays its children out.
 *
 * @param props - Style props, plus `class`, `id` and `key`.
 * @param children - Its children.
 * @returns The element.
 */
export function box(props: ElementProps = {}, ...children: Element[]): Element {
  return new Element('box', props).append(...children);
}

/**
 * Builds a text, which measures a string.
 *
 * @param value - The text.
 * @param props - Style props, plus `class`, `id` and `key`.
 * @returns The element.
 */
export function text(value: string, props: ElementProps = {}): Element {
  return Element.text(value, props);
}

/**
 * Builds a `raw` element, which paints its own cells.
 *
 * The trapdoor: a sparkline, an image, anything the layout engine cannot
 * express. It takes part in layout like a text -- it is measured and it is
 * placed -- and what goes inside the box it got is its own business.
 *
 * The paint and the measure are not tracked: a signal either reads is not a
 * reason to paint or measure again, so a raw that draws from state is either told
 * with `invalidatePaint()` and `invalidateMeasure()` or built with `trackedRaw()`
 * from `@ttylabs/sigil/renderer`, which takes these same arguments, repaints for
 * whatever its last paint read and lays out again for whatever its measure read.
 *
 * @param options - How it measures and how it paints.
 * @param props - Style props, plus `class`, `id` and `key`.
 * @returns The element.
 */
export function raw(options: RawOptions, props: ElementProps = {}): Element {
  return Element.raw(options, props);
}

/**
 * A `raw` element's measure, for one that takes no room of its own.
 *
 * What the scroll box's track and thumb and the pane's edge are: `position:
 * absolute` with the rectangle given by the insets, so what it would measure to
 * is never asked for a size. Both components had written it (SIG-366); it is
 * here beside `raw()` because both already import this module, so neither
 * they nor an ejected copy of either loads anything more for it.
 *
 * @returns No width and no height.
 */
export function noSize(): { height: number; width: number } {
  return { height: 0, width: 0 };
}

/**
 * A size option that is a number of cells, or `undefined` for one that is not
 * finite, so that the component's own default answers for it (SIG-1479). Left
 * to the arithmetic, `Infinity` and `NaN` threw from deep inside a paint or a
 * layout, naming no option. It is here beside `noSize()` because every
 * component that takes a size imports this module already.
 *
 * @param size - What the caller said.
 * @returns The size, or `undefined`.
 */
export function finiteSize(size: number | undefined): number | undefined {
  return Number.isFinite(size) ? size : undefined;
}

/**
 * What an element's style is until the cascade has resolved one.
 *
 * Shared and frozen: the initial style is the same fifty-odd values for every
 * element, `LayoutNode` needs one so that a tree can be laid out before anything
 * has resolved a style, and building one per element is the second style every
 * element used to pay for.
 */
const INITIAL_STYLE: Style = Object.freeze(declare());

/**
 * Every control character: C0, `DEL` and C1, and nothing else.
 *
 * The one definition of the set for this layer, read by both `sanitize()`, which
 * decides what a text draws for one, and `printable()`, which marks one before a
 * text gets the chance -- so the two cannot come to disagree about which
 * characters are control characters. They differ only in what each does with
 * one: a text keeps a newline, draws a tab as a space and drops the rest, while
 * `printable()` marks all of them but what its caller keeps. That is a decision
 * made in each replacer rather than by carving them out of the set. `\p{Cc}`
 * names the set rather than enumerating it, so there is no raw control character
 * here, escaped or otherwise, and no `no-control-regex` suppression to keep
 * attached to its line.
 */
const CONTROL = /\p{Cc}/gu;

/**
 * The invisible format characters `printable()` marks, written as an explicit list.
 *
 * Not `\p{Cf}`: that class holds U+200D, the joiner inside every family emoji,
 * and U+200C, which Persian spells words with, and the variation selectors are
 * not in it but are as much a part of an emoji. What is listed is what a name
 * can hold with nothing to show for it and that no word is spelled with:
 *
 * - the bidi controls U+061C, U+200E, U+200F, U+202A to U+202E and U+2066 to U+2069;
 * - the deprecated format controls U+206A to U+206F, and U+2065, unassigned
 *   between the isolates and them;
 * - the zero-width space and the no-break marks U+200B, U+2060 and U+FEFF;
 * - the invisible operators U+2061 to U+2064, which only mathematics uses;
 * - the soft hyphen U+00AD, which most terminals draw as nothing (SIG-901);
 * - the Hangul fillers U+3164 and U+FFA0, which draw as blank space, and so
 *   are a way to write a name that looks empty;
 * - the interlinear annotation characters U+FFF9 to U+FFFB, and U+FFF0 to U+FFF8
 *   below them, which nothing assigns (SIG-1050);
 * - the Khmer inherent vowels U+17B4 and U+17B5, which Unicode discourages and
 *   no word is spelled with (SIG-1050).
 *
 * U+2800, the blank braille pattern, is left out as well: it is the empty cell
 * of braille art, which a file can hold (the charts here never write one), so
 * marking it would turn every blank of that art into `�`. A name of nothing but
 * U+2800 therefore still looks blank, which is the cost.
 *
 * U+180E, the Mongolian vowel separator, is left out: it is a format character
 * with no width, and traditional Mongolian still spells final vowels with it.
 * Every one is a single BMP code unit, so marking one keeps the one-for-one
 * replacement `printable()` promises. The class is built from escapes so that no
 * format character sits in this source, which `test/sources.test.ts` refuses.
 */
const INVISIBLE =
  '\\u00AD\\u061C\\u17B4\\u17B5\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0\\uFFF0-\\uFFFB';

/**
 * The astral half of the set. Two code units each, so marking one writes two
 * replacements, which is what keeps an offset into the result an offset into the
 * original:
 *
 * - U+E0000 to U+E007F, the tag block: the deprecated language tag U+E0001, the
 *   tag characters U+E0020 to U+E007F (SIG-901), and the code points between them
 *   that nothing assigns (SIG-1050);
 * - U+E0080 to U+E00FF and U+E01F0 to U+E0FFF, the unassigned default-ignorable
 *   code points on either side of the variation selectors supplement, which is
 *   U+E0100 to U+E01EF and is left, as the others are (SIG-1050);
 * - the musical format controls U+1D173 to U+1D17A, the beams, ties, slurs and phrases,
 *   which only notation uses and which a terminal draws as nothing (SIG-1050).
 *   The shorthand format controls U+1BCA0 to U+1BCA3 are left: a Duployan word is
 *   spelled with them, which makes them a joiner and not a lookalike.
 */
const TAGS = '\\u{E0000}-\\u{E007F}\\u{E0080}-\\u{E00FF}\\u{E01F0}-\\u{E0FFF}\\u{1D173}-\\u{1D17A}';

/**
 * A subdivision flag, which the tag characters are *for*: the black flag
 * U+1F3F4, the tag letters of one of three subdivisions, and U+E007F, the cancel
 * tag. The three are England, Scotland and Wales, `gbeng`, `gbsct` and `gbwls`,
 * which are every subdivision flag the Unicode emoji data lists (RGI)
 * (SIG-1050). A body of any other letters is not a
 * flag, whatever its shape, and is marked: a list this short is worth writing
 * out, where a pattern of the right length let up to six hidden letters through.
 * A subdivision the emoji data adds later is an edit to this constant and to
 * `test/element/printable.test.ts`. Matched ahead of a lone tag character so that
 * it is left alone whole. The base is the black flag only: a tag sequence behind
 * any other emoji is the way text is hidden in one, and is marked.
 */
const FLAG =
  '\\u{1F3F4}\\u{E0067}\\u{E0062}(?:\\u{E0065}\\u{E006E}\\u{E0067}|\\u{E0073}\\u{E0063}\\u{E0074}|\\u{E0077}\\u{E006C}\\u{E0073})\\u{E007F}';

/** Every character `printable()` marks outright, or a flag, which it leaves. */
const MARKED = new RegExp(`(${FLAG})|[${CONTROL.source}${INVISIBLE}]|[${TAGS}]`, 'gu');

/**
 * The characters whose answer is the cluster they sit in rather than themselves
 * (SIG-901): the combining grapheme joiner U+034F, and the Hangul fillers
 * U+115F and U+1160. Each is part of what draws inside a conjoining jamo
 * syllable or on a base letter, and a blank on its own.
 */
const CLUSTERED = /[\u034F\u115F\u1160]/;

/**
 * A character a cluster can be built on, which is anything that draws: not a
 * mark, a control, format, unassigned or surrogate character or a space (a
 * private use character is let through, since a Nerd Font glyph draws), and not one of the clustered
 * characters or the fillers, since a cluster of those alone draws nothing.
 */
const BASE = /[^\p{M}\p{Cc}\p{Cf}\p{Cn}\p{Cs}\p{Z}\u034F\u115F\u1160\u3164\uFFA0]/u;

/**
 * Marks each clustered character that is alone in its grapheme cluster, or in
 * one with nothing that draws: no base, or a width of no columns.
 *
 * Asked of the cluster rather than of the neighbouring code points because the
 * cluster is what the width code and the terminal read, so U+034F after a letter,
 * U+1100 U+1160 U+11A8 are left and U+034F before one is not, nor is a filler
 * between two spaces, nor U+115F U+1161 U+11A8, which the width code measures as no
 * column at all. It runs before the pattern pass, on the original text, so that the
 * replacement that pass writes is never taken for a base.
 *
 * @param text - The text.
 * @param keep - Characters to leave as they are.
 * @returns The text, with the lone ones marked.
 */
function markClustered(text: string, keep: string): string {
  if (!CLUSTERED.test(text)) {
    return text;
  }
  let result = '';
  for (const cluster of graphemes(text)) {
    result +=
      CLUSTERED.test(cluster) && (!BASE.test(cluster) || stringWidth(cluster) === 0)
        ? cluster.replace(/[\u034F\u115F\u1160]/g, (char) =>
            keep.includes(char) ? char : '\uFFFD'
          )
        : cluster;
  }
  return result;
}

/**
 * Text with every control character, and a set of invisible format characters,
 * drawn as `�` (U+FFFD), one for one.
 *
 * A `text` element drops a control character before it is painted, so none
 * reaches the terminal either way -- but dropped, a file named
 * `bad<ESC>[31mname` is drawn as `bad[31mname`, which is not the name on disk,
 * and a tab in it vanishes. Marked, the name says it holds something. One code
 * unit is replaced by one, so an offset into the result is the same offset into
 * the original, which is what a highlighter or a match position reads.
 *
 * The control set is the one a text decides about: C0, `DEL` and C1, every one
 * of which a text drops but the newline it splits on and the tab it draws as a
 * space -- which is what `keep` is for. The invisible format characters are the
 * bidi controls (U+202E among them), the zero-width space and the no-break marks
 * (U+200B, U+2060, U+FEFF), the invisible operators (U+2061 to U+2064), the
 * deprecated format controls (U+206A to U+206F), the soft hyphen, the Hangul
 * fillers U+3164 and U+FFA0, the interlinear annotation characters, U+E0001 and
 * the tag characters U+E0020 to U+E007F, and the default-ignorable code points
 * nothing assigns around them (U+FFF0 to U+FFF8, U+E0000, U+E0002 to U+E001F,
 * U+E0080 to U+E00FF, U+E01F0 to U+E0FFF), the Khmer inherent vowels U+17B4 and U+17B5 and
 * the musical format controls U+1D173 to U+1D17A. Three more are marked only when nothing
 * that draws shares their grapheme cluster: U+034F, U+115F and U+1160. The tag
 * characters are left where they spell the England, Scotland or Wales flag, whole. None
 * of them is drawn, so two names differing only by one look identical, and
 * marking one is what tells them apart. The joiners U+200D and U+200C, which
 * emoji sequences and Persian words need, and the variation selectors, are left
 * alone. A lone surrogate is not marked and already reaches the terminal as
 * `�`, which is what encoding it as UTF-8 writes.
 *
 * @param text - The text, typically a file name.
 * @param keep - Characters to leave as they are: `'\n\t'` for a file's contents,
 * which a text lays out in lines and draws a tab of as a space, or `'\uFEFF'` to
 * let a byte order mark through.
 * @returns The text, with what is not kept marked.
 */
export function printable(text: string, keep = ''): string {
  return markClustered(text, keep).replace(MARKED, (match, flag?: string) =>
    flag !== undefined || keep.includes(match) ? match : '\uFFFD'.repeat(match.length)
  );
}

/**
 * What a `text` element will draw for a string.
 *
 * Exported because anything sizing a column has to measure what will be *drawn*
 * rather than what it was handed: the table works its column widths out with
 * `stringWidth()`, and a tab measures nothing and draws a space, so the two
 * disagreed by a column per tab.
 *
 * @param text - The string.
 * @returns The string as it will be drawn.
 */
export function toDisplayText(text: string): string {
  return sanitize(text);
}

/**
 * What a `text` element will draw for a string, on one line.
 *
 * `toDisplayText()` with each line break turned into a space. Both halves are
 * about widths adding up: `toDisplayText()` is what will be drawn, so it is what
 * has to be measured -- a tab measures nothing and draws a space -- and a line
 * break is a space for the readers that lay a string out in a row of its own: a table cell, where a newline would
 * push every row after it down by one and leave the column beside it looking at
 * the wrong row, and a prefix the toolchain's report writes in front of a
 * message, where a prefix that wrapped would leave the message indented against
 * a line it does not belong to. Both had written it out.
 *
 * @param text - The string.
 * @returns The string as it will be drawn, on one line.
 */
export function toDisplayLine(text: string): string {
  return sanitize(text).replaceAll('\n', ' ');
}

/**
 * What a text draws, with the characters a cell grid refuses taken out.
 *
 * The grid refuses a control character rather than dropping it, deliberately: a
 * row is painted one call at a time, and a newline that took no cell painted a
 * whole paragraph onto one line. That rule is the grid's and it is right; what it
 * needs above it is somebody to decide what a control character *means*, and this
 * is that somebody. A tab becomes a space, because the grid models no tab stops
 * and a tab that measured one width and painted another would take a column off
 * every cell to its right. Everything else goes, because there is nothing for it
 * to draw -- and because a table cell carrying one used to throw a `RangeError`
 * out of `table()`, where `padCell()` had been ordinary string work.
 *
 * Applied in `displayText`, which is what both the measure and the paint read, so
 * the two cannot come to disagree about what the string is. That is the same
 * reason `text-transform` is applied there.
 *
 * @param text - What the element was given.
 * @returns What it draws.
 */
function sanitize(text: string): string {
  // one pass rather than a `test()` and then a `replaceAll()`: a string with no
  // control character in it comes back as itself, and a global pattern's
  // `lastIndex` is reset by the replace, where a `test()` carries it between calls
  return text.replaceAll(CONTROL, drawn);
}

/**
 * What a text draws for one control character.
 *
 * @param char - The character.
 * @returns A newline as itself, a tab as a space, and anything else as nothing.
 */
function drawn(char: string): string {
  return char === '\n' ? char : char === '\t' ? ' ' : '';
}

/** A run of text inside a paragraph, and the class its words carry. */
export interface TextRun {
  /** What to put on each of this run's words. */
  class?: string;
  /** The text. */
  text: string;
}

/**
 * A paragraph: styled runs that wrap as one block of prose.
 *
 * There is no inline layout here -- a `text` wears one style, and three texts in
 * a row are three flex items, so a wrapped first item leaves the other two beside
 * its *box* rather than after its last line. What there is instead is flexbox,
 * and a wrapping row of one-word items is word wrapping: the gap between two
 * items on a line is the space between two words, a line breaks where the next
 * word does not fit, and each word may be styled on its own. That is the whole
 * of what a paragraph needs and it costs no new layout mode.
 *
 * A word too long for the line it is alone on is broken rather than left to run
 * off the edge, which is what `wrap()` does with one -- and a paragraph that
 * disagreed with the wrapper about that would be a help screen wider than the
 * terminal it was asked to fit.
 *
 * @param runs - The runs, in order. A bare string is an unstyled one.
 * @param props - What the paragraph itself carries.
 * @returns The paragraph.
 */
export function paragraph(runs: readonly (TextRun | string)[], props: ElementProps = {}): Element {
  // a newline in a run is a break the author wrote, and it survives: the words
  // around it are wrapped and the break between them is not one the wrapper is
  // free to move. Built as a column of wrapping rows only when there is one,
  // since the common case is a single line and an extra box per paragraph for
  // nothing is a flex item the layout has to place
  const lines: TextRun[][] = [[]];
  for (const run of runs) {
    const { class: classes, text: content } = typeof run === 'string' ? { text: run } : run;
    const pieces = content.split(/\r?\n/);
    for (const [index, piece] of pieces.entries()) {
      if (index > 0) {
        lines.push([]);
      }
      lines.at(-1)!.push({ class: classes, text: piece });
    }
  }

  if (lines.length === 1) {
    return wrappingRow(lines[0], props);
  }

  // appended one at a time rather than spread into `box()`: a line for each
  // newline of the text, however many (SIG-417)
  const column = box({ 'flex-direction': 'column', ...props });
  for (const line of lines) {
    column.append(wrappingRow(line, {}));
  }
  return column;
}

/**
 * One line's worth of a paragraph: the words, wrapped.
 *
 * @param runs - The runs on this line.
 * @param props - What the row itself carries.
 * @returns The row.
 */
function wrappingRow(runs: readonly TextRun[], props: ElementProps): Element {
  const words: Element[] = [];

  for (const run of runs) {
    for (const word of wordsOf(run.text)) {
      // `min-width: 0` rather than the automatic minimum, which for a text is
      // its longest word and for a one-word text is the whole of it. A word
      // too long for the line it is alone on would otherwise keep its width
      // and run off the edge, where `wrap()` breaks one -- and a paragraph
      // that disagreed with the wrapper about that is a help screen whose
      // alias list is four columns wider than the terminal
      words.push(Element.text(word, { class: run.class, 'min-width': 0 }));
    }
  }

  // one at a time rather than spread into `box()`: a word for each word of the
  // text, which is as many as the author wrote (SIG-417)
  const row = box({ 'column-gap': 1, 'flex-direction': 'row', 'flex-wrap': 'wrap', ...props });
  for (const word of words) {
    row.append(word);
  }
  return row;
}

/**
 * Puts a tree around a root, so that mutations are recorded.
 *
 * An element not in a tree records nothing, which is deliberate: a subtree being
 * built up before it is attached has nothing on screen to invalidate, and
 * marking every `append()` of a page being constructed would hand the first
 * frame a set naming every element in it.
 *
 * @param root - The root element.
 * @returns The tree.
 */
export function createTree(root: Element, onMark?: () => void): Tree {
  return new TreeImpl(root, onMark);
}

export { scrollBy, scrollIntoView, type ScrollIntoViewOptions, scrollRange } from './scroll.js';
export { arrange, cellStyle, paint, type Placed, resolveStyles } from './paint.js';
export { renderToLines, renderToString, type RenderStringOptions } from './string.js';
