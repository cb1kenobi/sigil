import { t as ColorLevel } from "./color-support-fec34f01.mjs";
import { n as Color } from "./style-54b198e0.mjs";
import { q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State, x as Computed } from "./index-309d18b2.mjs";
import { a as Written } from "./control-08ac1fd1.mjs";
import { t as DescribeListViewOptions } from "./key-help-617fe9bd.mjs";
import { n as TooltipOptions } from "./tooltip-771955fb.mjs";
/**
 * A tooltip at the tile under the pointer: `attachTooltip()`'s options, with the
 * words worked out per tile.
 */
interface TreemapTooltip<T, K> extends Omit<TooltipOptions, "area" | "text"> {
  /**
   * What the bubble says over a tile, given what `onHover` is told about it: the
   * key and the item a click there would pick, and for a tile of gathered items
   * the whole list.
   */
  text: (key: K, item: T, gathered?: readonly T[]) => string;
}
interface TreemapProps<T, K = T> {
  /**
   * Draw with ASCII only, for a terminal that cannot draw block characters.
   * Defaults to what `unicodeSupported()` says, the rule the charts, the
   * collapsible and the tooltip keep.
   *
   * The map is then laid out in whole cells rather than half blocks, so a tile
   * is whole rows and a click, an arrow, `onHover` and the tooltip pick the tile
   * the cell shows. A tile of one item is `#` and a tile of many is `.` at colour
   * level 0; above it, a tile is its colour, with a tile of many dotted in the
   * second one. Each tile's last column is `|`, its last row `-` and their
   * corner `+`, and the current item is outlined in `+`, `-` and `|`. A name cut
   * short ends in `...`. The names are the app's, drawn as they are given.
   */
  ascii?: boolean;
  /**
   * An item's children, or `undefined` for an item that has none. Defaults to
   * none, which draws the root as one tile.
   *
   * Read when the map is laid out -- once per tree and size, not per frame -- and
   * only as deep as there is room to draw, so a tree of a hundred thousand items
   * costs what is on screen. An item's children are taken to be fixed: a tree
   * that changed is a new `root`. Largest first is cheapest, and any order is
   * sorted.
   */
  children?: (item: T) => readonly T[] | undefined;
  /**
   * The colour of an item's tile, at the colour level the frame is drawn at. An
   * RGB is degraded to the level by the library's quantizer; a palette index the
   * level can show is left as it is, which is how an app keeps sixteen hues of
   * its own choosing apart at 16 colours. Not called at level 0, where the map is
   * drawn as shapes in the terminal's own colours.
   *
   * A tile of many items -- an item drawn in one piece, or the small items of one
   * gathered together -- is a checker of this colour and a second, which is it
   * darkened, or at 16 colours its bright twin. A gathered tile is the colour that
   * covers the most size among what it gathers, unless `moreColor` says. The
   * outline of the current item is bright white, so no item should be; while the
   * map has the focus it is green, unless the map's `border-color` says otherwise,
   * and a green item is fine, since the band inside the outline keeps it apart.
   *
   * Called as the map paints, so a signal it reads repaints it. Defaults to one
   * blue for everything.
   */
  color?: (item: T, level: ColorLevel) => Color;
  /**
   * The item marked with an outline, as its key, or the state that holds it -- the
   * shape `ListView`'s `current` has. A click writes it, so a `Computed` is
   * refused. An item with no tile of its own outlines what it was drawn in: the
   * tile it was gathered into, or the tile of an ancestor drawn in one piece --
   * which takes `parent` to find. The root is the whole map and is not outlined. The outline is the map's
   * `border-color`: bright white where nothing sets one, and green while the map
   * has the focus, which is how a reader tells where the arrows go. Only the
   * colour changes, so at colour level 0 the two look the same.
   */
  current?: Written<K> | State<K | undefined>;
  /**
   * What to say where there is no map: no root, or a root of no size. A function
   * is called as the map paints, so a signal it reads -- a scan's progress -- is
   * followed. Lines are centred. Defaults to "Nothing to show".
   */
  empty?: string | (() => string);
  /**
   * What identifies an item, which `current` holds. Defaults to the item itself.
   */
  key?: (item: T) => K;
  /**
   * The name written on an item's tile, on its first whole row where the tile is
   * wide enough. Defaults to the item itself for a string or a number, and no
   * name otherwise. Drawn as plain text on one line: an escape sequence in it is
   * removed whole, so a style in it is dropped and a tab is a space. A tile's
   * colour is `color`'s.
   */
  label?: (item: T) => string;
  /**
   * The colour of a tile of gathered items, given them, largest first, and the
   * level -- for an app that knows better than adding up `color` over them, as one
   * whose items each carry a mix of kinds does. Degraded and drawn as `color`'s
   * answer is, and called when it would be.
   */
  moreColor?: (items: readonly T[], level: ColorLevel) => Color;
  /**
   * The name written on a tile of gathered items, given them, largest first, and
   * the columns there are for it. Defaults to `37 more`, or `+37` where that does
   * not fit. Drawn as `label` is, as plain text on one line.
   */
  moreLabel?: (items: readonly T[], room: number) => string;
  /**
   * Called on Enter, with the map focused, with the key `current` holds -- while
   * the map outlines something for it, so not for the root or a key the map does
   * not hold. A double click on a tile calls it too, as on a list: the first click
   * picks the tile and the second activates as Enter would, without picking it
   * again. What it does is the app's: the disk usage example maps that directory,
   * which is writing a new `root`. Without it, Enter is not the map's, and reaches
   * what is around it, and a double click is two picks.
   */
  onActivate?: (key: K) => void;
  /**
   * Called when the pointer moves onto another tile, with what a click there
   * would pick -- the item's key and the item, and for a tile of gathered items
   * the largest of them and the whole list as `gathered` -- and with `undefined`
   * twice when it moves off every tile or leaves the map. `current` does not
   * move. A tile picked out of the layout a click reads, so the two never
   * disagree about the cell between two tiles.
   *
   * Needs the router's `mouse.motion`, which is what reports the pointer with no
   * button held: without it nothing is reported, a drag included, the rule
   * `:hover` keeps. Followed from the pointer's reports, as `:hover` is, so a new
   * root under a pointer that is not moving is reported at its next report.
   */
  onHover?: (key: K | undefined, item: T | undefined, gathered?: readonly T[]) => void;
  /**
   * Called when a tile is picked -- a left click on it, or an arrow key (or, with
   * `vim`, its letter) moving onto it -- after `current` has moved to it, with the item's key and the item. A
   * tile of gathered items picks the largest of them, and hands over the whole
   * list as `gathered`.
   */
  onPick?: (key: K, item: T, gathered?: readonly T[]) => void;
  /**
   * The key of an item's parent, or `undefined` at the top. Lets an item that has
   * no tile of its own -- one deep inside a tile drawn in one piece -- outline the
   * tile it is in; without it, only an item with a tile, or one gathered straight
   * into a tile of gathered items, is outlined.
   */
  parent?: (key: K) => K | undefined;
  /**
   * The element's own props: a size, a class, `flex-grow`. The map is focusable,
   * which `focusable: false` here takes back, along with its keys. Its
   * `border-color` is the outline's colour: `.sigil-treemap:focus` colours the
   * focused outline, and `.sigil-treemap` from a theme or the app colours both.
   */
  props?: ElementPropsWithout<"onKey" | "onMouse">;
  /**
   * The tree: its root item, or a `State`, a `Computed` or a function that gives
   * it. `undefined` is nothing to draw. A new root is laid out again; the same
   * root at the same size is not. A signal is told apart by being one, not by
   * having a `get()`, so a node with a `get` method of its own is a node.
   */
  root: T | undefined | State<T> | State<T | undefined> | Computed<T> | Computed<T | undefined> | (() => T | undefined);
  /**
   * An item's size, in any unit. Nothing above `0` takes no room at all. An item
   * with children is divided among them by theirs, so its own size only decides
   * its share beside its siblings.
   */
  size: (item: T) => number;
  /**
   * A tooltip beside the tile under the pointer, saying what `text` says of it.
   * It is `attachTooltip()` on the map with its `area` at the tile, so it shows
   * after `delay`, flips where there is no room, and needs the router's
   * `mouse.motion`, as `onHover` does; once shown it moves from tile to tile with
   * the pointer, stays while the pointer is on it, and goes when the pointer has
   * left both the map and the bubble. Taken off with the
   * component it was built in. Defaults to none.
   */
  tooltip?: TreemapTooltip<T, K>;
  /**
   * `h`, `j`, `k` and `l` to move as Left, Down, Up and Right do, which is vim's
   * spelling: the letters `vim` gives a list (`j`, `k`) and a tree (`h`, `l` as
   * well), all four here because the map moves four ways. Off by default, as
   * theirs is: a letter the map takes is one the app cannot bind while the map
   * has the focus.
   */
  vim?: boolean;
}
/**
 * A treemap of a tree, filling the box the layout gives it.
 *
 * A `raw` element built with `trackedRaw()`, so what its paint reads -- the root,
 * `current`, `empty`, the colours and the names -- is what it repaints for. The
 * layout is kept for as long as the root and the size are the same, so moving
 * `current` repaints over the same rectangles. It asks for 40 columns by 12 rows
 * and takes whatever the layout gives it, down to nothing; `flex-grow: 1` is how
 * to have it fill a panel.
 *
 * It is focusable. With the focus, the arrow keys move `current` to the tile next
 * to it that way ({@link treemapNeighbor}), as a click on that tile would -- and
 * `h`, `j`, `k` and `l` with `vim` -- and Enter calls `onActivate`, as a double
 * click on a tile does; `describeTreemap()` lists them for a footer. The outline
 * is the map's `border-color`, which the framework sheet makes green while it has
 * the focus, and bright white where nothing sets one.
 *
 * @param props - The tree, how it is read, and what is marked.
 * @returns The element: `.sigil-treemap`.
 */
declare function Treemap<T, K = T>(props: TreemapProps<T, K>): Element;
/** Where a treemap's keys are described, which is the whole of what is asked of a router. */
interface TreemapDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * Describes a treemap's keys to a router, for a key-help footer.
 *
 * Scoped to the map, which is the element whose focus makes the keys apply: the
 * four arrows, `k`/`j`/`h`/`l` where it is `vim` -- on the arrows' line, as `move`
 * -- and Enter where the map has an `onActivate`. Enter is `open` unless
 * the options after the maps say what it does, as `describeListView()`'s are
 * given: `describeTreemap(input, map, { activate: 'map it' })`.
 *
 * @param router - What to describe the keys to.
 * @param maps - Hosts that `Treemap()` returned, optionally followed by the
 *   options, which apply to every one of them.
 * @returns Takes every description back off.
 */
declare function describeTreemap(router: TreemapDescriber, ...maps: readonly Element[] | readonly [...maps: Element[], options: DescribeListViewOptions]): () => void;
export { describeTreemap as i, TreemapDescriber as n, TreemapProps as r, Treemap as t };