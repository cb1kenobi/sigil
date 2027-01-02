import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { t as Choice } from "./prompt-choice-38fe980e.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
/** One pair: what a cell of the grid stands for, and what the answer is a list of. */
interface GridCell<R = string, C = string> {
  /** The `value` of the column the cell is in. */
  column: C;
  /** The `value` of the row the cell is in. */
  row: R;
}
interface GridMultiselectOptions<R = string, C = string> extends PromptOptions, AccessibleOptions {
  /**
   * What goes across the top. A column is what `multiselect()` takes for a choice:
   * a string, or `{ label, value }` with a `hint` or `description`, shown on the line
   * under the grid while the cursor is in the column, a `short` for the answer
   * once it is settled, and `disabled` to take every cell in it off offer. A
   * column that is `selected` starts with every cell on offer in it ticked.
   * Two columns may not hold one `value`: `disabled` and `selected` name a column
   * by it.
   */
  columns: readonly (Choice<C> | string)[];
  /**
   * Whether to say how many cells are ticked, on a line under the grid:
   * `3 selected`, or `3 of 6 selected` when `max` is given. Defaults to `false`.
   */
  count?: boolean;
  /**
   * The pairs that do not exist: a macOS build for `ia32`. Such a cell is skipped
   * by the cursor, drawn as `-`, never ticked -- `selected` and a starting answer
   * included -- and left alone by a heading and by `a`. `reason` is what the
   * numbered list says about it, since a drawn cell has nowhere to say it.
   * A row or column that no `value` names is refused.
   */
  disabled?: readonly (GridCell<R, C> & {
    reason?: string;
  })[];
  /**
   * Whether the cursor wraps from one end of a line to the other. Defaults to
   * `true`; `false` stops it at the first and last place in the row or column it
   * is moving along.
   */
  loop?: boolean;
  /** Refuse more than this many cells. Unlimited if omitted. */
  max?: number;
  /** Refuse fewer than this many. Defaults to 0, or 1 when `required`. */
  min?: number;
  /** Refuse an empty selection. Defaults to `false`. Same as `min: 1`. */
  required?: boolean;
  /**
   * What goes down the side. The same as `columns`: a string, or a choice, and
   * two rows may not hold one `value`.
   */
  rows: readonly (Choice<R> | string)[];
  /**
   * The cells that start ticked, on top of any row or column that is `selected`.
   * A cell that is disabled is never ticked. A row or column that no `value` names
   * is refused.
   */
  selected?: readonly GridCell<R, C>[];
  /**
   * Whether a heading can be ticked. Defaults to `true`. `false` makes the headings
   * headings: the cursor never lands on one, and only the cells can be ticked.
   */
  selectableHeadings?: boolean;
  /**
   * An answer to start from: exactly the cells on offer whose pair is in it start
   * ticked, and every `selected` is ignored -- what `multiselect()` does with one.
   * A pair no cell holds is dropped.
   */
  value?: readonly GridCell<R, C>[];
}
/**
 * Asks for any number of the pairs of a grid.
 *
 * @param opts - What to ask and what to offer.
 * @returns The ticked pairs, row by row and left to right.
 */
declare function gridMultiselect<R = string, C = string>(opts: GridMultiselectOptions<R, C>): Promise<GridCell<R, C>[]>;
export { GridMultiselectOptions as n, gridMultiselect as r, GridCell as t };