import { t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** How the position is written: one dot per page, `2/5`, or both. */
type PageIndicatorStyle = "both" | "dots" | "numeric";
interface PageIndicatorOptions extends StyledOptions {
  /**
   * The dot for the current page. Defaults to `●`, or `*` where `ascii` is on.
   * One holding a control character is refused with a `TypeError`.
   */
  active?: string;
  /**
   * Draw with ASCII only. Defaults to what `unicodeSupported()` says of `env` and
   * `platform`, since the default dots are not safe where box drawing is not.
   */
  ascii?: boolean;
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * How the numeric form is written, given the page **counting from one** and
   * how many there are. Defaults to `2/5`, which is not prose and so is not in
   * the catalog; this is where `Page 2 of 5` in another language goes. A style in
   * what it returns is dropped: the indicator is coloured by its role, not by a string.
   */
  format?: (page: number, pages: number) => string;
  /**
   * The dot for every other page. Defaults to `○`, or `.` where `ascii` is on.
   * One holding a control character is refused with a `TypeError`.
   */
  inactive?: string;
  /**
   * The most pages that are drawn as dots. Defaults to 10.
   *
   * Past it there is no row of dots that fits beside anything, and one that
   * wrapped would be a different shape on every terminal width, so the indicator
   * is the number alone -- whatever `style` said.
   */
  maxDots?: number;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** Defaults to `dots`. */
  style?: PageIndicatorStyle;
}
interface PaginatorOptions {
  /** The page to start on, counting from zero. Defaults to 0. */
  page?: number;
  /** How many items a page holds, at least 1. Defaults to 10. */
  perPage?: number;
  /** How many items there are in all. Defaults to 0. */
  total?: number;
}
/**
 * What a paginator reads, as signals.
 *
 * These are the whole of the state. Everything else -- the number of pages, where
 * the current one starts, whether there is a next -- is a function of the three,
 * so a view that reads them cannot disagree with the facade over them.
 */
interface PaginatorState {
  /** The current page, counting from zero. May be written past the end; reads clamp it. */
  page: State<number>;
  perPage: State<number>;
  total: State<number>;
}
interface Paginator {
  /** The index after the last item on the current page. */
  readonly end: number;
  /** Goes to the first page. Returns whether that moved. */
  first(): boolean;
  /** The indicator as a string. */
  indicator(opts?: PageIndicatorOptions): string;
  /** Goes to a page, counting from zero, clamped. Returns whether that moved. */
  goTo(page: number): boolean;
  /** Goes to the last page. Returns whether that moved. */
  last(): boolean;
  /** Goes to the next page, if there is one. Returns whether that moved. */
  next(): boolean;
  /** Whether this is the first page. */
  readonly onFirstPage: boolean;
  /** Whether this is the last page. There is always at least one. */
  readonly onLastPage: boolean;
  /** The current page, counting from zero. Assigning clamps it. */
  page: number;
  /** How many pages there are, at least 1. */
  readonly pages: number;
  /** How many items a page holds. Assigning keeps the first item on screen. */
  perPage: number;
  /** Goes to the previous page, if there is one. Returns whether that moved. */
  previous(): boolean;
  /** The items on the current page. */
  slice<T>(items: readonly T[]): T[];
  /** The index of the first item on the current page. */
  readonly start: number;
  /** The signals behind it, for a view to read. */
  readonly state: PaginatorState;
  /** How many items there are in all. Assigning keeps the page in range. */
  total: number;
}
/**
 * How many pages there are.
 *
 * Never fewer than one, for the reason `Math.ceil(0 / n)` is the wrong answer: a
 * result set with nothing in it is still a screen, and `1/1` is what it reads as.
 *
 * @param total - How many items.
 * @param perPage - How many to a page.
 * @returns The pages.
 */
declare function pageCount(total: number, perPage: number): number;
/**
 * Puts a page in range.
 *
 * @param page - A page, counting from zero.
 * @param pages - How many pages there are.
 * @returns The page, between 0 and the last.
 */
declare function clampPage(page: number, pages: number): number;
/**
 * Where a page sits among the items.
 *
 * @param page - The page, counting from zero.
 * @param perPage - How many to a page.
 * @param total - How many items there are.
 * @returns The first item's index and the end, which is exclusive.
 */
declare function pageBounds(page: number, perPage: number, total: number): {
  end: number;
  start: number;
};
/**
 * The signals for a paginator.
 *
 * @param opts - Where to start, and how much there is.
 * @returns The state.
 */
declare function paginatorState(opts?: PaginatorOptions): PaginatorState;
/**
 * Page state as a signal, with the arithmetic done.
 *
 * Every read goes through the signals, so one made inside an effect or a
 * computed is tracked and a view of it redraws when the page turns. Writes keep
 * the page in range: a `total` that shrinks takes the page with it, once, rather
 * than leaving a stored page past the end that a later growth would spring back
 * to. A `perPage` that changes keeps the **first item on the page** on screen,
 * which is the page that item is on now.
 *
 * @param opts - Where to start, and how much there is.
 * @returns The paginator.
 */
declare function createPaginator(opts?: PaginatorOptions): Paginator;
/**
 * Builds the element tree for an indicator that is already decided.
 *
 * @param page - The page, counting from zero.
 * @param pages - How many pages there are.
 * @param opts - The style and the glyphs.
 * @returns The tree, and the room it takes.
 * @throws If a dot holds a control character.
 */
declare function pageIndicatorView(page: number, pages: number, opts?: PageIndicatorOptions): {
  element: Element;
  width: number;
};
/**
 * Where you are in a run of pages: `● ○ ○`, `2/5`, or both.
 *
 * Dots are one per page, the current one in the accent role and the rest muted,
 * so the position survives without colour as the filled dot against the hollow
 * ones. Past `maxDots` pages the dots give way to the number, because a row of
 * forty dots says nothing a number does not say better.
 *
 * Like `table()` it returns a string and the caller does the writing.
 *
 * @param page - The current page, counting from zero.
 * @param pages - How many pages there are.
 * @param opts - The style and the glyphs.
 * @returns The indicator, with no trailing newline.
 */
declare function pageIndicator(page: number, pages: number, opts?: PageIndicatorOptions): string;
/**
 * An indicator that follows a paginator, as an element tree.
 *
 * It reads the state inside an effect, so it redraws when the page turns, when
 * the total changes the number of pages, and when the page size does -- and, being
 * a function of the signals alone, it cannot show a page the paginator is not on.
 *
 * @param state - What it reads.
 * @param opts - The style and the glyphs.
 * @returns The tree.
 * @throws If a dot holds a control character.
 */
declare function paginatorView(state: PaginatorState, opts?: PageIndicatorOptions): Element;
export { PaginatorState as a, pageBounds as c, pageIndicatorView as d, paginatorState as f, PaginatorOptions as i, pageCount as l, PageIndicatorStyle as n, clampPage as o, paginatorView as p, Paginator as r, createPaginator as s, PageIndicatorOptions as t, pageIndicator as u };