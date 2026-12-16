/**
 * A grid of checkboxes: one set of values across the top, another down the side,
 * and a cell for every pair.
 *
 * ```js
 * const targets = await gridMultiselect({
 *   message: 'Targets',
 *   columns: ['linux', 'macos', 'windows'],
 *   rows: ['x64', 'arm64'],
 *   disabled: [{ row: 'arm64', column: 'windows' }],
 *   count: true,
 * });
 * // [{ row: 'x64', column: 'linux' }, { row: 'arm64', column: 'macos' }, ...]
 * ```
 *
 * The arrows move over the cells, Space ticks the one under the cursor, and Enter
 * accepts. A heading is a cell of its own for the cursor: Space on one ticks every
 * cell on offer in its row or column, or clears them if they are all ticked, and
 * its box says which of none, some and all it is. The answer is the ticked pairs,
 * row by row.
 */

import { box, type Element, text as textNode, toDisplayText } from '../element/index.js';
import { __, __n } from '../i18n/index.js';
import { terminal as defaultTerminal } from '../terminal/index.js';
import { stringWidth } from '../width/index.js';
import { truncate } from '../wrap/index.js';
import {
  type AccessibleOptions,
  type Choice,
  type ChoiceEntry,
  listWindow,
  multiselect,
  PROMPT_SYMBOLS,
  promptAnswered,
  promptAnswerSlot,
  promptAsLines,
  promptBuiltRows,
  promptChoice,
  promptCountComplaint,
  promptFooter,
  promptHeadLine,
  promptHeadWidths,
  promptKeys,
  promptNote,
  type PromptOptions,
  PromptError,
  promptSameValue,
  promptValue,
  runPrompt,
  separator,
  setPromptNote,
} from './prompt.js';

/** The box of a heading with some of its cells ticked and some not. */
const PARTIAL = '◐';

/** What an unavailable cell is drawn as: ASCII, so that no font and no charset has to have it. */
const UNAVAILABLE = '-';

/** The columns between one column of the grid and the next. */
const GAP = 2;

/** One pair: what a cell of the grid stands for, and what the answer is a list of. */
export interface GridCell<R = string, C = string> {
  /** The `value` of the column the cell is in. */
  column: C;
  /** The `value` of the row the cell is in. */
  row: R;
}

export interface GridMultiselectOptions<R = string, C = string>
  extends PromptOptions, AccessibleOptions {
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
  disabled?: readonly (GridCell<R, C> & { reason?: string })[];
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

/** How much of a line of cells is ticked. */
type State = 'all' | 'none' | 'some';

/** A place the cursor can be: a cell, or a heading when a row or column is `-1`. */
interface Place {
  column: number;
  row: number;
}

/** The elements one place on the grid is drawn as, and nothing else. */
interface Slot {
  box: Element;
  mark: Element;
  pointer: Element;
}

/** A heading's slot: the pointer and the box, then the label. */
interface HeadSlot extends Slot {
  label: Element;
}

/** One row of the grid as it is drawn, built when it comes on screen. */
interface RowView {
  /** The cells, in column order. */
  cells: Slot[];
  /** The blank before the first column, which is where the head row draws `‹`. */
  edge: Element;
  head: HeadSlot;
  row: Element;
}

/**
 * Builds the pointer and the box of one place.
 *
 * Both are always there, the pointer hidden where it is not the cursor, for the
 * reason `select()` records: hidden content still takes its space, so the box does
 * not move when the cursor arrives.
 *
 * @returns The slot.
 */
function slot(): Slot {
  const pointer = textNode(PROMPT_SYMBOLS.cursor, {
    'flex-shrink': 0,
    'margin-right': 1,
    visibility: 'hidden',
  });
  const mark = textNode(PROMPT_SYMBOLS.off, {
    class: 'sigil-choice-mark',
    'flex-shrink': 0,
  });
  return { box: box({ 'flex-shrink': 0 }, pointer, mark), mark, pointer };
}

/**
 * Builds a heading: a slot and the label after it.
 *
 * @param width - The columns of the whole heading, which is what lines the next one up.
 * @param gap - The columns after it, before the next column.
 * @returns The heading.
 */
function headSlot(width: number, gap: number): HeadSlot {
  const { mark, pointer } = slot();
  const label = textNode('', {
    class: 'sigil-choice-group sigil-heading',
    'flex-shrink': 0,
    'margin-left': 1,
    'white-space': 'nowrap',
  });
  return {
    box: box({ 'flex-shrink': 0, 'margin-right': gap, width }, pointer, mark, label),
    label,
    mark,
    pointer,
  };
}

/**
 * The cells on offer in a row or a column, as indexes into the grid.
 *
 * @param indexes - Every cell of the line.
 * @param offered - Whether a cell is on offer.
 * @returns Those that are.
 */
function onOffer(indexes: readonly number[], offered: (i: number) => boolean): number[] {
  return indexes.filter(offered);
}

/**
 * The rows or columns of an options list as choices, refusing two with one value.
 *
 * @param message - The question, for the refusal.
 * @param what - `row` or `column`.
 * @param entries - What the caller wrote.
 * @returns The choices, or why there are none.
 */
function headings<T>(
  message: string,
  what: 'column' | 'row',
  entries: unknown
): Choice<T>[] | PromptError {
  if (!Array.isArray(entries)) {
    return new PromptError(`"${message}" has ${what}s that are not a list`);
  }
  const out: Choice<T>[] = [];
  for (const entry of entries as (Choice<T> | string)[]) {
    // a type that forbids one does not stop a caller who has no types
    if (typeof entry === 'object' && entry !== null && 'separator' in (entry as object)) {
      return new PromptError(`"${message}" has a separator among its ${what}s`);
    }
    const choice = promptChoice<T>(entry);
    const value = promptValue(choice);
    if (out.some((other) => promptSameValue(promptValue(other), value))) {
      return new PromptError(`"${message}" has two ${what}s with the same value`);
    }
    out.push(choice);
  }
  return out;
}

/**
 * Asks for any number of the pairs of a grid.
 *
 * @param opts - What to ask and what to offer.
 * @returns The ticked pairs, row by row and left to right.
 */
export function gridMultiselect<R = string, C = string>(
  opts: GridMultiselectOptions<R, C>
): Promise<GridCell<R, C>[]> {
  const rowsRead = headings<R>(opts.message, 'row', opts.rows);
  if (rowsRead instanceof PromptError) {
    return Promise.reject(rowsRead);
  }
  const columnsRead = headings<C>(opts.message, 'column', opts.columns);
  if (columnsRead instanceof PromptError) {
    return Promise.reject(columnsRead);
  }
  const rowChoices: Choice<R>[] = rowsRead;
  const columnChoices: Choice<C>[] = columnsRead;

  const rowCount = rowChoices.length;
  const columnCount = columnChoices.length;
  const cellAt = (r: number, c: number): number => r * columnCount + c;
  const rowOf = (cell: number): number => Math.floor(cell / columnCount);
  const columnOf = (cell: number): number => cell % columnCount;
  const cellCount = rowCount * columnCount;

  // a pair names its row and column by value, and a name nothing holds is a typo
  // that would otherwise do nothing and say nothing
  const rowNamed = (value: unknown): number =>
    rowChoices.findIndex((choice) => promptSameValue(promptValue(choice), value));
  const columnNamed = (value: unknown): number =>
    columnChoices.findIndex((choice) => promptSameValue(promptValue(choice), value));

  const off = new Set<number>();
  const reasons = new Map<number, string>();
  for (const [i, entry] of (Array.isArray(opts.disabled) ? opts.disabled : []).entries()) {
    const r = rowNamed(entry?.row);
    const c = columnNamed(entry?.column);
    if (r === -1 || c === -1) {
      return Promise.reject(
        new PromptError(
          `"${opts.message}" has a disabled pair (${i}) naming a ${r === -1 ? 'row' : 'column'} it does not offer`
        )
      );
    }
    off.add(cellAt(r, c));
    if (typeof entry.reason === 'string' && entry.reason) {
      reasons.set(cellAt(r, c), entry.reason);
    }
  }
  for (let i = 0; i < cellCount; i++) {
    const row = rowChoices[rowOf(i)] as Choice<R>;
    const column = columnChoices[columnOf(i)] as Choice<C>;
    if (row.disabled || column.disabled) {
      off.add(i);
      const why = [row, column].map((c) => c.disabled).find((d) => typeof d === 'string' && d);
      if (typeof why === 'string' && !reasons.has(i)) {
        reasons.set(i, why);
      }
    }
  }
  const offered = (i: number): boolean => !off.has(i);

  const rowCells = (r: number): number[] =>
    Array.from({ length: columnCount }, (_, c) => cellAt(r, c));
  const columnCells = (c: number): number[] =>
    Array.from({ length: rowCount }, (_, r) => cellAt(r, c));

  const min = opts.min ?? (opts.required ? 1 : 0);
  const max = opts.max ?? Number.POSITIVE_INFINITY;

  // asked rather than compared, since every comparison with `NaN` is false
  if (!Number.isInteger(min) || min < 0 || (max !== Infinity && !Number.isInteger(max))) {
    return Promise.reject(
      new PromptError(`"${opts.message}" has a min or max that is not a whole number`)
    );
  }
  if (min > max) {
    return Promise.reject(new PromptError(`"${opts.message}" has a min greater than its max`));
  }

  // what starts ticked: a starting answer replaces every `selected`, and nothing
  // that is not on offer is ever ticked
  const start = new Set<number>();
  const given = Array.isArray(opts.value) ? opts.value : undefined;
  if (given) {
    for (const pair of given) {
      const r = rowNamed(pair?.row);
      const c = columnNamed(pair?.column);
      if (r !== -1 && c !== -1) {
        start.add(cellAt(r, c));
      }
    }
  } else {
    for (const [i, pair] of (Array.isArray(opts.selected) ? opts.selected : []).entries()) {
      const r = rowNamed(pair?.row);
      const c = columnNamed(pair?.column);
      if (r === -1 || c === -1) {
        return Promise.reject(
          new PromptError(
            `"${opts.message}" has a selected pair (${i}) naming a ${r === -1 ? 'row' : 'column'} it does not offer`
          )
        );
      }
      start.add(cellAt(r, c));
    }
    for (let r = 0; r < rowCount; r++) {
      if (rowChoices[r]?.selected) {
        rowCells(r).forEach((i) => start.add(i));
      }
    }
    for (let c = 0; c < columnCount; c++) {
      if (columnChoices[c]?.selected) {
        columnCells(c).forEach((i) => start.add(i));
      }
    }
  }

  // what is ticked, and for each row and column how many of its cells are on offer
  // and how many of those are ticked -- counted as cells change, so that the box of
  // a heading is read in one step and a key costs what the screen does, not what the
  // grid does
  const ticked = new Set<number>();
  const rowLive = Array.from({ length: rowCount }, () => 0);
  const columnLive = Array.from({ length: columnCount }, () => 0);
  const rowOn = Array.from({ length: rowCount }, () => 0);
  const columnOn = Array.from({ length: columnCount }, () => 0);
  let firstOffered: number | undefined;
  for (let i = 0; i < cellCount; i++) {
    if (offered(i)) {
      firstOffered ??= i;
      rowLive[rowOf(i)]++;
      columnLive[columnOf(i)]++;
    }
  }

  /** Ticks or clears a cell on offer, and keeps the counts. */
  function tick(i: number, on: boolean): void {
    if (ticked.has(i) === on) {
      return;
    }
    const by = on ? 1 : -1;
    if (on) {
      ticked.add(i);
    } else {
      ticked.delete(i);
    }
    rowOn[rowOf(i)] += by;
    columnOn[columnOf(i)] += by;
  }

  for (const i of start) {
    if (offered(i)) {
      tick(i, true);
    }
  }

  // a grid with nothing in it and a grid with nothing on offer are the same
  // question to the person at the keyboard
  if (firstOffered === undefined) {
    return Promise.reject(new PromptError(`"${opts.message}" has no cells to offer`));
  }

  const label = (choice: Choice<unknown>): string => choice.label;
  const pairOf = (i: number): GridCell<R, C> => ({
    column: promptValue(columnChoices[columnOf(i)] as Choice<C>),
    row: promptValue(rowChoices[rowOf(i)] as Choice<R>),
  });

  if (promptAsLines(opts)) {
    // one numbered list, a row at a time under a heading that names its numbers, so
    // that ticking a whole row is one reply -- `x64 (1-3)` -- as it is for a group.
    // A column is not a run of numbers, so there is no heading to give it
    const entries: ChoiceEntry<GridCell<R, C>>[] = [];
    let numbered = 0;
    for (let r = 0; r < rowCount; r++) {
      const cells = rowCells(r);
      const count = cells.filter(offered).length;
      const first = numbered + 1;
      numbered += count;
      const name = label(rowChoices[r] as Choice<R>);
      entries.push(
        separator(
          count === 0 ? name : count === 1 ? `${name} (${first})` : `${name} (${first}-${numbered})`
        )
      );
      for (const i of cells) {
        const reason = reasons.get(i);
        entries.push({
          disabled: offered(i) ? false : (reason ?? true),
          label: `${label(rowChoices[r] as Choice<R>)} / ${label(columnChoices[columnOf(i)] as Choice<C>)}`,
          selected: ticked.has(i),
          short: `${(rowChoices[r] as Choice<R>).short ?? label(rowChoices[r] as Choice<R>)}/${(columnChoices[columnOf(i)] as Choice<C>).short ?? label(columnChoices[columnOf(i)] as Choice<C>)}`,
          value: pairOf(i),
        });
      }
    }
    return multiselect<GridCell<R, C>>({
      ...opts,
      accessible: true,
      choices: entries,
      value: undefined,
    });
  }

  const loop = opts.loop ?? true;
  const headingsOn = opts.selectableHeadings ?? true;
  const terminal = opts.terminal ?? defaultTerminal;

  /** Whether a heading can be ticked: allowed, and something under it to tick. */
  const rowOffered = rowChoices.map((_, r) => headingsOn && (rowLive[r] as number) > 0);
  const columnOffered = columnChoices.map((_, c) => headingsOn && (columnLive[c] as number) > 0);

  /** Whether the cursor may rest here. */
  function valid({ column, row }: Place): boolean {
    if (row === -1 && column === -1) {
      return false;
    }
    if (row === -1) {
      return columnOffered[column] === true;
    }
    if (column === -1) {
      return rowOffered[row] === true;
    }
    return offered(cellAt(row, column));
  }

  let at: Place = { column: columnOf(firstOffered), row: rowOf(firstOffered) };
  let error: string | undefined;
  let rowStart = 0;
  let columnStart = 0;

  /** Moves along a row or a column to the next place the cursor may rest, if any. */
  function walk(axis: 'column' | 'row', direction: 1 | -1): void {
    // `-1` is the heading, so a line of N has N + 1 places
    const places = (axis === 'row' ? rowCount : columnCount) + 1;
    let i = at[axis] + 1;
    for (let step = 1; step < places; step++) {
      i += direction;
      if (loop) {
        i = ((i % places) + places) % places;
      } else if (i < 0 || i >= places) {
        return;
      }
      const there = { ...at, [axis]: i - 1 };
      if (valid(there)) {
        at = there;
        return;
      }
    }
  }

  /** Moves to the first or last place along the row the cursor is in. */
  function edge(direction: 1 | -1): void {
    const places = Array.from({ length: columnCount + 1 }, (_, i) => ({ ...at, column: i - 1 }));
    const there = (direction === 1 ? places.reverse() : places).find(valid);
    if (there) {
      at = there;
    }
  }

  /** How much of a line is ticked, among its cells on offer. */
  function stateOf(on: number | undefined, live: number | undefined): State {
    return !on ? 'none' : on === live ? 'all' : 'some';
  }

  /** Ticks every cell on offer in a line, or clears them if they all are ticked. */
  function toggle(indexes: readonly number[], state: State): void {
    for (const i of onOffer(indexes, offered)) {
      tick(i, state !== 'all');
    }
  }

  function everyCell(): number[] {
    return Array.from({ length: cellCount }, (_, i) => i);
  }

  /** Ticks every cell on offer, or none if they all are already. */
  function all(): void {
    toggle(everyCell(), ticked.size === rowLive.reduce((n, live) => n + live, 0) ? 'all' : 'none');
  }

  /** Flips every cell on offer. */
  function invert(): void {
    for (const i of onOffer(everyCell(), offered)) {
      tick(i, !ticked.has(i));
    }
  }

  function chosen(): GridCell<R, C>[] {
    return [...ticked].sort((a, b) => a - b).map(pairOf);
  }

  return runPrompt<GridCell<R, C>[]>(opts, () => {
    const head = promptHeadWidths(opts.message, Math.max(1, terminal.width));
    const answer = promptAnswerSlot(head.rest);
    const { line, mark } = promptHeadLine(opts.message, head.message, answer.beside);

    // the label of a heading as drawn, and how wide: a row's label is held to two
    // fifths of the line, since the columns are what the grid is for -- one long
    // row would otherwise push every column but one off the screen
    const cap = Math.max(3, Math.floor((Math.max(1, terminal.width) * 2) / 5) - 4);
    const rowLabels = rowChoices.map((choice) => truncate(toDisplayText(label(choice)), cap));
    const rowLabelWidth = Math.max(0, ...rowLabels.map((text) => stringWidth(text)));
    // the pointer, the box and a margin each, then the label -- or, where a heading has
    // no box, the label alone, in the column the pointer would be in
    const rowWidth = (headingsOn ? 4 : 0) + rowLabelWidth;
    const columnLabels = columnChoices.map((choice) => toDisplayText(label(choice)));
    // as a row's, but a column's label with no box goes over the boxes under it, which
    // are two columns in from the edge
    // -- and no column is wider than the room the row headings leave, less its own gap
    // and the marker for columns past it, so that a label longer than the line is cut
    // instead of taking the line, and the marker is still on screen
    const columnRoom = Math.max(3, Math.max(1, terminal.width) - rowWidth - GAP - GAP - 1);
    const columnWidths = columnChoices.map((_, c) =>
      Math.min(
        columnRoom,
        Math.max(3, (headingsOn ? 4 : 2) + stringWidth(columnLabels[c] as string))
      )
    );

    // the column headings: one row, built once, and every column of it
    const spacer = textNode('', { 'flex-shrink': 0, width: rowWidth });
    const leftEdge = textNode('', { 'flex-shrink': 0, width: GAP });
    const rightEdge = textNode('', { 'flex-shrink': 0, class: 'sigil-muted' });
    const heads = columnChoices.map((_, c) => headSlot(columnWidths[c] as number, GAP));
    const headRow = box(
      { 'flex-direction': 'row' },
      spacer,
      leftEdge,
      ...heads.map((h) => h.box),
      rightEdge
    );

    const views = promptBuiltRows<RowView>(rowCount, () => {
      const headBox = headSlot(rowWidth, 0);
      const cells = columnChoices.map(() => slot());
      const edgeText = textNode('', { 'flex-shrink': 0, width: GAP });
      const cellBoxes = cells.map((cell, c) => {
        cell.box.setProps({ 'margin-right': GAP, width: columnWidths[c] as number });
        return cell.box;
      });
      return {
        cells,
        edge: edgeText,
        head: headBox,
        row: box(
          { class: 'sigil-choice', 'flex-direction': 'row' },
          headBox.box,
          edgeText,
          ...cellBoxes
        ),
      };
    });
    const { list } = views;

    const detail = promptNote('sigil-choice-description sigil-muted');
    detail.setProps({ 'margin-left': 2 });
    const describing = [...rowChoices, ...columnChoices].some(
      (choice) => choice.description || choice.hint
    );
    const counting = opts.count === true;
    const counter = textNode('', {
      class: 'sigil-prompt-count sigil-muted',
      display: counting ? 'flex' : 'none',
      'margin-left': 2,
    });
    const problem = promptNote('sigil-prompt-error sigil-error');

    // `multiselect()`'s table, key for key and line for line: the same keys listed
    // the same way, so the two prompts cannot come to describe one gesture
    // differently. The arrows, Home and End are answered without being listed
    const keys = promptKeys<{ value: GridCell<R, C>[] } | void>();
    keys.on('up', () => walk('row', -1));
    keys.on('down', () => walk('row', 1));
    keys.on('left', () => walk('column', -1));
    keys.on('right', () => walk('column', 1));
    keys.on('home', () => edge(-1));
    keys.on('end', () => edge(1));
    keys.on(
      'space',
      () => {
        if (at.row === -1) {
          toggle(columnCells(at.column), stateOf(columnOn[at.column], columnLive[at.column]));
        } else if (at.column === -1) {
          toggle(rowCells(at.row), stateOf(rowOn[at.row], rowLive[at.row]));
        } else {
          tick(cellAt(at.row, at.column), !ticked.has(cellAt(at.row, at.column)));
        }
      },
      { description: __`select`, priority: 3 }
    );
    keys.on('a', all, { description: __`all`, priority: 2 });
    keys.on('ctrl+a', all);
    keys.on('i', invert, { description: __`invert`, priority: 1 });
    keys.on(
      'enter',
      () => {
        error = promptCountComplaint(ticked.size, min, max);
        return error ? undefined : { value: chosen() };
      },
      { description: __`confirm`, priority: 3 }
    );

    const footer = promptFooter(keys, terminal.width, opts.back);
    const view = box(
      { class: 'sigil-prompt', 'flex-direction': 'column' },
      line,
      answer.under,
      headRow,
      list,
      counter,
      detail,
      box({ 'padding-left': 2 }, problem),
      footer
    );

    // the question's rows, the headings', the count's, the detail's, the line an
    // error would take and the footer's: reserved either way, so that showing one
    // does not push the last row off
    const room = (): number =>
      Math.max(
        1,
        Math.max(1, terminal.height) -
          head.lines -
          1 -
          2 -
          (counting ? 1 : 0) -
          (describing ? 1 : 0)
      );

    /**
     * Which columns are on screen: the ones from `columnStart` that fit, moved to keep
     * the cursor's column among them.
     *
     * A grid wider than the line shows a window of its columns and the window
     * follows the cursor, as a list taller than the screen does -- with a `‹`
     * and a `›` where there are more, because a cursor that walks off into
     * columns nobody can see reads as a key that did nothing. A column wider than
     * the room is cut rather than refused.
     */
    function visibleColumns(): { end: number; start: number } {
      const width = Math.max(1, terminal.width);
      const room = Math.max(1, width - rowWidth - GAP - 1);
      const fits = (from: number): number => {
        // the whole of what is left, if it fits without a marker for what is hidden
        let used = 0;
        let end = from;
        while (end < columnCount && used + (columnWidths[end] as number) + GAP <= room + GAP) {
          used += (columnWidths[end] as number) + GAP;
          end++;
        }
        if (end === columnCount) {
          return end;
        }
        // a marker takes one column of its own
        used = 0;
        end = from;
        while (end < columnCount && used + (columnWidths[end] as number) + GAP <= room) {
          used += (columnWidths[end] as number) + GAP;
          end++;
        }
        return Math.max(end, from + 1);
      };

      columnStart = Math.min(Math.max(0, columnStart), Math.max(0, columnCount - 1));
      if (at.column !== -1) {
        columnStart = Math.min(columnStart, at.column);
        while (at.column >= fits(columnStart) && columnStart < at.column) {
          columnStart++;
        }
      }
      return { end: fits(columnStart), start: columnStart };
    }

    /** Draws a slot's box from how much it holds, and its pointer from whether the cursor is on it. */
    function paint(v: Slot, state: State | 'off', here: boolean, muted: boolean): void {
      v.pointer.setProps({
        class: here ? 'sigil-choice-pointer sigil-accent' : '',
        visibility: here ? 'visible' : 'hidden',
      });
      v.mark.setText(
        state === 'off'
          ? UNAVAILABLE
          : state === 'all'
            ? PROMPT_SYMBOLS.on
            : state === 'some'
              ? PARTIAL
              : PROMPT_SYMBOLS.off
      );
      v.mark.setProps({
        class:
          state === 'all'
            ? 'sigil-choice-mark is-on sigil-success'
            : state === 'some'
              ? 'sigil-choice-mark is-partial sigil-accent'
              : muted
                ? 'sigil-choice-mark sigil-muted'
                : 'sigil-choice-mark',
      });
    }

    /** Draws a heading: its box and pointer, and its label, which the cursor's line lights up. */
    function paintHead(
      v: HeadSlot,
      side: 'column' | 'row',
      text: string,
      state: State,
      here: boolean,
      lit: boolean,
      on: boolean
    ): void {
      if (!headingsOn) {
        v.pointer.setProps({ display: 'none' });
        v.mark.setProps({ display: 'none' });
      } else {
        v.pointer.setProps({ display: 'flex' });
        v.mark.setProps({ display: 'flex' });
        paint(v, state, here, !on);
      }
      v.label.setText(text);
      v.label.setProps({
        class: `${headingsOn ? 'sigil-choice-group' : 'sigil-choice-separator'} ${
          lit ? 'is-active sigil-heading sigil-accent' : on ? 'sigil-heading' : 'sigil-muted'
        }`,
        'margin-left': headingsOn ? 1 : side === 'row' ? 0 : 2,
      });
    }

    function draw(): void {
      const { end, start: from } = visibleColumns();
      rowStart = listWindow(rowCount, Math.max(0, at.row), room(), rowStart);
      setPromptNote(problem, error);

      leftEdge.setText(from > 0 ? '‹' : '');
      rightEdge.setText(end < columnCount ? '›' : '');

      for (const [c, h] of heads.entries()) {
        const show = c >= from && c < end;
        h.box.setProps({ display: show ? 'flex' : 'none' });
        if (!show) {
          continue;
        }
        const room = (columnWidths[c] as number) - (headingsOn ? 4 : 2);
        paintHead(
          h,
          'column',
          truncate(columnLabels[c] as string, Math.max(1, room)),
          stateOf(columnOn[c], columnLive[c]),
          at.row === -1 && at.column === c,
          at.column === c,
          columnOffered[c] === true || !headingsOn
        );
      }

      views.draw(rowStart, room(), (v, r) => {
        v.row.setProps({ display: 'flex' });
        paintHead(
          v.head,
          'row',
          rowLabels[r] as string,
          stateOf(rowOn[r], rowLive[r]),
          at.column === -1 && at.row === r,
          at.row === r,
          rowOffered[r] === true || !headingsOn
        );
        for (const [c, cell] of v.cells.entries()) {
          const show = c >= from && c < end;
          cell.box.setProps({ display: show ? 'flex' : 'none' });
          if (!show) {
            continue;
          }
          const i = cellAt(r, c);
          paint(
            cell,
            offered(i) ? (ticked.has(i) ? 'all' : 'none') : 'off',
            at.row === r && at.column === c,
            !offered(i)
          );
        }
      });

      const how =
        max === Infinity
          ? __n(ticked.size, '{0} selected', '{0} selected')
          : __n(ticked.size, '{0} of {1} selected', '{0} of {1} selected', max);
      counter.setText(how);

      const about = [
        at.row === -1 ? undefined : rowChoices[at.row],
        at.column === -1 ? undefined : columnChoices[at.column],
      ]
        .flatMap((choice) => {
          const note = choice?.description ?? choice?.hint;
          return choice && note ? [`${choice.label}: ${note}`] : [];
        })
        .join('  ');
      setPromptNote(detail, describing ? about || undefined : undefined);
      detail.setProps({ display: describing ? 'flex' : 'none' });
    }

    draw();

    return {
      key(k) {
        error = undefined;
        const done = keys.match(k)?.(k);
        if (done) {
          return done;
        }
        draw();
      },

      settle(values: GridCell<R, C>[]): void {
        promptAnswered(mark);
        answer.show(
          values.length
            ? [...ticked]
                .sort((a, b) => a - b)
                .map((i) => {
                  const row = rowChoices[rowOf(i)] as Choice<R>;
                  const column = columnChoices[columnOf(i)] as Choice<C>;
                  return `${row.short ?? row.label}/${column.short ?? column.label}`;
                })
                .join(', ')
            : __`none`
        );
        headRow.setProps({ display: 'none' });
        list.setProps({ display: 'none' });
        counter.setProps({ display: 'none' });
        detail.setProps({ display: 'none' });
        footer.setProps({ display: 'none' });
        setPromptNote(problem, undefined);
      },

      view,
    };
  });
}
