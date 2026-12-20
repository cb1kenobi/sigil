/**
 * Ink's side of the stress frame, moved from `docs/ink-opentui/ink-stress.mjs`
 * (SIG-933): a thousand rows sorted in the frame, the four chart panels as strings,
 * a state update in and Ink's `onRender` out. What changed is that the harness it
 * shared with the other scenarios is `mountInk()` and the frames come back as data.
 */
import { measureChanges, readScreen } from './ink.mjs';
import {
  BODY_ROWS,
  cells,
  CHART_ROWS,
  createFeed,
  FRAMES,
  H,
  sortRows,
  W,
  WARMUP,
  WIDTHS,
} from './stress-data.mjs';
import { Box, Text } from 'ink';
import React, { useState } from 'react';

const h = React.createElement;

const Panel = ({ children, title, ...props }) =>
  h(
    Box,
    { borderStyle: 'round', flexDirection: 'column', ...props },
    h(Text, null, title),
    children
  );

const cell = (text, i, bold) =>
  h(
    Box,
    { flexGrow: i === 5 ? 1 : 0, key: i, marginRight: 2, width: WIDTHS[i] },
    h(Text, { bold, wrap: 'truncate' }, text)
  );

function App({ handle, step }) {
  const [data, set] = useState(step);
  handle.set = set;
  const [cpu, net, bars, mem] = data.charts;
  const titles = [
    `cpu · ${data.hist.cpu.at(-1).toFixed(0)}%`,
    'network',
    `cores · ${data.snap.cores.length}`,
    'memory',
  ];
  return h(
    Box,
    { flexDirection: 'column', height: H, width: W },
    h(
      Box,
      { flexDirection: 'row', height: CHART_ROWS },
      ...[cpu, net, bars, mem].map((chart, i) =>
        h(Panel, { flexBasis: 0, flexGrow: 1, key: i, title: titles[i] }, h(Text, null, chart))
      )
    ),
    h(
      Panel,
      { flexGrow: 1, title: `processes · ${data.rows.length}` },
      h(
        Box,
        { flexDirection: 'row' },
        ...['PID', 'USER', 'CPU%', 'MEM%', 'RSS', 'NAME'].map((t, i) => cell(t, i, true))
      ),
      // Ink's panel has its title as a row of its own inside the border, where the
      // others have it on the border: one row fewer fits, and a 41st was laid out and
      // squeezed to nothing by Yoga's shrink, which drew one row from the middle short
      ...sortRows(data.rows)
        .slice(0, BODY_ROWS - 1)
        .map((p) =>
          h(Box, { flexDirection: 'row', key: p.pid }, ...cells(p).map((c, i) => cell(c, i, false)))
        )
    )
  );
}

/** The app and what moves it: the feed is outside the timer, as it was in the old script. */
function createStressApp(readings) {
  const step = createFeed(3, readings);
  const handle = { set: (_data) => {} };
  return { element: h(App, { handle, step }), next: () => handle.set(step()), step, handle };
}

/**
 * @param {number} readings - How many readings after the first.
 * @param {{ incremental?: boolean }} [opts]
 */
export function stressScreen(readings, { incremental = false } = {}) {
  const { element, handle, step } = createStressApp(readings + 2);
  return readScreen({
    element,
    columns: W,
    rows: H,
    incremental,
    change: () => handle.set(step()),
    changes: readings,
  });
}

/** @param {{ incremental?: boolean }} [opts] */
export async function measureStress({
  incremental = false,
  frames = FRAMES,
  warmup = WARMUP,
} = {}) {
  const { element, handle, step } = createStressApp(1 + warmup + frames + 1);
  // the reading is taken before the timer starts, as the old script took it
  let next;
  return measureChanges({
    element,
    columns: W,
    rows: H,
    incremental,
    change: () => handle.set(next),
    prepare: () => {
      next = step();
    },
    warmup,
    count: frames,
  });
}
