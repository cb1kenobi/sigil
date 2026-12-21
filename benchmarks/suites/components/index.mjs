/**
 * The components suite: sigil's spinner, progress bar, table and prompts against
 * ora, cli-progress, cli-table3, `console.table`, Inquirer, Clack, Enquirer and
 * prompts -- the non-full-screen path an ordinary command-line program uses.
 *
 * Eighteen scenarios, one result each:
 *
 * - `import-spinner`, `import-progress`, `import-table`, `import-prompts`:
 *   spawned, what it costs to start node and import the component's entry.
 * - `table-ascii`, `table-cjk`: a thousand rows by six columns rendered to a string.
 * - `spinner-tty`, `spinner-pipe`, `progress-tty`, `progress-pipe`: a thousand
 *   updates, on a stream that claims to be a terminal and on one that does not.
 * - `prompt-<kind>-first-frame` and `prompt-<kind>-answer`, for text, confirm,
 *   select over 200 choices and multiselect over 200 choices.
 *
 * What each scenario does and what differs between the sides is in the scenario's
 * module and in each result's `notes`; the decisions are in `../../AGENTS.md`.
 */
import { measureInProcess } from '../../lib/bench.mjs';
import { createResult, describeMachine } from '../../lib/results.mjs';
import { withTruecolor } from './competitors.mjs';
import { createRig } from './fake-tty.mjs';
import { GROUPS, measureGroup } from './import-cost.mjs';
import * as progress from './progress.mjs';
import * as prompts from './prompts.mjs';
import * as spinner from './spinner.mjs';
import * as table from './table.mjs';

export const name = 'components';

const QUICK = { rounds: 2, timeMs: 100, warmupMs: 50 };
const FULL = { rounds: 5, timeMs: 300, warmupMs: 200 };

/** `12345` as `12,345`, for a note a person reads. */
const grouped = (/** @type {number} */ n) => n.toLocaleString('en-US');

/**
 * @typedef {object} Entry
 * @property {string} name
 * @property {string} package
 * @property {() => unknown} run
 * @property {string} [notes]
 */

/**
 * Measures contenders in this process and wraps them in a result.
 *
 * @param {object} scenario
 * @param {string} scenario.id
 * @param {string} scenario.description
 * @param {Entry[]} scenario.entries
 * @param {() => unknown} scenario.verify
 * @param {{ rounds: number, timeMs: number, warmupMs: number }} scenario.timing
 * @param {Record<string, string | number | boolean>} [scenario.settings]
 * @param {string[]} [scenario.notes]
 */
async function inProcess({ id, description, entries, verify, timing, settings = {}, notes }) {
  const machine = describeMachine();
  const startedAt = new Date().toISOString();
  const measured = await measureInProcess({
    contenders: entries.map(({ name, run }) => ({ name, run })),
    verify,
    ...timing,
  });
  return createResult({
    suite: name,
    scenario: id,
    description,
    kind: 'in-process',
    settings: { ...timing, colour: 'truecolor', ...settings },
    startedAt,
    machine,
    competitors: entries.map(({ package: pkg, notes: entryNotes }, i) => ({
      package: pkg,
      ...(entryNotes === undefined ? {} : { notes: entryNotes }),
      ...measured[i],
    })),
    ...(notes === undefined ? {} : { notes }),
  });
}

/** @param {{ rounds: number, timeMs: number, warmupMs: number }} timing */
function tableResults(timing) {
  const notes = [
    "sigil's table() has no borders and no option for them, so a bordered table is not applicable to it and is not emulated: the like-for-like row is cli-table3 with its borders taken off, as its README shows. cli-table3 with its default borders is in the result for what the borders cost it, and console.table() is the floor.",
    'Every side gets the same rows in the shape it takes: arrays of cells for sigil and cli-table3, objects for console.table() (it needs keys to print headings), built before the timed call. The output is checked for the same cells in the same order, not for the same bytes.',
    'Only sigil draws a header in bold by default; cli-table3 draws its heading red and its borders grey.',
  ];
  return ['ascii', 'cjk'].map((script) => () => {
    const input = table.inputFor(/** @type {'ascii' | 'cjk'} */ (script));
    return inProcess({
      id: `table-${script}`,
      description: `Render ${table.ROWS} rows by 6 columns of ${script === 'cjk' ? 'CJK' : 'ASCII'} cells to a string.`,
      entries: table.contenders.map((contender) => ({
        name: contender.name,
        package: contender.package,
        run: () => contender.run(input),
      })),
      verify: () => table.verify(/** @type {'ascii' | 'cjk'} */ (script)),
      timing: { ...timing, timeMs: timing.timeMs * 3 },
      settings: { rows: table.ROWS, columns: 6, script },
      notes,
    });
  });
}

/**
 * Bytes a contender writes in one run, said the way a reader wants them.
 *
 * @param {{ runOnce: (c: any, isTTY: boolean) => import('./fake-tty.mjs').Rig }} scenarioModule
 * @param {any} contender
 * @param {boolean} isTTY
 */
function written(scenarioModule, contender, isTTY) {
  const { output } = scenarioModule.runOnce(contender, isTTY);
  return `Wrote ${grouped(output.bytes)} bytes in ${grouped(output.writes)} writes${isTTY ? ' to a terminal' : ' to a pipe'}.`;
}

/**
 * A spinner's or a progress bar's two scenarios, each as a function that runs it.
 *
 * @param {typeof spinner | typeof progress} scenarioModule
 * @param {{ rounds: number, timeMs: number, warmupMs: number }} timing
 * @param {Record<string, string>} labels
 * @param {Record<string, Record<'tty' | 'pipe', string>>} differences - What differs, per contender.
 */
function streamResults(scenarioModule, timing, labels, differences) {
  return ['tty', 'pipe'].map((kind) => () => {
    const isTTY = kind === 'tty';
    return inProcess({
      id: `${labels.id}-${kind}`,
      description: `${labels.description} on a stream that ${isTTY ? 'claims to be a terminal' : 'is a pipe'}.`,
      entries: scenarioModule.contenders.map((contender) => {
        // the terminal is built once: it is the app's, and not a cost of one update
        const rig = createRig({ isTTY });
        return {
          name: contender.name,
          package: contender.package,
          run: () => contender.run(rig),
          notes: `${written(scenarioModule, contender, isTTY)} ${differences[contender.name][/** @type {'tty' | 'pipe'} */ (kind)]}`,
        };
      }),
      verify: () => scenarioModule.verify(undefined, { isTTY }),
      timing,
      settings: { updates: scenarioModule.UPDATES },
    });
  });
}

/** @param {{ rounds: number, timeMs: number, warmupMs: number }} timing */
function promptResults(timing) {
  /** @type {(() => Promise<import('../../lib/results.mjs').Result>)[]} */
  const results = [];
  for (const kind of /** @type {prompts.Kind[]} */ (Object.keys(prompts.KINDS))) {
    const missing = prompts.contenders.filter((contender) => !contender.ask[kind]);
    for (const [id, measure, what] of /** @type {const} */ ([
      [
        'first-frame',
        prompts.firstFrame,
        'from the call to the first frame that holds the question',
      ],
      ['answer', prompts.answered, 'from the first key to the resolved value'],
    ])) {
      results.push(() =>
        inProcess({
          id: `prompt-${kind}-${id}`,
          description: `A ${kind} prompt on a terminal that claims to be one, ${what}.`,
          entries: prompts.contendersFor(kind).map((contender) => ({
            name: contender.name,
            package: contender.package,
            run: () => measure(contender, kind),
          })),
          verify: () => prompts.verify(kind),
          timing: { ...timing, timeMs: timing.timeMs * 2 },
          settings: { kind, choices: 200, turnsPerKey: 2 },
          notes: [
            `Each sample is the figure the contender reports, not the call: ${what}, with the setup and the teardown outside it.`,
            ...(id === 'answer'
              ? [
                  `Keys: ${prompts.KINDS[kind].script}, one read each with two turns of the event loop after each.`,
                ]
              : []),
            ...(missing.length > 0
              ? [`Not applicable: ${missing.map((m) => m.name).join(', ')}.`]
              : []),
          ],
        })
      );
    }
  }
  return results;
}

/** @param {{ rounds: number, runs: number, warmup: number, rssRuns: number }} settings */
async function importResults(settings) {
  const results = [];
  for (const group of GROUPS) {
    const machine = describeMachine();
    const startedAt = new Date().toISOString();
    const measured = await measureGroup(group, settings);
    results.push(
      createResult({
        suite: name,
        scenario: group.scenario,
        description: group.description,
        kind: 'spawn',
        settings,
        startedAt,
        machine,
        competitors: group.entries.map(({ package: pkg, notes }, i) => ({
          package: pkg,
          ...(notes === undefined ? {} : { notes }),
          ...measured[i],
        })),
        notes: [
          'Each is an ES module that imports the package the way its README shows, checks that what it needs is there, and exits; the floor is an empty file.',
          'cli-progress, enquirer and prompts are CommonJS, which node loads through its interop.',
        ],
      })
    );
  }
  return results;
}

const STREAM_DIFFERENCES = {
  spinner: {
    ora: {
      tty: 'render() is called after each text change so that a frame is painted per update, as sigil does from its setter; ora redraws the whole line each time and sigil writes what changed.',
      pipe: 'ora writes the line when it starts and the one it ends with, and nothing for a text change: there is no terminal to update.',
    },
    'sigil createSpinner()': {
      tty: 'sigil paints from the text setter and writes only what changed.',
      pipe: 'sigil writes one line per change, which is its documented rule for a log, so a thousand updates are a thousand lines.',
    },
  },
  progress: {
    'cli-progress': {
      tty: 'cli-progress records a value and paints from a timer at ten frames a second at most, which in a loop that never yields is the first frame and the last: nothing in its options paints on every update.',
      pipe: 'cli-progress writes nothing where there is no terminal unless noTTYOutput is on, and it is off by default.',
    },
    'sigil createProgress()': {
      tty: 'sigil asks for a frame only when what the bar would draw differs from the last frame it asked for, so an update that moves nothing a reader could see is not one, and it draws its bar in colour. The bytes and the writes are the same as when every update was a frame.',
      pipe: 'sigil writes one line every ten percent, which is its documented rule for a log.',
    },
  },
};

/**
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function run({ quick = false } = {}) {
  const timing = quick ? QUICK : FULL;
  const results = [];
  // colour is forced on while anything draws, and put back before anything is spawned
  await withTruecolor(async () => {
    for (const pending of [
      ...tableResults(timing),
      ...streamResults(
        spinner,
        timing,
        {
          id: 'spinner',
          description: `One spinner, ${spinner.UPDATES} text updates and a success line`,
        },
        STREAM_DIFFERENCES.spinner
      ),
      ...streamResults(
        progress,
        timing,
        { id: 'progress', description: `One bar, ${progress.UPDATES} updates and a finish` },
        STREAM_DIFFERENCES.progress
      ),
      ...promptResults(timing),
    ]) {
      // one at a time: two scenarios running together would be timing each other, which is
      // why each is a function and not a promise already started
      results.push(await pending());
    }
  });
  results.push(
    ...(await importResults(
      quick
        ? { rounds: 3, runs: 1, warmup: 1, rssRuns: 1 }
        : { rounds: 10, runs: 3, warmup: 2, rssRuns: 3 }
    ))
  );
  return results;
}
