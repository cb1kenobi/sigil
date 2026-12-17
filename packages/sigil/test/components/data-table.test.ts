import { strip } from '../../src/ansi/index.js';
import { badgeView } from '../../src/components/badge.js';
import {
  DataTable,
  type DataTableColumn,
  type DataTableControl,
  dataTableControl,
  type DataTableDescriber,
  type DataTableProps,
  type DataTableSort,
  describeDataTable,
  fitColumns,
} from '../../src/components/data-table.js';
import { keyHelp } from '../../src/components/key-help.js';
import type { Key } from '../../src/components/keys.js';
import { createPaginator } from '../../src/components/paginator.js';
import {
  arrange,
  box,
  type Element,
  renderToLines,
  renderToString,
  resolveStyles,
  text,
} from '../../src/element/index.js';
import {
  createInput,
  type DescribeOptions,
  type KeyEvent,
  type MouseEvent,
} from '../../src/input/index.js';
import { createRoot } from '../../src/renderer/index.js';
import { Computed, flush, State } from '../../src/signals/index.js';
import { createTestTerminal, KEYS } from '../../src/testing/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { MONO } from '../../src/theme/themes.js';
import { describe, expect, it } from 'vitest';

/**
 * The data table: a list view with a heading, an order, and widths.
 *
 * The list under it has its own suite, so what is asserted here is what the table
 * adds -- the heading and the arrow, sorting by a click and by a digit, the column
 * widths and which columns a narrow table keeps -- and the one property the ticket
 * exists for, which is the list's answer reached through the table: rows that
 * change every second while the selection stays on its row and the view stays
 * where it was. That block is the htop case, driven tick by tick.
 */

/** The table as drawn, colour taken off and the right edge trimmed. */
function picture(host: Element, width = 40): string[] {
  return renderToLines(host, { cascade: themedCascade(), colorLevel: 0, width }).map((line) =>
    strip(line).trimEnd()
  );
}

/** A key event as the router builds one, with a record of whether it was stopped. */
function keyEvent(
  name: string,
  mods: Partial<Pick<Key, 'ctrl' | 'meta'>> = {}
): KeyEvent & {
  claimed: () => boolean;
} {
  let stopped = false;
  const key: Key = {
    ctrl: mods.ctrl ?? false,
    meta: mods.meta ?? false,
    name,
    sequence: '',
    shift: false,
  };
  return {
    claimed: () => stopped,
    current: undefined,
    key,
    paste: false,
    stop(): void {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
    target: undefined,
  };
}

/** A left click as the router delivers one. */
function click(): MouseEvent & { claimed: () => boolean } {
  let stopped = false;
  return {
    button: 'left',
    claimed: () => stopped,
    ctrl: false,
    current: undefined,
    kind: 'click',
    meta: false,
    shift: false,
    stop(): void {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
    target: undefined,
    wheel: undefined,
    x: 0,
    y: 0,
  };
}

/** The control, which every table has. */
function control<K = number>(host: Element): DataTableControl<K> {
  const found = dataTableControl<K>(host);
  if (!found) {
    throw new Error('no control');
  }
  return found;
}

/**
 * Presses a key the way the router delivers it: to the focused list first, and
 * then, unless it stopped there, to the table around it.
 */
function press(host: Element, name: string, mods: Parameters<typeof keyEvent>[1] = {}): boolean {
  const event = keyEvent(name, mods);
  control(host).list.onKey?.(event);
  if (!event.stopped) {
    host.onKey?.(event);
  }
  flush();
  return event.claimed();
}

/** Every element under one, itself included. */
function every(at: Element, out: Element[] = []): Element[] {
  out.push(at);
  for (const child of at.children) {
    every(child, out);
  }
  return out;
}

/** The heading cell whose text starts with a word. */
function heading(host: Element, word: string): Element {
  const found = every(host).find(
    (e) => e.classes.includes('sigil-table-head') && (e.text ?? '').trim().startsWith(word)
  );
  if (!found) {
    throw new Error(`no heading ${word}`);
  }
  return found;
}

/** Clicks a heading, then lets the effects run. */
function clickHeading(host: Element, word: string): boolean {
  const event = click();
  heading(host, word).onMouse?.(event);
  flush();
  return event.claimed();
}

interface Proc {
  cpu: number;
  name: string;
  pid: number;
  user: string;
}

const PROCS: readonly Proc[] = [
  { cpu: 0.1, name: 'launchd', pid: 1, user: 'root' },
  { cpu: 12.5, name: 'node', pid: 42, user: 'chris' },
  { cpu: 3, name: 'WindowServer', pid: 7, user: '_windowserver' },
];

const COLUMNS: readonly DataTableColumn<Proc>[] = [
  { align: 'right', header: 'PID', key: 'pid' },
  { header: 'USER', key: 'user', priority: -1 },
  {
    align: 'right',
    descendingFirst: true,
    format: (cpu) => (cpu as number).toFixed(1),
    header: 'CPU%',
    key: 'cpu',
  },
  { grow: 1, header: 'NAME', key: 'name', minWidth: 6 },
];

/** A process table, `height` rows tall with its heading, with no scrollbar unless asked. */
function procs(over: Partial<DataTableProps<Proc, number>> = {}, height = 6): Element {
  return DataTable<Proc, number>({
    ascii: false,
    columns: COLUMNS,
    key: (p) => p.pid,
    props: { height },
    rows: PROCS,
    scrollbar: false,
    ...over,
  });
}

/** A deterministic generator, so a run of ticks is the same run every time. */
function random(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 1_103_515_245 + 12_345) % 2_147_483_648;
    return n / 2_147_483_648;
  };
}

describe('fitColumns()', () => {
  const at = (width: number, more: Partial<Parameters<typeof fitColumns>[0][number]> = {}) => ({
    min: width,
    width,
    ...more,
  });

  it('should give every column its width while nothing has said how much room there is', () => {
    expect(fitColumns([at(3), at(5)], Number.POSITIVE_INFINITY, 2)).toEqual([3, 5]);
  });

  it('should hide the lowest priority first, the rightmost among equals, and never the last column', () => {
    const columns = [at(4), at(4, { priority: -1 }), at(4), at(4)];
    // 4 + 2 + 4 + 2 + 4 + 2 + 4 is 22: one column short of room for all four
    expect(fitColumns(columns, 21, 2)).toEqual([4, undefined, 4, 4]);
    expect(fitColumns(columns, 15, 2)).toEqual([4, undefined, 4, undefined]);
    expect(fitColumns(columns, 1, 2)).toEqual([4, undefined, undefined, undefined]);
  });

  it('should narrow a column toward its minimum before hiding anything, the one with most to give first', () => {
    const columns = [at(10, { min: 4 }), at(6, { min: 2 }), at(3, { priority: -1 })];
    // 10 + 6 + 3 and two gaps of 1 is 21; 17 is four short, taken from the
    // ten-wide column until it has no more to give than the six-wide one
    expect(fitColumns(columns, 17, 1)).toEqual([7, 5, 3]);
    // the minimums, 4 + 2 + 3 and the gaps, fit in 11, so nothing is hidden
    expect(fitColumns(columns, 11, 1)).toEqual([4, 2, 3]);
    // one cell short of the minimums, so the lowest priority goes, and the seven
    // over are taken evenly, the rightmost first where the two have as much to give
    expect(fitColumns(columns, 10, 1)).toEqual([6, 3, undefined]);
  });

  it('should hand the room left over to the columns that grow, by their share, the remainder from the left', () => {
    const columns = [at(3, { grow: 1 }), at(3), at(3, { grow: 2 })];
    // 9 and two gaps is 11, so 8 are left: a third and two thirds, 2 and 5, and
    // the one left over to the leftmost that grows
    expect(fitColumns(columns, 19, 1)).toEqual([6, 3, 8]);
  });
});

describe('DataTable()', () => {
  it('should draw a heading over the cells, lined up past the pointer, with the arrow on the sorted column', () => {
    const host = procs({ sort: { column: 'cpu', descending: true } });
    expect(picture(host, 48).slice(0, 4)).toEqual([
      '    PID  USER           CPU% ▼  NAME',
      '❯    42  chris            12.5  node',
      '      7  _windowserver     3.0  WindowServer',
      '      1  root              0.1  launchd',
    ]);
  });

  it("should hand out a row's element for a key, in the sorted order, and the current row's by default (SIG-459)", () => {
    const host = procs({ sort: { column: 'cpu', descending: true } });
    picture(host, 48);
    const rowElement = control(host).rowElement.bind(control(host));

    const node = rowElement(42);
    expect(node?.classes).toContain('sigil-list-row');
    expect(node?.classes).toContain('is-current');
    expect(every(node as Element).some((e) => e.text?.trim() === 'node')).toBe(true);
    expect(rowElement()).toBe(node);
    expect(rowElement(1)?.classes).not.toContain('is-current');
    expect(rowElement(999)).toBeUndefined();
  });

  it('should hand out a new element for a row after the table refreshes, and none for a row windowed out (SIG-459)', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({
      cpu: i,
      name: `p${i}`,
      pid: i,
      user: 'root',
    }));
    const host = procs({ rows: many }, 6);
    picture(host, 48);
    const { refresh, reveal, rowElement } = control(host);
    const before = rowElement(0);
    expect(before).toBeDefined();
    expect(rowElement(40)).toBeUndefined();

    refresh();
    picture(host, 48);
    expect(rowElement(0)).toBeDefined();
    expect(rowElement(0)).not.toBe(before);

    reveal(40);
    picture(host, 48);
    expect(rowElement(40)).toBeDefined();
    expect(rowElement(0)).toBeUndefined();
  });

  it('should hand out the row a move in the same turn went to, once it is revealed, with no frame between (SIG-462)', () => {
    // a double click or End and Enter in one read: the cursor moves and a menu opens in
    // one handler, and the view follows the cursor only from an effect, at the next frame
    const many = Array.from({ length: 50 }, (_, i) => ({
      cpu: i,
      name: `p${i}`,
      pid: i,
      user: 'root',
    }));
    const host = procs({ rows: many }, 6);
    picture(host, 48);
    const { reveal, rowElement, selection } = control(host);

    selection.last();
    expect(rowElement()).toBeUndefined();

    expect(reveal()).toBe(true);
    const row = rowElement();
    expect(row?.classes).toContain('sigil-list-row');
    expect(every(row as Element).some((e) => e.text?.trim() === 'p49')).toBe(true);
    // and the frame that follows lays that very element out, which is what an
    // overlay anchored to it reads
    picture(host, 48);
    expect(rowElement()).toBe(row);
    expect(row?.box).toBeDefined();
  });

  it('should line the heading up past the marks of a multiple table too', () => {
    const host = procs({ multiple: true, selected: [7] });
    expect(picture(host, 48).slice(0, 3)).toEqual([
      '      PID  USER             CPU%  NAME',
      '❯ ◯     1  root              0.1  launchd',
      '  ◯    42  chris            12.5  node',
    ]);
  });

  it('should line the heading up in ASCII, where a mark is three cells', () => {
    const host = procs({ ascii: true, multiple: true, sort: { column: 'pid' } });
    expect(picture(host, 48).slice(0, 2)).toEqual([
      '      PID ^  USER             CPU%  NAME',
      '> [ ]     1  root              0.1  launchd',
    ]);
  });

  it('should keep two columns back on a sortable heading, so turning a sort on moves nothing', () => {
    const host = procs({ columns: [{ header: 'NAME', key: 'name' }], rows: [PROCS[1] as Proc] });
    const before = picture(host);
    control(host).sortBy('name');
    flush();
    expect(picture(host)[0]).toBe('  NAME ▲');
    // `node` is narrower than the heading, so the column is the heading and two
    expect(before.slice(0, 2)).toEqual(['  NAME', '❯ node']);
    const pinned = procs({
      columns: [{ header: 'NAME', key: 'name', sortable: false }],
      rows: [PROCS[1] as Proc],
    });
    expect(picture(pinned)[0]).toBe('  NAME');
    expect(picture(pinned)[1]).toBe('❯ node');
  });

  it('should draw what format says and sort by the value, which is the bytes and not the text', () => {
    const files = [
      { bytes: 2_000_000, name: 'b' },
      { bytes: 900, name: 'a' },
      { bytes: 30_000, name: 'c' },
    ];
    const host = DataTable({
      ascii: false,
      columns: [
        { key: 'name' },
        {
          align: 'right',
          format: (n) =>
            (n as number) >= 1e6
              ? `${(n as number) / 1e6} MB`
              : (n as number) >= 1e3
                ? `${(n as number) / 1e3} kB`
                : `${n as number} B`,
          key: 'bytes',
        },
      ],
      head: false,
      key: (f) => f.name,
      props: { height: 3 },
      rows: files,
      scrollbar: false,
      sort: { column: 'bytes' },
    });
    expect(picture(host)).toEqual(['❯ a  900 B', '  c  30 kB', '  b   2 MB']);
  });

  it('should take a value function for a cell the key cannot reach, and draw a view as a cell', () => {
    const rows = [
      { meta: { state: 'PASS' }, name: 'lint' },
      { meta: { state: 'FAIL' }, name: 'test' },
    ];
    const host = DataTable({
      ascii: false,
      columns: [
        { key: 'name' },
        {
          format: (state) => badgeView(state as string, { colorLevel: 0 }),
          key: 'state',
          value: (row) => row.meta.state,
          width: 6,
        },
      ],
      head: false,
      key: (r) => r.name,
      props: { height: 2 },
      rows,
      scrollbar: false,
      sort: { column: 'state' },
    });
    expect(picture(host)).toEqual(['❯ test  [FAIL]', '  lint  [PASS]']);
  });

  // `format()` went through `tableCell()`, which dropped the ESC byte and kept the
  // parameters: the cell drew `[31m...` and the column was as wide as that (SIG-705)
  it('should draw what a format() styled as plain text, and size the column for it', () => {
    const red = (word: string): string => `\u001B[31m${word}\u001B[39m`;
    const columns = (format: (pid: unknown) => string): DataTableColumn<Proc>[] => [
      { format, header: 'PID', key: 'pid' },
      { header: 'NAME', key: 'name' },
    ];
    const styled = picture(procs({ columns: columns((pid) => red(String(pid))) }), 30);

    // the column is as wide as the digits and the same table with no style in it
    expect(styled).toEqual(picture(procs({ columns: columns(String) }), 30));
    expect(styled.join('\n')).not.toContain('[31m');
    expect(styled[1]).toBe('❯ 1      launchd');
  });

  // the heading went through `toDisplayLine()` alone, as the header of `table()` did, so
  // it drew `[1m...` and the column was as wide as that (SIG-709)
  it('should draw a styled heading as plain text, sorted or not, and size the column for it', () => {
    const bold = (word: string): string => `\u001B[1m${word}\u001B[22m`;
    const columns = (header: (word: string) => string): DataTableColumn<Proc>[] => [
      { header: header('PID'), key: 'pid' },
      { header: header('NAME'), key: 'name' },
    ];

    for (const sort of [undefined, { column: 'pid' }] as const) {
      const styled = picture(procs({ columns: columns(bold), sort }), 30);

      expect(styled).toEqual(picture(procs({ columns: columns((word) => word), sort }), 30));
      expect(styled.join('\n')).not.toContain('[1m');
    }
    expect(picture(procs({ columns: columns(bold) }), 30)[0]).toMatch(/^ {2}PID {2,}NAME/u);
  });

  it('should never format a column whose width is declared in order to measure it', () => {
    let formatted = 0;
    const host = procs({
      columns: [
        { key: 'pid' },
        {
          format: (name) => {
            formatted++;
            return String(name);
          },
          key: 'name',
          width: 10,
        },
      ],
      rows: Array.from({ length: 1000 }, (_, i) => ({ cpu: 0, name: `p${i}`, pid: i, user: '' })),
    });
    picture(host);
    // the rows on screen -- six, since no column has a heading -- and nothing else
    expect(formatted).toBe(6);
  });

  describe('measuring a column with no declared width (SIG-815)', () => {
    /** A thousand processes, each reading of them a new object per row. */
    const reading = (tick: number): readonly Proc[] =>
      Array.from({ length: 1000 }, (_, i) => ({
        cpu: tick,
        name: `p${i}`,
        pid: i,
        user: 'root',
      }));

    it('should measure only the rows in view when a reading replaces every row object', () => {
      let formatted = 0;
      const rows = new State<readonly Proc[]>(reading(0));
      const host = procs({
        columns: [
          { header: 'PID', key: 'pid' },
          {
            format: (name) => {
              formatted++;
              return String(name);
            },
            header: 'NAME',
            key: 'name',
          },
        ],
        rows,
      });
      picture(host);
      // the first reading meets a thousand keys and measures every one
      expect(formatted).toBeGreaterThanOrEqual(1000);

      const visible = 5;
      for (let tick = 1; tick <= 3; tick++) {
        formatted = 0;
        rows.set(reading(tick));
        flush();
        // each row in view is formatted to be measured and again to be written, and
        // the other nine hundred and ninety-five are not formatted at all
        expect(formatted).toBeLessThanOrEqual(visible * 2);
      }
    });

    it('should measure a row with a key it has not met, whether or not it is in view', () => {
      const rows = new State<readonly Proc[]>(reading(0));
      const host = procs({ rows });
      const head = picture(host, 60)[0];
      expect(head).toMatch(/USER {2}/u);

      rows.set([...reading(0), { cpu: 0, name: 'late', pid: 5000, user: 'a-much-longer-user' }]);
      flush();

      // at the bottom of a thousand, and the column is already wide enough for it
      expect(picture(host, 60)[0]).toMatch(/USER {16}/u);
    });

    it('should hold a width when the row that made it is replaced by a narrower one', () => {
      const rows = new State<readonly Proc[]>(
        reading(0).map((p) => (p.pid === 0 ? { ...p, user: 'a-much-longer-user' } : p))
      );
      const host = procs({ rows });
      const head = picture(host, 60)[0];
      expect(head).toMatch(/USER {16}/u);

      rows.set(reading(1));
      flush();

      expect(picture(host, 60)[0]).toBe(head);
    });

    it('should measure what a re-sort brings into view, and not before it is there', () => {
      const rows = new State<readonly Proc[]>(reading(0));
      const sort = new State<DataTableSort | undefined>({ column: 'pid' });
      const host = procs({ rows, sort });
      const head = picture(host, 60)[0];

      // the row at the bottom of the thousand grows a wider user while out of view,
      // which no column has to make room for yet
      rows.set(reading(1).map((p) => (p.pid === 999 ? { ...p, user: 'a-much-longer-user' } : p)));
      flush();
      expect(picture(host, 60)[0]).toBe(head);

      // and once the order puts it on screen, the column is as wide as it needs
      sort.set({ column: 'pid', descending: true });
      flush();
      expect(picture(host, 60)[0]).toMatch(/USER {16}/u);
    });
  });

  describe('a width found where a row is drawn (SIG-815)', () => {
    const many = (wide: (pid: number) => boolean): readonly Proc[] =>
      Array.from({ length: 1000 }, (_, i) => ({
        cpu: 0,
        name: `p${i}`,
        pid: i,
        user: wide(i) ? 'a-much-longer-user' : 'root',
      }));
    const never = (): boolean => false;

    it('should widen a column for a row a re-sort brings into view from a scrolled list', () => {
      const rows = new State<readonly Proc[]>(many(never));
      const sort = new State<DataTableSort | undefined>({ column: 'pid' });
      const host = procs({ rows, sort });
      picture(host, 60);
      control(host).reveal(500);
      flush();
      picture(host, 60);

      rows.set(many((pid) => pid >= 990));
      flush();
      sort.set({ column: 'pid', descending: true });
      flush();
      picture(host, 60);
      flush();

      expect(picture(host, 60)[0]).toMatch(/USER {16}/u);
    });

    it('should widen a column for one replaced row once the list is scrolled to it', () => {
      const rows = new State<readonly Proc[]>(many(never));
      const host = procs({ rows });
      picture(host, 60);

      rows.set(many((pid) => pid === 500));
      flush();
      expect(picture(host, 60)[0]).not.toMatch(/USER {16}/u);
      control(host).reveal(500);
      flush();
      picture(host, 60);
      flush();

      expect(picture(host, 60)[0]).toMatch(/USER {16}/u);
    });

    it('should widen a column for a reading that came before the first layout', () => {
      const rows = new State<readonly Proc[]>(many(never).slice(0, 20));
      const host = procs({ rows });
      rows.set(many((pid) => pid === 0).slice(0, 20));
      flush();
      picture(host, 60);
      flush();

      expect(picture(host, 60)[0]).toMatch(/USER {16}/u);
    });
  });

  describe('sorting', () => {
    it('should sort on a click on a heading: its first direction, the other way, and back as they came', () => {
      const host = procs();
      const order = () =>
        picture(host, 48)
          .slice(1, 4)
          .map((line) => line.trim().split(/\s+/).at(-1));
      expect(order()).toEqual(['launchd', 'node', 'WindowServer']);

      expect(clickHeading(host, 'NAME')).toBe(true);
      expect(order()).toEqual(['launchd', 'node', 'WindowServer']);
      expect(control(host).sort.get()).toEqual({ column: 'name', descending: false });
      clickHeading(host, 'NAME');
      expect(order()).toEqual(['WindowServer', 'node', 'launchd']);
      clickHeading(host, 'NAME');
      expect(control(host).sort.get()).toBeUndefined();
      expect(order()).toEqual(['launchd', 'node', 'WindowServer']);

      // CPU is descendingFirst: the busiest process is what a first sort is for
      clickHeading(host, 'CPU%');
      expect(order()).toEqual(['node', 'WindowServer', 'launchd']);
      expect(heading(host, 'CPU%').classes).toContain('is-sorted');
      clickHeading(host, 'CPU%');
      expect(order()).toEqual(['launchd', 'WindowServer', 'node']);
    });

    it('should sort on a digit, the column it numbers, and leave a digit with nothing to sort alone', () => {
      const host = procs({
        columns: [
          ...COLUMNS.slice(0, 3),
          { ...(COLUMNS[3] as DataTableColumn<Proc>), sortable: false },
        ],
      });
      picture(host, 48);
      expect(press(host, '1')).toBe(true);
      expect(control(host).sort.get()).toEqual({ column: 'pid', descending: false });
      expect(press(host, '3')).toBe(true);
      expect(control(host).sort.get()).toEqual({ column: 'cpu', descending: true });
      // NAME does not sort, and there is no fifth column
      expect(press(host, '4')).toBe(false);
      expect(press(host, '5')).toBe(false);
      expect(press(host, '1', { ctrl: true })).toBe(false);
      expect(clickHeading(host, 'NAME')).toBe(false);
      expect(control(host).sort.get()).toEqual({ column: 'cpu', descending: true });
    });

    it('should keep the cursor on its row through a sort, and the view on the cursor', () => {
      const rows = Array.from({ length: 50 }, (_, i) => ({
        cpu: i,
        name: `p${String(i).padStart(2, '0')}`,
        pid: i,
        user: '',
      }));
      const host = procs({ follow: true, rows }, 6);
      control(host).selection.current.set(3);
      flush();
      picture(host);

      clickHeading(host, 'CPU%');
      const lines = picture(host);
      expect(control(host).selection.current.get()).toBe(3);
      expect(lines.find((line) => line.startsWith('❯'))).toContain('p03');
    });

    it('should put an empty value last whichever way the column runs', () => {
      const rows = [
        { cpu: Number.NaN, name: 'gone', pid: 9, user: '' },
        { cpu: 2, name: 'b', pid: 2, user: '' },
        { cpu: 1, name: 'a', pid: 1, user: '' },
      ];
      const host = procs({
        columns: [{ key: 'name' }, { key: 'cpu' }],
        head: false,
        rows,
        sort: { column: 'cpu' },
      });
      const names = () => picture(host).map((line) => line.slice(2).trim().split(/\s+/)[0]);
      expect(names().slice(0, 3)).toEqual(['a', 'b', 'gone']);
      control(host).sort.set({ column: 'cpu', descending: true });
      flush();
      expect(names().slice(0, 3)).toEqual(['b', 'a', 'gone']);
    });

    describe('onSortChange', () => {
      it('should say each sort a click on a heading made, and undefined for the one that clears it', () => {
        const seen: (DataTableSort | undefined)[] = [];
        const host = procs({ onSortChange: (by) => seen.push(by) });
        clickHeading(host, 'NAME');
        clickHeading(host, 'NAME');
        clickHeading(host, 'NAME');
        expect(seen).toEqual([
          { column: 'name', descending: false },
          { column: 'name', descending: true },
          undefined,
        ]);
        // a column that starts descending is told in the direction it started
        clickHeading(host, 'CPU%');
        expect(seen.at(-1)).toEqual({ column: 'cpu', descending: true });
        expect(seen).toHaveLength(4);
      });

      it('should say what a digit sorted by, and nothing for a digit that sorted nothing', () => {
        const seen: (DataTableSort | undefined)[] = [];
        const host = procs({
          columns: [
            ...COLUMNS.slice(0, 3),
            { ...(COLUMNS[3] as DataTableColumn<Proc>), sortable: false },
          ],
          onSortChange: (by) => seen.push(by),
        });
        picture(host, 48);
        press(host, '3');
        press(host, '3');
        press(host, '3');
        // NAME does not sort, there is no fifth column, and Ctrl-1 is not a digit
        press(host, '4');
        press(host, '5');
        press(host, '1', { ctrl: true });
        clickHeading(host, 'NAME');
        expect(seen).toEqual([
          { column: 'cpu', descending: true },
          { column: 'cpu', descending: false },
          undefined,
        ]);
      });

      it("should say what the control's sortBy() sorted by, as a click does", () => {
        const seen: (DataTableSort | undefined)[] = [];
        const host = procs({ onSortChange: (by) => seen.push(by) });
        expect(control(host).sortBy('nope')).toBe(false);
        expect(control(host).sortBy('pid')).toBe(true);
        expect(seen).toEqual([{ column: 'pid', descending: false }]);
      });

      it('should have the new sort in the state by the time it is called, and call before any frame', () => {
        const sort = new State<DataTableSort | undefined>(undefined);
        const seen: (DataTableSort | undefined)[] = [];
        const host = procs({
          onSortChange: (by) => seen.push(sort.get() === by ? by : undefined),
          sort,
        });
        const event = click();
        heading(host, 'USER').onMouse?.(event);
        // no flush(): a callback that waited for the next frame would not have run yet
        expect(seen).toEqual([{ column: 'user', descending: false }]);
      });

      it('should not say the sort a table started with, nor one the app wrote itself', () => {
        const seen: (DataTableSort | undefined)[] = [];
        const sort = new State<DataTableSort | undefined>({ column: 'pid', descending: false });
        const host = procs({ onSortChange: (by) => seen.push(by), sort });
        picture(host, 48);
        sort.set({ column: 'user', descending: true });
        flush();
        sort.set(undefined);
        flush();
        control(host).sort.set({ column: 'cpu', descending: false });
        flush();
        expect(seen).toEqual([]);
        // and the app's write does not stop the next click being heard
        clickHeading(host, 'NAME');
        expect(seen).toEqual([{ column: 'name', descending: false }]);
        const started: unknown[] = [];
        procs({ onSortChange: (by) => started.push(by), sort: { column: 'name' } });
        expect(started).toEqual([]);
      });

      it('should say nothing once the table is gone', () => {
        const seen: unknown[] = [];
        let host: Element | undefined;
        const dispose = createRoot((done) => {
          host = procs({ onSortChange: (by) => seen.push(by) });
          return done;
        });
        flush();
        dispose();
        clickHeading(host as Element, 'NAME');
        control(host as Element).sortBy('pid');
        expect(seen).toEqual([]);
      });
    });

    it('should follow a sort an app writes, and refuse one that names no column', () => {
      const sort = new State<DataTableSort | undefined>(undefined);
      const host = procs({ sort });
      picture(host, 48);
      sort.set({ column: 'user', descending: false });
      flush();
      expect(picture(host, 48)[1]).toContain('_windowserver');
      expect(picture(host, 48)[0]).toContain('USER ▲');
      expect(() => procs({ sort: { column: 'nope' } })).toThrow(
        'Expected data table sort to name a column: nope is not one'
      );
    });
  });

  describe('column widths', () => {
    it('should hide the lowest priority column first as the table narrows, and give the room to the one that grows', () => {
      const host = procs({ sort: { column: 'cpu', descending: true } });
      expect(picture(host, 30).slice(0, 2)).toEqual([
        '    PID  CPU% ▼  NAME',
        '❯    42    12.5  node',
      ]);
      expect(control(host).shown()).toEqual(['pid', 'cpu', 'name']);
      // USER's digit goes with it
      expect(press(host, '2')).toBe(false);

      expect(picture(host, 22)[0]).toBe('    PID  CPU% ▼');
      expect(control(host).shown()).toEqual(['pid', 'cpu']);

      // and they come back when there is room again
      expect(picture(host, 48)[0]).toBe('    PID  USER           CPU% ▼  NAME');
      expect(control(host).shown()).toEqual(['pid', 'user', 'cpu', 'name']);
    });

    it('should narrow a column that may before hiding one, cutting its cells with an ellipsis', () => {
      const host = procs();
      // 2 + 5 + 13 + 6 + 6 + three gaps of 2 is 38: NAME at its minimum, and
      // nothing hidden
      expect(picture(host, 40)[3]).toBe('      7  _windowserver     3.0  WindowS…');
    });

    it('should widen a column to the widest cell it has held, and not narrow it when that row goes', () => {
      const rows = new State<readonly Proc[]>(PROCS);
      const host = procs({ columns: [{ key: 'user' }, { key: 'pid' }], head: false, rows });
      expect(picture(host)[0]).toBe('❯ root           1');

      rows.set(PROCS.filter((p) => p.user !== '_windowserver'));
      flush();
      // a live column that gave its width back would move every column to its
      // right on the tick the widest row left, and back on the tick it returned
      expect(picture(host)[0]).toBe('❯ root           1');

      rows.set([...rows.get(), { cpu: 0, name: 'x', pid: 99, user: 'a-much-longer-user' }]);
      flush();
      expect(picture(host)[0]).toBe('❯ root                1');

      // refresh() measures again from the rows there are
      rows.set(PROCS.slice(0, 2));
      flush();
      control(host).refresh();
      expect(picture(host)[0]).toBe('❯ root   1');
    });

    it('should hold a declared width and a maximum', () => {
      const host = procs({
        columns: [
          { key: 'user', maxWidth: 6 },
          { key: 'name', width: 4 },
        ],
        head: false,
      });
      expect(picture(host).slice(0, 3)).toEqual([
        '❯ root    lau…',
        '  chris   node',
        '  _wind…  Win…',
      ]);
    });

    it('should follow columns an app replaces: one hidden, one widened', () => {
      const columns = new State<readonly DataTableColumn<Proc>[]>(COLUMNS);
      const host = procs({ columns });
      expect(picture(host, 48)[0]).toBe('    PID  USER             CPU%  NAME');

      columns.set([
        COLUMNS[0] as DataTableColumn<Proc>,
        { ...(COLUMNS[3] as DataTableColumn<Proc>), grow: 0, width: 20 },
      ]);
      flush();
      expect(picture(host, 48).slice(0, 2)).toEqual(['    PID  NAME', '❯     1  launchd']);
      expect(control(host).shown()).toEqual(['pid', 'name']);
    });

    // a new column set that fits to the same layout -- the same columns shown at the
    // same widths -- still redraws the rows, which only a hidden or a widened column
    // used to make it do
    it('should redraw the rows when the columns swap, at the same widths', () => {
      const user: DataTableColumn<Proc> = { header: 'USER', key: 'user', width: 8 };
      const name: DataTableColumn<Proc> = { header: 'NAME', key: 'name', width: 8 };
      const columns = new State<readonly DataTableColumn<Proc>[]>([user, name]);
      const host = procs({ columns });
      expect(picture(host, 40).slice(0, 2)).toEqual(['  USER      NAME', '❯ root      launchd']);

      columns.set([name, user]);
      flush();
      expect(picture(host, 40).slice(0, 2)).toEqual(['  NAME      USER', '❯ launchd   root']);
    });

    it("should redraw the rows when a column's format changes and its width does not", () => {
      const cpu = (format: (v: unknown) => string): DataTableColumn<Proc> => ({
        align: 'right',
        format,
        header: 'CPU',
        key: 'cpu',
        width: 6,
      });
      const columns = new State<readonly DataTableColumn<Proc>[]>([
        cpu((v) => (v as number).toFixed(1)),
      ]);
      const host = procs({ columns });
      expect(picture(host, 20)[1]).toBe('❯    0.1');

      columns.set([cpu((v) => `${Math.round((v as number) * 10)}‰`)]);
      flush();
      expect(picture(host, 20)[1]).toBe('❯     1‰');
    });
  });

  describe('live rows', () => {
    /** A machine of `n` processes whose CPU moves every tick, and whose processes come and go. */
    function machine(n: number, seed: number) {
      const roll = random(seed);
      let next = n + 1;
      const rows = new State<readonly Proc[]>(
        Array.from({ length: n }, (_, i) => ({
          cpu: Math.round(roll() * 1000) / 10,
          name: `proc-${i + 1}`,
          pid: i + 1,
          user: 'chris',
        }))
      );
      /** A second: every process gets a new reading, two exit and two start. */
      const tick = (keep: ReadonlySet<number>): void => {
        const now = rows.get().filter((p, i) => keep.has(p.pid) || (i * 7 + next) % 97 !== 0);
        const exited = rows.get().length - now.length;
        const started = Array.from({ length: Math.max(2, exited) }, () => {
          const pid = next++;
          return { cpu: 0, name: `proc-${pid}`, pid, user: 'chris' };
        });
        rows.set([...now, ...started].map((p) => ({ ...p, cpu: Math.round(roll() * 1000) / 10 })));
        flush();
      };
      return { rows, tick };
    }

    it('should follow its last row as rows are appended, through the tail it was handed (SIG-470)', () => {
      const rows = new State<readonly Proc[]>(PROCS);
      const tail = new State(true);
      const host = procs({ rows, tail }, 3);
      picture(host);
      expect(control(host).selection.current.get()).toBe(7);

      rows.set([...rows.get(), { cpu: 1, name: 'zsh', pid: 99, user: 'chris' }]);
      flush();
      expect(control(host).selection.current.get()).toBe(99);
      expect(picture(host).at(-1)).toMatch(/^❯ +99 .* zsh$/);

      // a move off the last row stops it, in the state the app holds
      press(host, 'up');
      expect(tail.get()).toBe(false);
      rows.set([...rows.get(), { cpu: 2, name: 'vim', pid: 100, user: 'chris' }]);
      flush();
      expect(control(host).selection.current.get()).toBe(7);
    });

    it('should keep the selection on its process and the view where it was while every row changes, htop-style', () => {
      const { rows, tick } = machine(200, 3);
      const host = procs({ follow: true, multiple: true, rows }, 11);
      const { scroll, selection } = control(host);
      picture(host);
      selection.moveTo(60);
      selection.toggle();
      selection.moveTo(64);
      flush();
      picture(host);
      const pid = selection.current.get() as number;
      const ticked = selection.selected.get();
      let y = scroll.viewport.scroll?.y as number;
      expect(y).toBe(55);

      let moved = 0;
      for (let second = 0; second < 30; second++) {
        tick(new Set([pid, ...ticked]));
        const lines = picture(host);
        expect(selection.current.get()).toBe(pid);
        expect(selection.selected.get()).toBe(ticked);
        expect(lines.find((line) => line.startsWith('❯'))).toMatch(new RegExp(`\\s${pid}\\s`));
        // processes that exit above the cursor carry it up the screen, and the view
        // moves only once it would otherwise leave the top: by exactly that much
        const now = scroll.viewport.scroll?.y as number;
        expect(now).toBe(Math.min(y, selection.index()));
        moved += now === y ? 0 : 1;
        y = now;
      }
      // both halves were exercised: ticks that left the view alone, and ticks that
      // had to follow the cursor
      expect(moved).toBeGreaterThan(0);
      expect(moved).toBeLessThan(30);
      // only the rows on screen were ever built, every tick
      expect(every(host).filter((e) => e.classes.includes('sigil-list-row'))).toHaveLength(10);
    });

    it('should hold the view still while every value changes and nobody exits', () => {
      const rows = new State<readonly Proc[]>(
        Array.from({ length: 100 }, (_, i) => ({ cpu: 0, name: `p${i}`, pid: i, user: '' }))
      );
      const host = procs({ rows }, 11);
      const { scroll, selection } = control(host);
      picture(host);
      selection.moveTo(40);
      flush();
      // the wheel takes the view away from the cursor, which stays where it was
      scroll.viewport.scrollTo(0, 70);
      picture(host);
      const roll = random(5);
      for (let second = 0; second < 10; second++) {
        rows.set(rows.get().map((p) => ({ ...p, cpu: Math.round(roll() * 100) })));
        flush();
        picture(host);
        expect(scroll.viewport.scroll?.y).toBe(70);
        expect(selection.current.get()).toBe(40);
      }
    });

    it('should follow the selected process through a re-sort by a live column, and keep it on screen', () => {
      const { rows, tick } = machine(200, 11);
      const host = procs({ follow: true, rows, sort: { column: 'cpu', descending: true } }, 11);
      const { selection } = control(host);
      picture(host);
      selection.moveTo(5);
      flush();
      const pid = selection.current.get() as number;
      const places = new Set<number>();

      for (let second = 0; second < 30; second++) {
        tick(new Set([pid]));
        const lines = picture(host);
        expect(selection.current.get()).toBe(pid);
        expect(lines.find((line) => line.startsWith('❯'))).toMatch(new RegExp(`\\s${pid}\\s`));
        places.add(selection.index());
      }
      // and it really did move: a re-sort by CPU carried it about the table
      expect(places.size).toBeGreaterThan(5);
    });

    it('should keep the cursor at its place on screen by default while a live column re-sorts', () => {
      const { rows, tick } = machine(200, 11);
      const host = procs({ rows, sort: { column: 'cpu', descending: true } }, 11);
      const { scroll, selection } = control(host);
      picture(host);
      selection.moveTo(5);
      flush();
      const top = scroll.viewport.scroll?.y;
      const pids = new Set<number>();

      for (let second = 0; second < 30; second++) {
        tick(new Set());
        const lines = picture(host);
        // the highlight stays on the sixth row and the view does not move...
        expect(selection.index()).toBe(5);
        expect(scroll.viewport.scroll?.y).toBe(top);
        expect(lines.findIndex((line) => line.startsWith('❯'))).toBe(6);
        pids.add(selection.current.get() as number);
      }
      // ...while the process on that row changes under it, which is the point
      expect(pids.size).toBeGreaterThan(5);
    });

    it('should follow or stay as a State says, toggled while the table is up', () => {
      const { rows, tick } = machine(200, 11);
      const follow = new State(false);
      const host = procs({ follow, rows, sort: { column: 'cpu', descending: true } }, 11);
      const { selection } = control(host);
      picture(host);
      selection.moveTo(5);
      flush();
      tick(new Set());
      picture(host);
      expect(selection.index()).toBe(5);

      follow.set(true);
      const pid = selection.current.get() as number;
      const places = new Set<number>();
      for (let second = 0; second < 30; second++) {
        tick(new Set([pid]));
        picture(host);
        expect(selection.current.get()).toBe(pid);
        places.add(selection.index());
      }
      expect(places.size).toBeGreaterThan(5);
    });

    it('should refuse a follow that is not a boolean or a State', () => {
      expect(() => procs({ follow: 'yes' as never })).toThrow(/follow/);
    });

    it('should leave the cursor on the row that took the place of a process that exited', () => {
      const rows = new State<readonly Proc[]>(PROCS);
      const host = procs({ rows });
      control(host).selection.current.set(42);
      flush();
      rows.set(PROCS.filter((p) => p.pid !== 42));
      flush();
      expect(control(host).selection.current.get()).toBe(7);
    });

    describe('rows replaced in place (SIG-378)', () => {
      /** The cells on screen, which a reading is meant to rewrite rather than build again. */
      /** The table drawn at a width where nothing is cut, without its empty rows. */
      const lines = (host: Element): string[] => picture(host, 60).filter((line) => line !== '');
      const cellsOf = (host: Element): Element[] =>
        every(host).filter((e) => e.classes.includes('sigil-table-cell'));

      it('should write a new reading into the cells on screen, with no row built again, when every row is replaced and re-sorted', () => {
        const rows = new State<readonly Proc[]>(PROCS);
        let formatted = 0;
        const columns = COLUMNS.map((column) =>
          column.key === 'cpu'
            ? {
                ...column,
                format: (cpu: unknown) => {
                  formatted++;
                  return (cpu as number).toFixed(1);
                },
              }
            : column
        );
        const host = procs({ columns, rows, sort: { column: 'cpu', descending: true } });
        expect(lines(host).slice(1)).toEqual([
          '❯    42  chris            12.5  node',
          '      7  _windowserver     3.0  WindowServer',
          '      1  root              0.1  launchd',
        ]);
        const before = cellsOf(host);
        const rowsBefore = every(host).filter((e) => e.classes.includes('sigil-list-row'));
        formatted = 0;

        rows.set(PROCS.map((p) => ({ ...p, cpu: p.pid === 1 ? 99 : p.cpu / 2 })));
        flush();

        // the same elements, in the same places, showing the new order (the cursor keeps its place)
        expect(cellsOf(host)).toEqual(before);
        expect(every(host).filter((e) => e.classes.includes('sigil-list-row'))).toEqual(rowsBefore);
        expect(lines(host).slice(1)).toEqual([
          '❯     1  root             99.0  launchd',
          '     42  chris             6.3  node',
          '      7  _windowserver     1.5  WindowServer',
        ]);
        // each row formatted once to be measured, the column having no width of its own,
        // and once to be written: nothing was built to be formatted a third time
        expect(formatted).toBe(6);
      });

      it('should keep the cursor and the ticks on their processes through a re-sort', () => {
        const rows = new State<readonly Proc[]>(PROCS);
        const host = procs({ follow: true, multiple: true, rows, sort: { column: 'cpu' } });
        control(host).selection.current.set(42);
        control(host).selection.toggle(1);
        flush();
        expect(
          lines(host)
            .slice(1)
            .map((line) => line.slice(0, 4))
        ).toEqual(['  ◉ ', '  ◯ ', '❯ ◯ ']);

        rows.set(PROCS.map((p) => ({ ...p, cpu: 100 - p.cpu })));
        flush();

        // the order turned over, and the cursor and the tick went with their processes
        expect(
          lines(host)
            .slice(1)
            .map((line) => line.slice(0, 4))
        ).toEqual(['❯ ◯ ', '  ◯ ', '  ◉ ']);
        expect(control(host).selection.current.get()).toBe(42);
        expect(control(host).rowElement(42)?.classes).toContain('is-current');
        expect(control(host).rowElement(1)?.classes).toContain('is-selected');
        expect(control(host).rowElement(7)?.classes).not.toContain('is-selected');
      });

      it('should build a row again when a cell is a view, which a new reading cannot rewrite', () => {
        const rows = new State([{ name: 'lint', state: 'PASS' }]);
        const host = DataTable({
          ascii: false,
          columns: [
            { key: 'name' },
            {
              format: (state) => badgeView(state as string, { colorLevel: 0 }),
              key: 'state',
              width: 6,
            },
          ],
          head: false,
          key: (r) => r.name,
          props: { height: 2 },
          rows,
          scrollbar: false,
        });
        const before = control<string>(host).rowElement('lint');
        expect(lines(host)).toEqual(['❯ lint  [PASS]']);

        rows.set([{ name: 'lint', state: 'FAIL' }]);
        flush();

        expect(lines(host)).toEqual(['❯ lint  [FAIL]']);
        expect(control<string>(host).rowElement('lint')).not.toBe(before);
      });

      it('should draw a column that grew for a new reading, from the rows built again at its width', () => {
        const rows = new State<readonly Proc[]>(PROCS);
        const host = procs({ rows });
        picture(host);

        rows.set([...PROCS.slice(0, 2), { cpu: 3, name: 'a-much-longer-name', pid: 7, user: 'x' }]);
        flush();

        expect(lines(host).at(-1)).toMatch(/a-much-longer-name$/);
      });

      it('should ask for the class of a row again when its process is replaced, without building it again', () => {
        const rows = new State<readonly Proc[]>(PROCS);
        const host = procs({ rowClass: (p) => (p.cpu > 10 ? 'sigil-error' : undefined), rows });
        picture(host);
        const row = control(host).rowElement(1) as Element;
        expect(row.classes).not.toContain('sigil-error');

        rows.set(PROCS.map((p) => (p.pid === 1 ? { ...p, cpu: 50 } : p)));
        flush();
        expect(control(host).rowElement(1)).toBe(row);
        expect(row.classes).toContain('sigil-error');

        rows.set(PROCS);
        flush();
        expect(row.classes).not.toContain('sigil-error');
      });
    });
  });

  describe('pages (SIG-458)', () => {
    // seven processes in an order that is not the order of any column, so a page
    // that was sorted on its own and a page cut from the sorted whole differ
    const MANY: readonly Proc[] = ['kernel', 'bash', 'zsh', 'node', 'vim', 'git', 'tmux'].map(
      (name, i) => ({ cpu: i, name, pid: i + 1, user: 'u' })
    );

    /** The names on the page as drawn, which is the last word of each row. */
    const names = (host: Element): (string | undefined)[] =>
      picture(host, 48)
        .slice(1)
        .filter((line) => line.trim() !== '')
        .map((line) => line.trim().split(/\s+/).at(-1));

    it('should sort every row before cutting a page, so each page carries on from the last', () => {
      const pages = createPaginator({ perPage: 3 });
      const host = procs({ paginator: pages, rows: MANY, sort: { column: 'name' } }, 4);
      expect(names(host)).toEqual(['bash', 'git', 'kernel']);
      expect(pages.total).toBe(7);
      expect(pages.pages).toBe(3);
      pages.next();
      flush();
      expect(names(host)).toEqual(['node', 'tmux', 'vim']);
      pages.next();
      flush();
      expect(names(host)).toEqual(['zsh']);
      // a sort by a heading orders every page, not the one in view
      clickHeading(host, 'NAME');
      expect(names(host)).toEqual(['bash']);
      pages.first();
      flush();
      expect(names(host)).toEqual(['zsh', 'vim', 'tmux']);
    });

    it('should write the total as the rows come and go, and keep the page in range', () => {
      const rows = new State<readonly Proc[]>(MANY);
      const pages = createPaginator({ perPage: 3 });
      const host = procs({ paginator: pages, rows, sort: { column: 'name' } }, 4);
      picture(host, 48);
      pages.last();
      flush();
      expect(names(host)).toEqual(['zsh']);
      // the last page goes, and the table shows the page that is last now
      rows.set(MANY.filter((p) => p.name !== 'zsh'));
      flush();
      expect(names(host)).toEqual(['node', 'tmux', 'vim']);
      expect(pages.total).toBe(6);
      expect(pages.page).toBe(1);
      expect(pages.onLastPage).toBe(true);
      // and growing again does not spring back to a page it was clamped from
      rows.set(MANY);
      flush();
      expect(pages.page).toBe(1);
      expect(names(host)).toEqual(['node', 'tmux', 'vim']);
      // nothing at all is one page, with the empty state under the heading
      rows.set([]);
      flush();
      expect(pages.pages).toBe(1);
      expect(picture(host, 48)[1]?.trim()).toBe('Nothing to show');
    });

    it('should keep the ticks on their rows across a page turn, and activate a row of the page shown', () => {
      const selected = new State<ReadonlySet<number>>(new Set());
      const pages = createPaginator({ perPage: 3 });
      const opened: number[] = [];
      const host = procs(
        {
          multiple: true,
          onActivate: (pid) => opened.push(pid),
          paginator: pages,
          rows: MANY,
          selected,
          sort: { column: 'name' },
        },
        4
      );
      picture(host, 48);
      press(host, 'space'); // bash
      pages.next();
      flush();
      press(host, 'down');
      press(host, 'space'); // tmux
      press(host, 'enter');
      expect(opened).toEqual([7]);
      const byName = (ids: Iterable<number>): string[] =>
        [...ids].map((id) => MANY.find((p) => p.pid === id)?.name ?? '').sort();
      expect(byName(selected.get())).toEqual(['bash', 'tmux']);
      pages.previous();
      flush();
      // the tick on page one is still drawn there
      expect(picture(host, 48)[1]).toContain('◉');
      expect(picture(host, 48)[2]).toContain('◯');
    });

    it('should tick and untick the page shown on Ctrl-A, and leave the ticks on other pages alone', () => {
      const selected = new State<ReadonlySet<number>>(new Set());
      const pages = createPaginator({ perPage: 3 });
      const host = procs(
        { multiple: true, paginator: pages, rows: MANY, selected, sort: { column: 'name' } },
        4
      );
      picture(host, 48);
      press(host, 'space'); // bash, on page one
      pages.next();
      flush();
      press(host, 'a', { ctrl: true });
      const byName = (): string[] =>
        [...selected.get()].map((id) => MANY.find((p) => p.pid === id)?.name ?? '').sort();
      expect(byName()).toEqual(['bash', 'node', 'tmux', 'vim']);
      press(host, 'a', { ctrl: true });
      expect(byName()).toEqual(['bash']);
    });

    it('should measure the columns over every row, so turning the page moves no column', () => {
      const pages = createPaginator({ perPage: 3 });
      const rows = MANY.map((p) => (p.name === 'zsh' ? { ...p, user: 'a-much-longer-user' } : p));
      const host = procs({ paginator: pages, rows, sort: { column: 'name' } }, 4);
      const head = picture(host, 60)[0];
      pages.last();
      flush();
      expect(picture(host, 60)[0]).toBe(head);
      expect(head).toContain('USER                ');
    });

    it('should cut the page by the rows as they are, when Enter comes before the total is written', () => {
      // the paginator's total is written by an effect, a step behind the rows; a
      // page cut by it would be the old last page of a list that no longer has one,
      // and an Enter in the same read would find no row to activate
      const rows = new State<readonly Proc[]>(MANY);
      const pages = createPaginator({ perPage: 3 });
      const opened: string[] = [];
      const host = procs(
        {
          onActivate: (_, p) => opened.push(p.name),
          paginator: pages,
          rows,
          sort: { column: 'name' },
        },
        4
      );
      picture(host, 48);
      pages.last();
      flush();
      rows.set(MANY.filter((p) => p.name !== 'zsh'));
      press(host, 'enter');
      expect(opened).toEqual(['node']);
    });

    it('should refuse a paginator that is not one', () => {
      expect(() =>
        DataTable({ columns: ['a'], paginator: { page: 0 } as never, rows: [] })
      ).toThrow('Expected data table paginator to be what createPaginator() returns');
    });

    it('should let go of the paginator when it is disposed', () => {
      const pages = createPaginator({ perPage: 3 });
      const rows = new State<readonly Proc[]>(MANY);
      const sinks = (source: object): number =>
        (source as unknown as { sinks: Set<unknown> }).sinks.size;
      for (let i = 0; i < 5; i++) {
        let host: Element | undefined;
        const dispose = createRoot((done) => {
          host = procs({ paginator: pages, rows });
          return done;
        });
        flush();
        dispose();
        press(host as Element, 'down');
        control(host as Element).selection.index();
        flush();
      }
      expect(sinks(rows)).toBe(0);
      expect(sinks(pages.state.page)).toBe(0);
      expect(sinks(pages.state.perPage)).toBe(0);
    });
  });

  it('should keep the heading over the empty state', () => {
    const host = procs({ empty: 'No processes', rows: [] });
    expect(picture(host, 48).slice(0, 2)).toEqual([
      '    PID  USER      CPU%  NAME',
      'No processes',
    ]);
  });

  it('should pass the list its activation and its disabled rows', () => {
    const opened: number[] = [];
    const host = procs({
      disabled: (p) => p.pid === 42,
      onActivate: (pid) => opened.push(pid),
    });
    picture(host, 48);
    press(host, 'down');
    press(host, 'enter');
    expect(opened).toEqual([7]);
  });

  it('should activate a row of the filtered rows when Enter comes before the next frame', () => {
    // the filter and the Enter in one read: the list takes the rows as they are
    // now before it reads the cursor, rather than the rows its last frame keyed,
    // where `launchd` -- which the filter drops -- is still first (SIG-469)
    const filter = new State('');
    const rows = new Computed(() => PROCS.filter((p) => p.name.includes(filter.get())));
    const opened: number[] = [];
    const host = procs({ onActivate: (pid) => opened.push(pid), rows });
    picture(host, 48);

    filter.set('o');
    press(host, 'enter');

    expect(opened).toEqual([42]);
  });

  it('should tick the rows it is handed as selected, and keep the ticks in a State it is handed', () => {
    // the prop was declared, documented and dropped on the way to the list, so a
    // table started with nothing ticked and an app's State never heard a Space
    const ticked = picture(procs({ multiple: true, selected: [42] }), 48);
    expect(ticked[2]).toBe('  ◉    42  chris            12.5  node');

    const selected = new State<ReadonlySet<number>>(new Set([7]));
    const host = procs({ multiple: true, selected });
    picture(host, 48);
    expect(control(host).selection.selected).toBe(selected);
    press(host, 'space');
    expect([...selected.get()].sort((a, b) => a - b)).toEqual([1, 7]);
  });

  describe('a row class', () => {
    /** A process over 10% is hot, which colours its row as k9s colours a crashing pod. */
    const hot = (p: Proc): string | undefined => (p.cpu > 10 ? 'sigil-error' : undefined);

    /** The rows' boxes, by the name each draws. */
    function rowOf(host: Element, name: string): Element {
      const found = every(host).find(
        (e) =>
          e.classes.includes('sigil-list-row') &&
          every(e).some((under) => under.text?.trim() === name)
      );
      if (!found) {
        throw new Error(`no row ${name}`);
      }
      return found;
    }

    /**
     * The inverse attribute and the foreground in effect at each word of a line, as a
     * terminal would read the SGR before it: what a reader of the row actually sees.
     */
    function attrs(line: string, words: readonly string[]): { fg: number; inverse: boolean }[] {
      const out: { fg: number; inverse: boolean }[] = [];
      let fg = 39;
      let inverse = false;
      let at = 0;
      const plain: string[] = [];
      const state: { fg: number; inverse: boolean }[] = [];
      const SGR = new RegExp(`^${String.fromCharCode(0x1b)}\\[([\\d;]*)m`);
      while (at < line.length) {
        const sgr = SGR.exec(line.slice(at));
        if (sgr) {
          for (const code of (sgr[1] || '0').split(';').map(Number)) {
            if (code === 0) {
              fg = 39;
              inverse = false;
            } else if (code === 7 || code === 27) {
              inverse = code === 7;
            } else if ((code >= 30 && code <= 39) || (code >= 90 && code <= 97)) {
              fg = code;
            }
          }
          at += sgr[0].length;
          continue;
        }
        plain.push(line[at] as string);
        state.push({ fg, inverse });
        at++;
      }
      const text = plain.join('');
      for (const word of words) {
        const found = text.indexOf(word);
        if (found < 0) {
          throw new Error(`no ${word} in ${text}`);
        }
        out.push(state[found] as { fg: number; inverse: boolean });
      }
      return out;
    }

    /** The table at the sixteen colours, which is where a role is a colour. */
    function coloured(host: Element): string[] {
      return renderToLines(host, { cascade: themedCascade(), colorLevel: 1, width: 48 });
    }

    const NODE = ['42', 'chris', '12.5', 'node'];

    it('should colour a row across every column, and keep the focus reading over it', () => {
      const host = procs({ rowClass: hot });
      const list = control(host).list;
      list.onFocusChange?.(list, true);
      flush();

      // off the cursor: every cell of the hot row red, the row under the cursor the
      // focus's inverse in the terminal's own colour, the third row neither
      let lines = coloured(host);
      expect(attrs(lines[2] as string, NODE)).toEqual(NODE.map(() => ({ fg: 31, inverse: false })));
      expect(attrs(lines[1] as string, ['launchd'])).toEqual([{ fg: 39, inverse: true }]);
      expect(attrs(lines[3] as string, ['WindowServer'])).toEqual([{ fg: 39, inverse: false }]);

      // on it: still red, and inverse over the red, so the cursor is told apart from
      // a hot row it is not on
      press(host, 'down');
      lines = coloured(host);
      expect(attrs(lines[2] as string, NODE)).toEqual(NODE.map(() => ({ fg: 31, inverse: true })));
      expect(attrs(lines[1] as string, ['launchd'])).toEqual([{ fg: 39, inverse: false }]);
      expect(rowOf(host, 'node').classes).toEqual(
        expect.arrayContaining(['sigil-error', 'is-current', 'sigil-focus'])
      );
    });

    it('should tell a hot row, the focused row and a focused hot row apart under MONO', () => {
      // SIG-452: MONO drew the error role as inverse, which is the focus's own
      // declaration, so a crashing row and the focused row were the same cells and
      // only the pointer told them apart
      const host = procs({ rowClass: hot });
      const list = control(host).list;
      list.onFocusChange?.(list, true);
      flush();

      /** The attributes in effect at the first cell of a word, as a terminal reads them. */
      function look(line: string, word: string): string {
        const on = new Set<string>();
        const names = new Map([
          [1, 'bold'],
          [3, 'italic'],
          [7, 'inverse'],
        ]);
        const off = new Map([
          [22, 'bold'],
          [23, 'italic'],
          [27, 'inverse'],
        ]);
        const SGR = new RegExp(`^${String.fromCharCode(0x1b)}\\[([\\d;]*)m`);
        let at = 0;
        let plain = '';
        const seen: string[] = [];
        while (at < line.length) {
          const sgr = SGR.exec(line.slice(at));
          if (sgr) {
            for (const code of (sgr[1] || '0').split(';').map(Number)) {
              if (code === 0) on.clear();
              else if (names.has(code)) on.add(names.get(code) as string);
              else if (off.has(code)) on.delete(off.get(code) as string);
            }
            at += sgr[0].length;
            continue;
          }
          plain += line[at];
          seen.push([...on].sort().join('+'));
          at++;
        }
        const found = plain.indexOf(word);
        if (found < 0) {
          throw new Error(`no ${word} in ${plain}`);
        }
        return seen[found] as string;
      }

      const mono = (): string[] =>
        renderToLines(host, { cascade: themedCascade({ theme: MONO }), colorLevel: 1, width: 48 });

      // cursor on the first row: a hot row, the focused row and an ordinary row are three looks
      let lines = mono();
      const hotRow = look(lines[2] as string, 'node');
      const focused = look(lines[1] as string, 'launchd');
      const plain = look(lines[3] as string, 'WindowServer');
      expect(focused).toBe('inverse');
      expect(hotRow).toBe('bold+italic');
      expect(plain).toBe('');

      // cursor on the hot row: still told from the focused row of an ordinary one
      press(host, 'down');
      lines = mono();
      expect(look(lines[2] as string, 'node')).toBe('bold+inverse+italic');
      expect(look(lines[2] as string, 'node')).not.toBe(focused);
      expect(look(lines[1] as string, 'launchd')).toBe('');
    });

    it('should draw nothing at colour level 0 but what a table without one draws', () => {
      const plain = procs();
      const marked = procs({ rowClass: hot });
      expect(picture(marked, 48)).toEqual(picture(plain, 48));
      press(marked, 'down');
      expect(picture(marked, 48)[2]).toBe('❯    42  chris            12.5  node');
    });

    it('should ask again when a row object is replaced, and not when one changes in place', () => {
      // copies, since one of them is changed in place below
      const rows = new State<readonly Proc[]>(PROCS.map((p) => ({ ...p })));
      const host = procs({ rowClass: hot, rows });
      picture(host, 48);
      expect(rowOf(host, 'node').classes).toContain('sigil-error');

      // a live table changes a row by replacing it, which rebuilds it
      rows.set(rows.get().map((p) => (p.pid === 42 ? { ...p, cpu: 1 } : p)));
      flush();
      picture(host, 48);
      expect(rowOf(host, 'node').classes).not.toContain('sigil-error');

      // a row changed in place is not rebuilt, so its class is the one it was built with
      // until refresh(), as its cells are
      const launchd = rows.get()[0] as Proc;
      launchd.cpu = 50;
      rows.set([...rows.get()]);
      flush();
      picture(host, 48);
      expect(rowOf(host, 'launchd').classes).not.toContain('sigil-error');
      control(host).refresh();
      flush();
      picture(host, 48);
      expect(rowOf(host, 'launchd').classes).toContain('sigil-error');
    });
  });

  it('should refuse what it cannot use', () => {
    expect(() => DataTable({ columns: [], rows: 'abc' as never })).toThrow(
      'Expected data table rows to be an array, a State or a Computed'
    );
    expect(() => DataTable({ columns: 'abc' as never, rows: [] })).toThrow(
      'Expected data table columns to be an array, a State or a Computed'
    );
    expect(() => DataTable({ columns: ['a', 'a'], rows: [] })).toThrow(
      'Expected every data table column to have a name of its own: a is used twice'
    );
    expect(() => DataTable({ columns: [{ key: 'a', value: 3 as never }], rows: [] })).toThrow(
      'Expected data table column value to be a function'
    );
    expect(() => DataTable({ columns: [], key: 'id' as never, rows: [] })).toThrow(
      'Expected data table key to be a function'
    );
    expect(() => DataTable({ columns: [], rowClass: 'hot' as never, rows: [] })).toThrow(
      'Expected data table rowClass to be a function'
    );
    expect(() => DataTable({ columns: [], onSortChange: 'no' as never, rows: [] })).toThrow(
      'Expected data table onSortChange to be a function'
    );
    expect(() => DataTable({ columns: [], props: { onKey: () => {} } as never, rows: [] })).toThrow(
      'onKey'
    );
  });

  // a Computed is not a State, so it was wrapped as a sort to start from, and
  // refused as one naming the column `undefined`, which says the wrong thing
  it('should refuse a Computed sort, which a click on a heading could not write', () => {
    const by = new State({ column: 'a' });
    const sort = new Computed(() => by.get());
    expect(() => DataTable({ columns: ['a'], rows: [], sort: sort as never })).toThrow(
      'Expected data table sort to be a sort or a State, not a Computed, since the table writes it'
    );
  });

  // the cursor was taken as a key no row has, and never read again
  it('should refuse a Computed current, which the moves could not write', () => {
    const key = new State(0);
    const current = new Computed(() => key.get());
    expect(() => DataTable({ columns: ['a'], current: current as never, rows: [] })).toThrow(
      'Expected list current to be a key or a State, not a Computed, since the list writes it'
    );
  });

  it('should name a column with no key by its place', () => {
    const host = DataTable({
      ascii: false,
      columns: [{ header: 'A' }, { header: 'B' }],
      props: { height: 3 },
      rows: [
        ['x', 2],
        ['y', 1],
      ],
      scrollbar: false,
      sort: { column: '1' },
    });
    expect(picture(host).slice(0, 3)).toEqual(['  A    B ▲', '❯ y    1', '  x    2']);
  });

  it('should let go of its rows and its columns when it is disposed', () => {
    // the table's two Computeds read the rows and the columns, and a source holds
    // every sink that read it until the sink lets go: a table that did not would
    // stay reachable from a long-lived State for as long as the State lived
    const rows = new State<readonly Proc[]>(PROCS);
    const columns = new State<readonly DataTableColumn<Proc>[]>(COLUMNS);
    const sinks = (source: object): number =>
      (source as unknown as { sinks: Set<unknown> }).sinks.size;
    const sort = new State<DataTableSort | undefined>(undefined);
    for (let i = 0; i < 5; i++) {
      let host: Element | undefined;
      const dispose = createRoot((done) => {
        host = procs({ columns, rows, sort });
        return done;
      });
      flush();
      dispose();
      // what reaches a table after it is gone -- a key, a digit, a call on the
      // control -- asks for the columns and the order again, which would read each
      // Computed and link it to its source again
      press(host as Element, 'down');
      press(host as Element, '3');
      control(host as Element).sortBy('cpu');
      control(host as Element).shown();
      control(host as Element).refresh();
      control(host as Element).selection.index();
      flush();
    }
    expect(sinks(rows)).toBe(0);
    expect(sinks(columns)).toBe(0);
    expect(sinks(sort)).toBe(0);
    // and a table that is gone does not sort for the app that still holds the state
    expect(sort.get()).toBeUndefined();
  });

  it('should hand nothing to dataTableControl() for an element no table built', () => {
    expect(dataTableControl(box())).toBeUndefined();
  });
});

describe('describeDataTable()', () => {
  /** A router that records what it was told. */
  function recorder(): { live: Array<[string, DescribeOptions]>; router: DataTableDescriber } {
    const live: Array<[string, DescribeOptions]> = [];
    return {
      live,
      router: {
        describe(keys, opts) {
          const entry: [string, DescribeOptions] = [keys, opts];
          live.push(entry);
          return () => live.splice(live.indexOf(entry), 1);
        },
      },
    };
  }

  it('should describe the list keys and a digit per column on screen that sorts, scoped to the list', () => {
    const host = procs();
    const { live, router } = recorder();
    picture(host, 48);
    const off = describeDataTable(router, host);
    flush();
    const digits = () => live.filter(([keys]) => /^\d$/.test(keys)).map(([keys]) => keys);
    expect(digits()).toEqual(['1', '2', '3', '4']);
    expect(live.every(([, opts]) => opts.scope === control(host).list)).toBe(true);
    expect(live.map(([keys]) => keys)).toEqual(expect.arrayContaining(['up', 'down', 'home']));

    // USER hidden by a narrow terminal takes its digit with it
    picture(host, 30);
    flush();
    expect(digits()).toEqual(['1', '3', '4']);

    off();
    expect(live).toHaveLength(0);
  });

  it('should drop the digit of a column replaced by one that does not sort, at the same width', () => {
    const pid: DataTableColumn<Proc> = { align: 'right', header: 'PID', key: 'pid', width: 6 };
    const columns = new State<readonly DataTableColumn<Proc>[]>([
      pid,
      { header: 'USER', key: 'user', width: 8 },
    ]);
    const host = procs({ columns });
    const { live, router } = recorder();
    picture(host, 40);
    describeDataTable(router, host);
    flush();
    const digits = () => live.filter(([keys]) => /^\d$/.test(keys)).map(([keys]) => keys);
    expect(digits()).toEqual(['1', '2']);

    columns.set([pid, { header: 'USER', key: 'user', sortable: false, width: 8 }]);
    flush();
    picture(host, 40);
    flush();
    expect(digits()).toEqual(['1']);
  });

  it('should say open for Enter, or the word the options give, for a table with onActivate', () => {
    const host = procs({ onActivate: () => {} });
    const { live, router } = recorder();
    picture(host, 48);
    const enter = () =>
      live.filter(([keys]) => keys === 'enter').map(([, opts]) => opts.description);
    const off = describeDataTable(router, host);
    flush();
    expect(enter()).toEqual(['open']);
    off();
    describeDataTable(router, host, { activate: 'inspect' });
    flush();
    expect(enter()).toEqual(['inspect']);
  });

  it('should refuse an empty word for Enter before describing anything', () => {
    const host = procs({ onActivate: () => {} });
    const { live, router } = recorder();
    expect(() => describeDataTable(router, host, { activate: '' })).toThrow(
      'Expected activate to be a non-empty string'
    );
    flush();
    expect(live).toHaveLength(0);
  });

  it('should refuse an element that is not a table', () => {
    expect(() => describeDataTable(recorder().router, box())).toThrow(
      'Expected an element that DataTable() returned'
    );
  });
});

describe('a table under a real router', () => {
  it('should be reached by Tab, move on the arrows, sort on a digit, and list its keys', async () => {
    const term = createTestTerminal({ columns: 48, rows: 10 });
    const host = procs({ follow: true }, 6);
    const root = box({ 'flex-direction': 'column' }, host);
    renderToString(root, { width: 48 });
    resolveStyles(root);
    arrange(root, { height: 10, width: 48 });
    const input = createInput({ root, terminal: term.terminal });
    describeDataTable(input, host);
    const footer = keyHelp(input, { width: 80 });

    await term.press(KEYS.tab, KEYS.down, '3');
    flush();
    expect(input.focus.current.get()).toBe(control(host).list);
    expect(control(host).sort.get()).toEqual({ column: 'cpu', descending: true });
    // the cursor stayed on pid 42, which the sort moved to the top
    expect(control(host).selection.current.get()).toBe(42);
    expect(
      renderToString(footer, { cascade: themedCascade(), colorLevel: 0, width: 80 })
    ).toContain('1/2/3/4 sort');
    input.stop();
  });
});

describe('a table in a column too short for it (SIG-893)', () => {
  it('should keep the room its heading takes, rather than draw it over what is below', () => {
    // the host says no `min-height: 0`, so a column that is out of room pushes what
    // is below down instead of squeezing the table to nothing under its own heading
    const host = procs({ props: {} });
    const below = text('below', { 'flex-shrink': 0 });
    const root = box({ 'flex-direction': 'column', width: 48 }, host, below);
    const lines = renderToLines(root, {
      cascade: themedCascade(),
      colorLevel: 0,
      height: 1,
      width: 48,
    });

    expect(host.box?.height).toBeGreaterThanOrEqual(1);
    expect(below.box?.y).toBe(host.box?.height);
    expect(strip(lines[0] ?? '')).toContain('PID');
  });
});
