import { useApp } from '@ttylabs/sigil/app';
import {
  BarChart,
  DataTable,
  dataTableControl,
  keyHelp,
  LineChart,
  Panel,
  Series,
  Sparkline,
} from '@ttylabs/sigil/components';
import { badgeView } from '@ttylabs/sigil/components/badge';
import { describeDataTable } from '@ttylabs/sigil/components/data-table';
import { progressState } from '@ttylabs/sigil/components/progress';
import { box, text } from '@ttylabs/sigil/element';
import { createEffect, onCleanup, onMount } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { gradientColors } from '@ttylabs/sigil/style';

/**
 * The full-screen app in the home page's hero: the logo, sparklines, progress
 * bars, a line chart, a sortable table and a bar chart, all sigil components
 * over made-up numbers.
 *
 * It is a real app. `packages/cli/test/recordings/home-hero.ts` runs it on the
 * testing terminal and records it to `public/home/hero.cast`, which is what the
 * page plays; `pnpm record` writes the recording again after a change here.
 */

/** The seal, a cell a digit. */
const SEAL = ['1111111', '1000011', '1011111', '1000001', '1111101', '1100001', '1111111'];

/** Light to dark, the logo's own run of pinks. */
const PINKS = ['#ff86c4', '#ff2d95', '#a30d66'];

/** How many cells wide a deploy's bar is, and how many rows a day's bar can be. */
const BAR_CELLS = 32;
const DAY_ROWS = 11;

const css = (color) => `#${color.toString(16).padStart(6, '0')}`;
const ramp = (stops, steps) => gradientColors(stops, steps, { level: 3 }).map(css);

const ACROSS = ramp(PINKS.toReversed(), BAR_CELLS);
const DOWN = ramp(PINKS, DAY_ROWS)
  .map((color, at) => `.sigil-chart-bar-row:nth-child(${at + 1}) .sigil-accent { color: ${color} }`)
  .join('\n');

export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1 }
  .row { flex-direction: row }
  .col { flex-direction: column; flex: 1; min-width: 0 }
  .label { width: 9; color: #a99bc6 }
  .figure { width: 9; text-align: right; color: #f4f2f8 }
  .sigil-panel { border-color: #5b3fa6; padding: 0 1 }
  .sigil-heading { color: #f4f2f8 }
  .sigil-accent { color: #ff2d95 }
  .sigil-success { color: #6fdd7c }
  .sigil-info { color: #b494ff }
  .sigil-warn { color: #ffd166 }
  .sigil-error { color: #ff6a4d }
  .sigil-muted { color: #a99bc6; dim: false }
  ${DOWN}
`;

/** The same run of numbers every time, so that the recording is the same file. */
function dice() {
  let seed = 11;
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

const mix = (from, to, t) => from.map((channel, at) => channel + (to[at] - channel) * t);
const hex = (channels) =>
  `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

/** The seal, two rows and four columns to a cell, with a highlight that runs down it. */
function Logo(clock) {
  const rows = SEAL.length * 2;

  return box(
    { 'flex-direction': 'column' },
    ...Array.from({ length: rows }, (_, y) => {
      const line = text([...SEAL[y >> 1]].map((cell) => (cell === '1' ? '████' : '    ')).join(''));
      createEffect(() => {
        const at = (clock.get() * 0.22) % 34;
        const near = Math.max(0, 1 - Math.abs(at - y) / 4);
        const base = mix([255, 92, 176], [196, 18, 122], y / (rows - 1));
        line.setProps({ color: hex(mix(base, [255, 222, 240], near * 0.85)) });
      });
      return line;
    })
  );
}

/** One region's progress, its bar drawn along the logo's gradient. */
function Deploy(state) {
  const cells = ACROSS.map((color) => text('░', { color }));
  const figure = text('', { class: 'figure' });

  createEffect(() => {
    const percent = state.current.get();
    const done = Math.round((percent / 100) * cells.length);
    cells.forEach((cell, at) => cell.setText(at < done ? '█' : '░'));
    figure.setText(`${Math.floor(percent)}%`);
  });

  return box({ class: 'row' }, text(state.label.get(), { class: 'label' }), ...cells, figure);
}

/** A figure that wanders: its line, and what it says now. */
function Trend(line) {
  const figure = text('', { class: 'figure' });
  createEffect(() => {
    figure.setText(line.say(line.data.at(-1) ?? 0));
  });

  return box(
    { class: 'row' },
    text(line.name, { class: 'label' }),
    Sparkline({ data: line.data, max: line.max, min: 0, props: { flex: 1 }, role: line.role }),
    figure
  );
}

const STATES = { busy: 'warning', down: 'error', live: 'success' };

export function App() {
  const { input } = useApp();
  const roll = dice();
  const walk = (value, step, low, high) =>
    Math.min(high, Math.max(low, value + (roll() - 0.5) * step));

  const clock = new State(0);

  const trends = [
    {
      data: new Series(120),
      high: 980,
      low: 240,
      max: 1000,
      name: 'requests',
      role: 'accent',
      say: (value) => `${Math.round(value)}/s`,
      step: 190,
      value: 620,
    },
    {
      data: new Series(120),
      high: 92,
      low: 12,
      max: 100,
      name: 'cpu',
      role: 'info',
      say: (value) => `${Math.round(value)}%`,
      step: 26,
      value: 48,
    },
  ];
  const sampleTrends = () => {
    for (const trend of trends) {
      const middle = (trend.low + trend.high) / 2;
      const pulled = trend.value + (middle - trend.value) * 0.12;
      trend.value = walk(pulled, trend.step, trend.low, trend.high);
      trend.data.push(trend.value);
    }
  };

  const p95 = new Series(160);
  const p50 = new Series(160);
  let sampled = 0;
  const sampleLatency = () => {
    sampled += 1;
    p95.push(60 + 24 * Math.sin(sampled / 7) + 9 * Math.sin(sampled / 2.9) + (roll() - 0.5) * 4);
    p50.push(24 + 9 * Math.sin(sampled / 7 - 0.8) + 4 * Math.sin(sampled / 3.7));
  };

  const deploys = [
    ['us-east', 88, 1.1],
    ['eu-west', 61, 0.8],
    ['ap-south', 27, 1.4],
  ].map(([region, percent, pace]) => {
    const state = progressState(region);
    state.current.set(percent);
    return { held: 0, pace, state };
  });
  const advanceDeploys = () => {
    for (const deploy of deploys) {
      const next = deploy.state.current.get() + deploy.pace * (0.4 + roll());
      deploy.held = next >= 100 ? deploy.held + 1 : 0;
      deploy.state.current.set(deploy.held > 6 ? 0 : Math.min(next, 100));
    }
  };

  const days = new State(
    [
      ['Mon', 34],
      ['Tue', 52],
      ['Wed', 47],
      ['Thu', 71],
      ['Fri', 64],
      ['Sat', 29],
    ].map(([label, value]) => ({ label, value }))
  );
  const services = new State(
    [
      ['api', 418, 31, 'live'],
      ['auth', 233, 18, 'live'],
      ['billing', 96, 44, 'live'],
      ['search', 351, 62, 'busy'],
      ['images', 174, 87, 'busy'],
      ['webhooks', 58, 25, 'live'],
      ['mailer', 21, 12, 'live'],
      ['reports', 12, 140, 'down'],
      ['sessions', 287, 9, 'live'],
    ].map(([name, rps, ms, state]) => ({ ms, name, rps, state }))
  );
  const refresh = () => {
    services.set(
      services.get().map((row) => ({
        ...row,
        ms: Math.round(walk(row.ms, 8, 6, 160)),
        rps: Math.round(walk(row.rps, row.rps * 0.25, 5, 520)),
      }))
    );
    // today's bar is the one still growing
    days.set(
      days
        .get()
        .map((day, at, all) =>
          at === all.length - 1 ? { ...day, value: Math.min(80, day.value + 2) } : day
        )
    );
  };

  // a history, so that the charts are full on the first frame
  for (let i = 0; i < 110; i++) {
    sampleTrends();
  }
  for (let i = 0; i < 150; i++) {
    sampleLatency();
  }

  const timers = [
    setInterval(() => clock.set(clock.get() + 1), 100),
    setInterval(() => {
      sampleTrends();
      sampleLatency();
      advanceDeploys();
    }, 250),
    setInterval(refresh, 1500),
  ];
  onCleanup(() => timers.forEach((timer) => clearInterval(timer)));

  const table = DataTable({
    columns: [
      { grow: 1, header: 'SERVICE', key: 'name', minWidth: 10 },
      { align: 'right', descendingFirst: true, header: 'REQ/S', key: 'rps' },
      {
        align: 'right',
        descendingFirst: true,
        format: (ms) => `${ms} ms`,
        header: 'P95',
        key: 'ms',
      },
      {
        format: (state) => badgeView(state.toUpperCase(), { variant: STATES[state] }),
        header: 'STATE',
        key: 'state',
        width: 7,
      },
    ],
    key: (row) => row.name,
    props: { 'flex-grow': 1 },
    rows: services,
    scrollbar: false,
    sort: { column: 'rps', descending: true },
  });
  describeDataTable(input, table);
  onMount(() => input.focus.focus(dataTableControl(table).list));

  const fixed = (size) => ({ 'flex-grow': 0, 'flex-shrink': 0, ...size });

  return box(
    { class: 'app' },
    box(
      { class: 'row' },
      Panel(
        { props: fixed({ height: 18, padding: '1 2', width: 34 }), title: 'sigil' },
        Logo(clock)
      ),
      box(
        { class: 'col' },
        Panel(
          { annotation: 'live', props: fixed({ height: 4 }), title: 'traffic' },
          ...trends.map(Trend)
        ),
        Panel(
          { annotation: '3 regions', props: fixed({ height: 5 }), title: 'deploy' },
          ...deploys.map((deploy) => Deploy(deploy.state))
        ),
        Panel(
          {
            annotation: () => `p95 ${Math.round(p95.at(-1) ?? 0)} ms`,
            props: { 'flex-grow': 1 },
            title: 'latency',
          },
          LineChart({
            format: (value) => String(Math.round(value)),
            height: 6,
            max: 100,
            min: 0,
            props: { 'flex-grow': 1 },
            series: [
              { data: p95, role: 'accent' },
              { data: p50, role: 'info' },
            ],
          })
        )
      )
    ),
    box(
      { class: 'row', 'flex-grow': 1 },
      Panel(
        {
          annotation: () => `${services.get().length} tracked`,
          props: fixed({ width: 52 }),
          title: 'services',
        },
        table
      ),
      Panel(
        { props: { flex: 1, 'min-width': 0 }, title: 'deploys by day' },
        BarChart({ data: days, direction: 'vertical', max: 80, props: { 'flex-grow': 1 } })
      )
    ),
    keyHelp(input)
  );
}
