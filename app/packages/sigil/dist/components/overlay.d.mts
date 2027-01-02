import { G as BindingHelp, Z as InputRouter, t as Element } from "../index-3696d4eb.mjs";
/**
 * The outermost ancestor: the box a `fixed` element resolves against, and the one
 * that is laid out.
 *
 * @param element - Anything in the tree.
 * @returns The root of that tree, which is `element` itself when it has no parent.
 */
export declare function rootOf(element: Element): Element;
/**
 * A blank fill over the whole padding box of the element it is appended to, and
 * its background under that element's border.
 *
 * A box with no background paints nothing in its empty cells, and a background
 * colour is no answer, because it is dropped at colour level 0 -- so what is under
 * an overlay would show between its words for a user who asked for no colour.
 * Blank cells are counted as drawn, so this hides what is under it at every level,
 * in the terminal's own colours. Nothing is declared for it in the sheet; the
 * class is the hook for a theme that wants a colour behind the overlay, and the
 * fill reads its own style so that one rule reaches it.
 *
 * The border is outside the padding box and was painted before this fill, as
 * glyphs that keep the background already in their cells -- which, over the app,
 * is the app's: a dialog over a coloured panel had a border on that colour, and
 * over half blocks some of its cells did and some did not. So the fill restyles
 * the border's cells to its own background, keeping the glyphs, and the overlay's
 * background wins under its border as it does inside it. A box with a background
 * of its own is left alone: that one is already under its border.
 *
 * Append it **first**, so that everything else is painted over it.
 *
 * @param className - The hook, such as `sigil-modal-fill`.
 * @returns The element to append.
 */
export declare function opaqueFill(className: string): Element;
/** One overlay that holds a router's input: a dialog, or an open menu. */
interface InputLayer {
  /** What it drew. A layer below asks it whether the focus is inside it. */
  readonly element: Element;
  /**
   * Whether the focus lives inside it, which a dialog's does and a menu's does
   * not: a menu leaves the focus where it was and takes the keys with a binding.
   * A dialog closing under it hands the focus to the nearest trap below.
   */
  readonly trap: boolean;
}
/** What {@link holdInput} hands back. */
interface InputHold {
  /**
   * Lists a key this layer answers itself, in the key-help footer, while it holds the keys.
   *
   * What `InputRouter.bindings()` reads instead of the app's own entries for as
   * long as a layer is held, since the layer's binding takes every key before they
   * are reached.
   *
   * @param keys - The key, as a spec.
   * @param help - What to list it as.
   * @returns Removes the listing.
   */
  describe(keys: string, help: BindingHelp): () => void;
  /** Whether this is the layer on top, which is the only one that answers a key. */
  isTop(): boolean;
  /** The nearest trap still held on the router, once this one is released. */
  nearestTrap(): InputLayer | undefined;
  /** Takes it off the list. Doing it twice does nothing. */
  release(): void;
}
/**
 * Puts an overlay on top of a router's input.
 *
 * A list per router rather than module state, so two routers do not share one.
 * Each overlay registers its own binding and answers only while it is on top, so
 * a lower one's binding runs, stands aside, and leaves the key for the upper one.
 *
 * @param input - The router.
 * @param layer - What is being put on top.
 * @returns The hold, which says whether it is still on top and takes it off.
 */
export declare function holdInput(input: InputRouter, layer: InputLayer): InputHold;
/**
 * The layer on top of a router's input, if anything is held.
 *
 * What a key-opened overlay asks before it opens over another: a context menu's
 * key reaching an element under a dialog is not that element's to answer.
 *
 * @param input - The router.
 * @returns The top layer, or `undefined`.
 */
export declare function topLayer(input: InputRouter): InputLayer | undefined;
export type { InputHold, InputLayer };