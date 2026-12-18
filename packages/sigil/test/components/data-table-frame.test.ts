import { DataTable } from '../../src/components/data-table.js';
import { type App, runApp } from '../../src/renderer/app.js';
import { State } from '../../src/signals/index.js';
import { createTestTerminal } from '../../src/testing/index.js';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * What a live table writes to the terminal in a frame (SIG-1256).
 *
 * The question was whether a `DataTable` repaints rows that did not change or
 * rewrites a whole cell where one column moved, because the system monitor's
 * table wrote about 3.3 KiB a frame. It does neither: the canvas diff compares
 * cells, a row's text is written in place, and what is on screen is the whole of
 * what a frame is compared against, so a reading that changes one character
 * costs that character and the cursor move to it. The 3.3 KiB is the stress
 * workload changing every figure of every visible row on every reading, which is
 * what it is built to do.
 *
 * Counted from the renderer's own account of a frame (`view.stats`) over the
 * test terminal, so the numbers are what a terminal would be sent. Every
 * figure here is exact rather than a ceiling, because the frames are the same
 * every run: nothing is random and nothing reads a clock.
 */

const apps: App[] = [];

afterEach(async () => {
  for (const app of apps.splice(0)) {
    app.exit();
    await app.exited;
  }
});

interface Process {
  cpu: number;
  mem: number;
  name: string;
  pid: number;
}

/** A thousand processes, in pid order, whose figures are all one digit and a tenth. */
function processes(): Process[] {
  return Array.from({ length: 1000 }, (_, i) => ({
    cpu: (i % 9) + 0.5,
    mem: ((i * 7) % 9) + 0.5,
    name: `proc${i % 10}`,
    pid: 100 + i,
  }));
}

/**
 * A table over those rows on an 80 by 20 screen, drawn, with a way to take a reading.
 *
 * The rows are in pid order and nothing sorts them, so a reading that changes a
 * figure moves no row: what a frame writes is the figure.
 */
function mount() {
  const term = createTestTerminal({ columns: 80, rows: 20 });
  let data = processes();
  const rows = new State(data);
  const app = runApp(
    () =>
      DataTable<Process, number>({
        ascii: false,
        columns: [
          { align: 'right', header: 'PID', key: 'pid', width: 6 },
          { align: 'right', format: (v) => (v as number).toFixed(1), header: 'CPU%', key: 'cpu' },
          { align: 'right', format: (v) => (v as number).toFixed(1), header: 'MEM%', key: 'mem' },
          { grow: 1, header: 'NAME', key: 'name', minWidth: 4 },
        ],
        key: (p) => p.pid,
        props: { 'flex-grow': 1, 'min-height': 0 },
        rows,
      }),
    // a frame period nobody reaches, so every frame here is one this test asked for
    { console: false, detect: false, frameMs: 60_000, gatherStats: true, terminal: term.terminal }
  );
  apps.push(app);
  app.view.frame();

  /** Takes a reading: every row is a new object, `change` says what moved. */
  const read = (change: (p: Process, index: number) => Process = (p) => p) => {
    data = data.map((p, i) => change({ ...p }, i));
    rows.set(data);
    app.view.frame();
    const { bytes, cells, painted } = app.view.stats ?? { bytes: -1, cells: -1, painted: false };
    return { bytes, cells, painted, screen: [...term.viewport] };
  };
  return { app, read, term };
}

describe('what a live table writes in a frame', () => {
  it('should write nothing when a reading replaces every row with the same figures', () => {
    const { read } = mount();
    // two readings, so the first one's own settling (a width held, a row built) is behind us
    read();
    const same = read();

    expect(same.painted).toBe(false);
    expect(same.bytes).toBe(0);
    expect(same.cells).toBe(0);
  });

  it('should write the cells that changed and nothing else, when a few rows move', () => {
    const { read } = mount();
    read();
    // row 3 draws 3.5 -> 4.5 in its MEM% column, which is one character: the 3 becomes a 4
    const one = read((p, i) => (i === 3 ? { ...p, mem: p.mem + 1 } : p));

    expect(one.cells).toBe(1);
    // the glyph, and the cursor move to it: nothing here changes a style, so no style
    // sequence is written, and ten bytes is a move down, a move right and the digit
    expect(one.bytes).toBe(10);
    // and the one cell is the right one: row 3 is the fifth line, under the heading
    expect(one.screen[4]).toMatch(/3\.5\s+4\.5/);

    // three rows, each its own cell: three cells, and a move to each of them
    const three = read((p, i) => (i === 1 || i === 5 || i === 9 ? { ...p, cpu: p.cpu + 1 } : p));
    expect(three.cells).toBe(3);
    expect(three.bytes).toBeLessThan(40);
  });

  it('should not move a column when the widest value leaves, and so not rewrite its rows', () => {
    const { read } = mount();
    read();
    // a row on screen goes to 12345.0, which is wider than the column the others set
    const wide = read((p, i) => (i === 2 ? { ...p, cpu: 12345 } : p));
    expect(wide.cells).toBeGreaterThan(0);

    // and comes back. The column only grows, so every other row stays where it is
    // and the one row's figure is the whole of the frame: `12345.0` to `    2.5` changes
    // six cells and writes the seven from the first to the last, the point between
    // them too. A table that shrank to what is in view would write every visible
    // row's columns to the right of it
    const back = read((p, i) => (i === 2 ? { ...p, cpu: 2.5 } : p));
    expect(back.cells).toBe(7);

    // the same reading again writes nothing
    const again = read();
    expect(again.bytes).toBe(0);
  });
});
