/**
 * The TUI suite: sigil's renderer against Ink, on what a full-screen app goes
 * through. Five scenarios, and the first thing each does is prove that the two sides
 * draw the same screen (`verify.mjs`), as SIG-933 did by hand.
 *
 * - `static-render`: a 40-element tree rendered once to a string.
 * - `stress-frame`: SIG-933's like-for-like frame, a thousand rows sorted in the frame.
 * - `incremental-update`: one counter in a 500-row list changes, 300 times.
 * - `list-scroll`: a 10,000-item list scrolled one row a frame.
 * - `first-frame`: from process start to the first frame on a pty, and peak memory.
 *
 * Ink is measured in React's production and development builds, and with its
 * `incrementalRendering` on and off, each in a process of its own.
 */
import { describeMachine, createResult } from '../../lib/results.mjs';
import { measureFirstFrame } from './first-frame.mjs';
import { measureRounds } from './rounds.mjs';
import { FIRST_FRAME, SCROLL, STATIC, STATIC_ELEMENTS, UPDATE } from './scenario.mjs';
import { INK, verify } from './verify.mjs';
import { fileURLToPath } from 'node:url';

export const name = 'tui';

/** @param {string} path */
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const SIGIL = { name: 'sigil', framework: /** @type {const} */ ('sigil') };

/** What a competitor in a result says about itself. */
const SIGIL_PACKAGE = '@ttylabs/sigil';

const NOTES = {
  static: {
    sigil: `renderToString() from @ttylabs/sigil/element, over a tree built with the ui tag in the timed call, at ${STATIC.columns} columns and truecolor. It resolves styles, lays out, paints a cell grid and reads it back as styled text.`,
    ink: `renderToString() from ink, over React elements made in the timed call, at ${STATIC.columns} columns. React's synchronous renderer, Yoga's layout and Ink's output.`,
  },
  stress:
    "Ink is handed chart strings that carry their own colour and sigil the uncoloured set (a text paints no escape sequence). That colour is about 2% of Ink's bytes and 3% of its time (measured with it made a parameter), so the two compare. The table is a DataTable in sigil, with a sort indicator, a pointer and a scrollbar, and hand-written rows in Ink. Both timers start at the write of the reading, which is taken outside them: sigil's is the signal writes, the effects they run and `view.frame()`, and Ink's is the state update to `onRender`, which includes React's scheduler hop.",
  update:
    'sigil holds a State per row and writes one; Ink holds the counters in one state and memoizes the rows, so one row is rendered again. Both draw the same screen. Both time the change and the frame it caused.',
  scroll:
    "sigil's ListView is a virtual list (only the rows in view are built) and is scrolled with its scroll box; Ink has no list component, and its windowing pattern is the one used here: an offset in state and the slice in view. The ListView's two-cell pointer column is a gutter on every Ink row. Neither side is handicapped: both build only the rows in view.",
};

/**
 * Round-by-round contenders, as the result and the process see them.
 *
 * @param {{ name: string, framework: 'sigil' | 'ink', build?: 'production' | 'development', incremental?: boolean }[]} inks
 */
function contenders(inks) {
  return [SIGIL, ...inks];
}

/**
 * Packages for each contender's name, and the note it carries.
 *
 * @param {string} contenderName
 * @param {string | undefined} sigilNote
 * @param {string | undefined} inkNote
 */
function describe(contenderName, sigilNote, inkNote) {
  if (contenderName === 'sigil') {
    return { package: SIGIL_PACKAGE, ...(sigilNote ? { notes: sigilNote } : {}) };
  }
  const build = contenderName.includes('development')
    ? 'React development build (NODE_ENV=development).'
    : 'React production build (NODE_ENV=production).';
  const incremental = contenderName.includes('incremental')
    ? ' incrementalRendering on.'
    : contenderName === 'ink' || contenderName === 'ink (development)'
      ? ' incrementalRendering off, its default.'
      : '';
  return { package: 'ink', notes: `${[inkNote, build].filter(Boolean).join(' ')}${incremental}` };
}

/**
 * @param {object} opts
 * @param {boolean} [opts.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function run({ quick = false } = {}) {
  await verify();

  const rounds = quick ? 2 : 5;
  const frames = quick ? 40 : undefined;
  const warmup = quick ? 10 : undefined;
  const frameArgs = quick ? ['--frames', String(frames), '--warmup', String(warmup)] : [];
  const common = {
    rounds,
    // the same colour for every contender, so what a frame writes is comparable
    color: 'truecolor, FORCE_COLOR=3',
    isolation: 'one process per contender per round',
  };
  const results = [];

  // static render
  {
    const staticMs = quick ? 150 : 1000;
    const machine = describeMachine();
    const startedAt = new Date().toISOString();
    const measured = await measureRounds({
      scenario: 'static',
      contenders: contenders(INK.static),
      rounds,
      extra: ['--static-ms', String(staticMs)],
    });
    results.push(
      createResult({
        suite: name,
        scenario: 'static-render',
        description: `Render a ${STATIC_ELEMENTS}-element tree (boxes, borders, flex rows, text) at ${STATIC.columns} columns to a string.`,
        kind: 'in-process',
        settings: { ...common, sampleMs: staticMs },
        startedAt,
        machine,
        competitors: measured.map((m) => ({
          ...m,
          ...describe(m.name, NOTES.static.sigil, NOTES.static.ink),
        })),
        notes: [
          'bytes is the length of the string each side returned; allocated is V8 heap bytes per call over a batch of 50.',
        ],
      })
    );
  }

  // the frame scenarios
  for (const [scenario, label, description, note] of /** @type {const} */ ([
    [
      'stress',
      'stress-frame',
      "SIG-933's frame: a 200 by 60 screen, a thousand rows sorted in the frame and four chart panels as strings, a new reading each frame.",
      NOTES.stress,
    ],
    [
      'update',
      'incremental-update',
      `One counter in a ${UPDATE.items}-row list changes, ${UPDATE.updates} times, on a ${UPDATE.columns} by ${UPDATE.rows} screen.`,
      NOTES.update,
    ],
    [
      'scroll',
      'list-scroll',
      `A ${SCROLL.items.toLocaleString('en-US')}-item list scrolled one row a frame, in a ${SCROLL.columns} by ${SCROLL.rows} window.`,
      NOTES.scroll,
    ],
  ])) {
    const machine = describeMachine();
    const startedAt = new Date().toISOString();
    const measured = await measureRounds({
      scenario,
      contenders: contenders(INK.frames),
      rounds,
      extra: frameArgs,
    });
    results.push(
      createResult({
        suite: name,
        scenario: label,
        description,
        kind: 'in-process',
        settings: { ...common, ...(frames === undefined ? {} : { frames, warmup }) },
        startedAt,
        machine,
        competitors: measured.map((m) => ({ ...m, ...describe(m.name, undefined, undefined) })),
        notes: [
          note,
          'timing is milliseconds a frame, bytes is bytes written to the terminal a frame, and allocated is V8 heap bytes a frame; every sample is one frame. Reading the allocation counter costs about 0.2 to 0.35 MiB a frame, so allocated compares rows and is not an absolute.',
        ],
      })
    );
  }

  // time to first frame
  {
    const machine = describeMachine();
    const startedAt = new Date().toISOString();
    const firstFrameContenders = [
      { name: 'sigil', script: here('first-frame/sigil.mjs'), env: { NODE_ENV: 'production' } },
      ...INK.static.map(({ name: inkName, build }) => ({
        name: inkName,
        script: here('first-frame/ink.mjs'),
        env: { NODE_ENV: build ?? 'production' },
      })),
    ];
    const measured = await measureFirstFrame({
      contenders: firstFrameContenders,
      rounds: quick ? 2 : 10,
      runs: quick ? 1 : 3,
      rssRuns: quick ? 1 : 3,
    });
    results.push(
      createResult({
        suite: name,
        scenario: 'first-frame',
        description: `From just before the process is started on a pty until the first frame of the static tree is on the terminal, at ${FIRST_FRAME.columns} by ${FIRST_FRAME.rows}.`,
        kind: 'spawn',
        settings: {
          rounds: quick ? 2 : 10,
          runs: quick ? 1 : 3,
          warmup: 1,
          rssRuns: quick ? 1 : 3,
          color: 'truecolor',
          pty: '@ttylabs/pty',
        },
        startedAt,
        machine,
        competitors: measured.map((m) => ({
          ...m,
          ...describe(
            m.name,
            'runApp() with its defaults, which also asks the terminal what it is.',
            undefined
          ),
        })),
        notes: [
          'bytes is everything the process wrote to the terminal, the frame and what puts the terminal into the alternate screen and takes it out again.',
          'rss is the peak of the node process itself, from separate runs that were not timed.',
        ],
      })
    );
  }
  return results;
}
