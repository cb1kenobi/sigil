import { n as ElementProps, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
/** Which end of the pane the edge is on. */
type PaneEdge = "end" | "start";
interface PaneProps {
  /**
   * Draw the edge with ASCII only. Defaults to what `unicodeSupported()` says,
   * which is the rule the rest of the components keep.
   */
  ascii?: boolean;
  /** The content, for a template, which passes it here rather than as arguments. */
  children?: Element | readonly Element[];
  /** Extra classes for the pane, beside `sigil-pane`. */
  class?: string;
  /**
   * Whether the pane is collapsed to nothing.
   *
   * A boolean is where it starts. A `State<boolean>` is the state itself, so an
   * app can keep it, and one that writes it collapses and opens the pane. Only
   * meaningful for a `collapsible` pane.
   */
  collapsed?: boolean | State<boolean>;
  /**
   * Whether the pane may be collapsed to zero cells: by a drag below half of
   * `min`, by double-clicking the edge, or by `collapse()`.
   */
  collapsible?: boolean;
  /** Which end of the pane the edge is on. Defaults to `end`. */
  edge?: PaneEdge;
  /** The most cells the pane may take. Defaults to no limit. */
  max?: number;
  /** The fewest cells the pane may take, short of collapsed. Defaults to 1. */
  min?: number;
  /** The pane's own props. They win over the defaults. */
  props?: ElementProps;
  /**
   * How many cells the pane takes along the parent's main axis.
   *
   * It is clamped to `min` and `max` wherever it is read, so a state an app wrote
   * out of range draws in range. It is not clamped in the state: the state is the
   * app's, and a terminal that is wide again should find the pane as it was left.
   */
  size: number | State<number>;
}
/** What an app holds a pane by: the numbers behind it, and the moves a drag makes. */
interface PaneControl {
  /**
   * Collapses the pane to zero cells, and hands them to its neighbour.
   *
   * Nothing for a pane that is not `collapsible`. Its `size` is kept, so
   * {@link PaneControl.expand} opens it as it was.
   */
  collapse(): void;
  /** Whether the pane is collapsed. */
  readonly collapsed: State<boolean>;
  /** The edge element: what is focused, and what a drag is on. */
  readonly edge: Element;
  /** Opens a collapsed pane to the size it had. */
  expand(): void;
  /**
   * Moves the edge so the pane takes `size` cells, in the way a drag would.
   *
   * The same clamping as a drag: the pane's `min` and `max`, and the limits of its
   * neighbour. A collapsible pane asked for fewer than half its `min` collapses.
   *
   * @param size - The cells to ask for.
   * @returns The cells it took, which is `0` for a collapsed pane.
   */
  resize(size: number): number;
  /** The size the pane returns to when it is not collapsed. */
  readonly size: State<number>;
  /** Collapses an open pane and opens a collapsed one. */
  toggle(): void;
}
/**
 * The control of a pane.
 *
 * Reached by the host rather than returned beside it, which is how `scrollControl()`
 * and `tabsActive()` hand out what a component holds: a template interpolates the
 * element and has nowhere to put a second return value.
 *
 * @param host - What `Pane()` returned.
 * @returns The control, or `undefined` for an element no pane built.
 */
declare function paneControl(host: Element): PaneControl | undefined;
/**
 * Builds a pane.
 *
 * @param props - The size, its limits, the edge, and the host's own props.
 * @param children - What goes inside.
 * @returns The host. Its {@link PaneControl} is `paneControl(host)`.
 */
declare function Pane(props: PaneProps, ...children: Element[]): Element;
export { paneControl as a, PaneProps as i, PaneControl as n, PaneEdge as r, Pane as t };