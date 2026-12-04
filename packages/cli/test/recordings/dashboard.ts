import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { KEYS } from '@ttylabs/sigil/testing';

export const dashboard: Script = {
  name: 'dashboard',
  title: 'dashboard: cards, a chart over a range, and a table',
  columns: 120,
  rows: 34,
  async run(rec) {
    const { App, stylesheet } = await load('dashboard', 'root.tsx');
    await rec.start(App, { mouse: { motion: true }, sheets: [stylesheet] });
    await rec.hold(1500);
    // the range, which the cards and the chart follow
    await rec.press('r');
    rec.expect('last 90 days');
    await rec.hold(1400);
    // light, then dark: the app's own, whatever the terminal is
    await rec.press('t');
    await rec.hold(1400);
    await rec.press('t');
    await rec.hold(1400);
    rec.poster();
    // the search narrows the table
    await rec.press('/');
    await rec.type('docs');
    rec.expect('pylon-docs');
    await rec.hold(1200);
    await rec.press(KEYS.enter);
    await rec.press(KEYS.space, KEYS.down, KEYS.space);
    rec.expect('2 of');
    await rec.hold(1200);
    await rec.press(KEYS.enter);
    await rec.hold(1200);
    // Pause, from the row's menu
    await rec.press(KEYS.enter);
    await rec.hold(1800);
  },
};
