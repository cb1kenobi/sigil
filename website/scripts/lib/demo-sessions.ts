import type { Session } from './demo-session.ts';
import { ctrl, KEYS } from '@ttylabs/sigil/testing';

/**
 * SGR mouse reports, which are what a terminal with `?1006` on writes. Positions are screen cells
 * from 1, and `held` adds a modifier's bit to the button: `ALT` makes a drag a block.
 */
const ESC = '\u001b';
const ALT = 8;
const mouse = {
  down: (x: number, y: number, held = 0) => `${ESC}[<${held};${x};${y}M`,
  drag: (x: number, y: number, held = 0) => `${ESC}[<${32 + held};${x};${y}M`,
  move: (x: number, y: number) => `${ESC}[<35;${x};${y}M`,
  up: (x: number, y: number, held = 0) => `${ESC}[<${held};${x};${y}m`,
  wheel: (way: 'down' | 'up', x: number, y: number) =>
    `${ESC}[<${way === 'up' ? 64 : 65};${x};${y}M`,
};

/** What `08-scroll.js` and `09-virtual.js` say once their focus ring is filled in, a frame after the list is up. */
const FOCUSED = 'focus: the scroll box itself';

/**
 * The demos that need a terminal, and what is done to each in its recording (SIG-272).
 *
 * Which demos belong here is not decided here: a demo that prints `needs a terminal`
 * piped is one (`needsTerminal()`), and `test/demo-sessions.test.ts` holds this list to
 * exactly those, so a demo that starts needing one fails the test until somebody
 * writes its script.
 */
export const SESSIONS: readonly Session[] = [
  {
    demo: 'demos/guides/01-list-detail.js',
    rows: 8,
    starts: 'parser',
    steps: [{ keys: [KEYS.down] }, { keys: [KEYS.down], poster: true }],
  },
  {
    demo: 'demos/guides/02-form-saves.js',
    rows: 16,
    starts: 'Profile',
    steps: [
      // leaving the empty name field says what is wrong with it
      { keys: [KEYS.tab], shows: 'Enter a name' },
      { keys: [KEYS.shiftTab, 'A', 'l', KEYS.tab, 'a', 'l', '@', 'x'] },
      { keys: [KEYS.enter], shows: 'Use name@example.com' },
      { keys: ['.', 'c', 'o', KEYS.enter], shows: 'Saved', poster: true },
    ],
  },
  {
    demo: 'demos/guides/03-load-data.js',
    rows: 10,
    starts: 'Loading packages',
    steps: [
      { shows: 'r refreshes' },
      { keys: ['r'], shows: 'Loading...' },
      { shows: 'r refreshes', poster: true },
    ],
  },
  {
    demo: 'demos/element/03-focus.js',
    rows: 14,
    starts: 'name:',
    steps: [
      { keys: ['A', 'd', 'a'] },
      { keys: [KEYS.tab, 'a', 'd', 'a', '@', 'x'] },
      { keys: [KEYS.tab, 'a', 'd', 'm', 'i', 'n'], poster: true },
    ],
  },
  {
    demo: 'demos/element/04-mouse.js',
    rows: 14,
    starts: 'alpha',
    steps: [
      { raw: [mouse.move(10, 4)] },
      { raw: [mouse.move(10, 7)] },
      { raw: [mouse.down(10, 7), mouse.up(10, 7), mouse.down(10, 7), mouse.up(10, 7)] },
      { raw: [mouse.wheel('up', 10, 10), mouse.wheel('up', 10, 10), mouse.wheel('down', 10, 10)] },
      { poster: true },
    ],
  },
  {
    demo: 'demos/element/05-drag.js',
    rows: 14,
    starts: 'volume',
    steps: [
      { raw: [mouse.down(20, 3), mouse.drag(24, 3), mouse.drag(30, 3), mouse.drag(33, 3)] },
      { raw: [mouse.drag(40, 3), mouse.drag(45, 6)] },
      { raw: [mouse.up(45, 6)] },
      { raw: [mouse.down(14, 3), mouse.up(14, 3)], poster: true },
    ],
  },
  {
    demo: 'demos/element/07-selection.js',
    rows: 20,
    starts: 'selection over the painted grid',
    steps: [
      { raw: [mouse.down(3, 4), mouse.drag(20, 4), mouse.drag(30, 5), mouse.up(30, 5)] },
      { keys: [ctrl('y')] },
      { keys: ['c'] },
      // the copy's two-line status and the clear's one-line status each changed the canvas's height,
      // so it has asked the terminal where it is again, and the report that finds out is spent on the
      // asking: a press there would be lost and the drag after it select nothing. A move is the report
      // given up, and selects nothing however it lands
      { raw: [mouse.move(3, 9)] },
      {
        // an alt-drag down the left pane: a block, which leaves the right pane's columns out
        raw: [
          mouse.down(3, 9, ALT),
          mouse.drag(8, 10, ALT),
          mouse.drag(10, 11, ALT),
          mouse.up(10, 11, ALT),
        ],
        poster: true,
      },
    ],
  },
  {
    demo: 'demos/element/08-scroll.js',
    rows: 24,
    // not `event 0 arrived`, which is on the first frame: the demo draws the focus readout a moment later,
    // and under load that moment is longer than a recording waits for quiet (SIG-1373)
    starts: FOCUSED,
    steps: [
      { keys: [KEYS.down, KEYS.down, KEYS.down] },
      { keys: [KEYS.pageDown, KEYS.pageDown] },
      { raw: [mouse.wheel('down', 10, 8), mouse.wheel('down', 10, 8), mouse.wheel('down', 10, 8)] },
      { keys: [KEYS.end] },
      { keys: [KEYS.home], poster: true },
    ],
  },
  {
    demo: 'demos/element/09-virtual.js',
    rows: 24,
    // the readout, as `08-scroll.js`'s is
    starts: FOCUSED,
    steps: [
      { keys: [KEYS.down, KEYS.down, KEYS.pageDown, KEYS.pageDown] },
      { raw: [mouse.wheel('down', 10, 8), mouse.wheel('down', 10, 8)] },
      { keys: [KEYS.end] },
      { keys: ['+'] },
      { keys: [KEYS.home], poster: true },
    ],
  },
  {
    demo: 'demos/element/10-sequences.js',
    rows: 14,
    starts: 'Key sequences',
    steps: [
      { keys: ['g', 'g'] },
      { keys: [KEYS.space, 'f'] },
      { keys: [ctrl('x'), ctrl('s')] },
      { keys: [KEYS.space], poster: true },
    ],
  },
  {
    demo: 'demos/element/06-panes.js',
    rows: 24,
    starts: 'two panes',
    steps: [
      { raw: [mouse.move(8, 6), mouse.move(8, 8)] },
      { raw: [mouse.move(30, 8)] },
      { raw: [mouse.wheel('down', 8, 8), mouse.wheel('down', 8, 8), mouse.wheel('down', 8, 8)] },
      // on a row's text, below the overlay: past the end of it is the pane, which picks nothing
      { raw: [mouse.move(45, 12), mouse.down(45, 12), mouse.up(45, 12)], poster: true },
    ],
  },
  {
    demo: 'demos/renderer/01-app.js',
    rows: 14,
    starts: 'parser',
    steps: [
      { keys: [KEYS.tab, KEYS.tab] },
      { keys: ['a', 'a'] },
      { keys: ['d'] },
      { keys: [KEYS.space] },
      { keys: [KEYS.space], poster: true },
    ],
  },
  {
    demo: 'demos/renderer/02-tasks.js',
    rows: 16,
    starts: 'write the parser',
    steps: [{ keys: ['j', 'x'] }, { keys: ['J'] }, { keys: ['f'] }, { keys: ['f'], poster: true }],
  },
  {
    demo: 'demos/renderer/03-debug.js',
    rows: 24,
    starts: 'ticks: 0',
    // the debug pane's stats line says how long the last frame took, which is the machine's figure
    volatile: /(?<=\bf\d+ +)\d+ms\b/u,
    steps: [
      { keys: [KEYS.space, KEYS.space, KEYS.space] },
      { keys: ['l', 'l'] },
      { keys: [ctrl('g')], poster: true },
    ],
  },
  {
    demo: 'demos/style/03-animation.js',
    rows: 16,
    starts: 'transitions and keyframes',
    volatile: /\d+ frames painted, against \d+ at thirty a second(?: \(animating\))?/u,
    steps: [{ keys: [KEYS.space] }, { keys: ['c'] }, { keys: [KEYS.tab], poster: true }],
  },
  {
    demo: 'demos/components/04-prompts.js',
    rows: 30,
    starts: 'Project name',
    steps: [
      {
        // `my-app` is a placeholder rather than a value, so there is nothing to erase first
        keys: ['d', 'e', 'm', 'o'],
      },
      { keys: [KEYS.enter], shows: 'Access token' },
      { keys: ['s', 'e', 'c', 'r', 'e', 't'] },
      { keys: [KEYS.enter], shows: 'Build target' },
      { keys: [KEYS.down] },
      { keys: [KEYS.enter], shows: 'Features' },
      { keys: [KEYS.down, KEYS.down, KEYS.space], poster: true },
      { keys: [KEYS.enter], shows: 'Release notes' },
      { keys: ['f', 'a', 's', 't', 'e', 'r'] },
      { keys: [ctrl('d')], shows: 'Create demo?' },
      { keys: ['y'], shows: 'ok: true' },
    ],
  },
];
