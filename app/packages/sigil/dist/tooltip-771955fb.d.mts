import { Z as InputRouter, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { i as Box } from "./index-a4a06212.mjs";
/** Which side of the anchor the bubble goes on. */
type TooltipSide = "bottom" | "left" | "right" | "top";
interface TooltipOptions {
  /**
   * The part of the anchor the bubble points at, when that is not the whole of
   * it: a rectangle in cells, relative to the anchor's top-left corner, or
   * `undefined` where there is nothing in the anchor to point at, which hides the
   * bubble while keeping it. Defaults to the whole anchor.
   *
   * Asked after every layout, as the anchor's own box is, and in an effect -- so a
   * signal it reads moves a shown bubble the moment it is set, with nothing laid
   * out. That is how a treemap points at the tile under the pointer, which moves
   * with no layout at all. While the pointer is on the bubble, an `undefined`
   * keeps it where it was: moving onto the bubble leaves the part it pointed at,
   * and the bubble is hoverable.
   */
  area?: () => Box | undefined;
  /**
   * Draw the border with ASCII only. Defaults to what `unicodeSupported()` says,
   * which is the rule `note()` and the modal keep.
   */
  ascii?: boolean;
  /**
   * How long the anchor has to be hovered or focused before the bubble shows, in
   * milliseconds. Defaults to 500.
   *
   * The same wait for the pointer and the keyboard: it is what keeps a pointer
   * passing over a row of buttons, or a Tab passing through them, from drawing a
   * bubble at every stop. `0` shows it at once.
   */
  delay?: number;
  /**
   * A third reason to show the bubble, beside the pointer and the focus: shown
   * while it returns `true`, with neither. Asked in the effect that reads the
   * focus, so a signal it reads shows or hides the bubble the moment it is set.
   * `delay` still applies. While it returns `true`, Escape and `hide()` do nothing:
   * the app asked for the bubble to stay. That is how a line chart's pinned sample
   * keeps its readout once the focus has gone. Defaults to none.
   */
  hold?: () => boolean;
  /** The router hover and focus come from. */
  input: InputRouter;
  /** The widest the bubble may be, border included, in cells. Defaults to 40. */
  maxWidth?: number;
  /** The bubble's own props: a class. Geometry is the tooltip's, and is overwritten. */
  props?: ElementPropsWithout<"onLayout">;
  /**
   * Whether `--quiet` hides it. Defaults to following the process-wide request.
   *
   * `false` is how an app says this one is not chrome, which is the top of
   * `resolveOutput()`'s chain the way `MountOptions.quiet` is.
   */
  quiet?: boolean;
  /** The side it goes on when there is room. Defaults to `bottom`. */
  side?: TooltipSide;
  /**
   * What it says. Wraps at `maxWidth`. An empty string says nothing, and a bubble
   * with nothing to say is hidden rather than drawn as an empty box, until
   * `setText()` gives it words again. Escape sequences are dropped, as `note()`
   * drops them: colour is the bubble's, from its class.
   */
  text: string;
}
interface TooltipHandle {
  /**
   * Takes the tooltip off the anchor: the bubble, the timer, and every
   * subscription. Called for you when the component it was attached in unmounts.
   */
  dispose(): void;
  /** The bubble while it is shown, for an app or a test that wants to find it. */
  readonly element: Element | undefined;
  /** Hides it until the pointer and the focus have both left and come back, as Escape does. */
  hide(): void;
  /** Changes what it says, re-placing the bubble if it is shown. Escape sequences are dropped. */
  setText(value: string): void;
  /**
   * Whether the bubble is in the tree. Still `true` while the anchor is scrolled
   * out of view, where the bubble is kept hidden so that it comes back with the
   * anchor; `side` is what says it is not drawn.
   */
  readonly shown: boolean;
  /**
   * Where it was placed, which is `side` or the side it flipped to. `undefined`
   * until the layout has placed it, and while the anchor is out of view.
   */
  readonly side: TooltipSide | undefined;
}
/** Where a bubble goes, and which side that came to. */
interface TooltipPlacement {
  side: TooltipSide;
  /** The bubble's left edge, in the same coordinates as the boxes it was given. */
  x: number;
  /** The bubble's top edge. */
  y: number;
}
/**
 * Where a bubble of a given size goes beside an anchor, inside a screen.
 *
 * The main axis flips: the bubble goes on `side` where it fits, else on the
 * opposite side where that fits, and where neither does, on whichever has more
 * room -- the preferred one on a tie. The cross axis flips too: the bubble starts
 * where the anchor starts, and where that runs off the far edge it ends where the
 * anchor ends instead, which is what keeps it beside the anchor in a corner. Last,
 * it is clamped inside the screen, which only moves it when neither alignment
 * fits -- and then it may cover the anchor, because covering the anchor beats
 * being cut off.
 *
 * @param anchor - The anchor's box.
 * @param size - The bubble's size.
 * @param screen - What it has to stay inside: the box `fixed` resolves against.
 * @param side - The side it goes on when there is room.
 * @returns Where its top-left corner goes, and the side it ended up on.
 */
declare function placeTooltip(anchor: Box, size: {
  height: number;
  width: number;
}, screen: Box, side: TooltipSide): TooltipPlacement;
/**
 * Anchors a tooltip to an element.
 *
 * Shown after `delay` while the anchor is hovered -- which needs `mouse.motion`,
 * since without it nothing knows where the pointer is -- or while the focus is on
 * the anchor or inside it, which works with no mouse at all. Hidden the moment
 * neither is true. Escape hides it until both have left and one comes back.
 *
 * @param anchor - The element it describes. Its hooks are left alone.
 * @param opts - The router, the words, and where it goes.
 * @returns The handle.
 */
declare function attachTooltip(anchor: Element, opts: TooltipOptions): TooltipHandle;
export { attachTooltip as a, TooltipSide as i, TooltipOptions as n, placeTooltip as o, TooltipPlacement as r, TooltipHandle as t };