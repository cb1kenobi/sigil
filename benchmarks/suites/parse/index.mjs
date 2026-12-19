/**
 * The parsing suite: how long an argv takes to parse and match, in process,
 * with startup excluded (cold start is the `startup` suite), over scenarios each
 * framework can actually express.
 *
 * For every scenario it writes up to three results:
 *
 * - `<scenario>`: **build + parse**. Every call builds the program and parses.
 *   This is the one row sigil has, because it has no public entry that parses
 *   against a schema built once.
 * - `<scenario>-prebuilt`: **parse a prebuilt program**, for the frameworks that
 *   allow it. sigil is not in it, and the result says why.
 * - `floor-<scenario>`: the raw tokenizers (minimist, mri, yargs-parser), which
 *   do less than any framework and are never put in the table above.
 *
 * and `construction`, which is the build of the wide tree alone.
 */
import { measureInProcess } from '../../lib/bench.mjs';
import { createResult, describeMachine } from '../../lib/results.mjs';
import { contender, specFor, verify, verifyRefusals } from './compare.mjs';
import { scenarioKey } from './compare.mjs';
import { frameworks, tokenizers } from './frameworks/index.mjs';
import * as scenarioData from './scenarios.mjs';
import { scenarioNames } from './scenarios.mjs';

export const name = 'parse';

/** True of every framework result, and none of the figures says it. */
const defaultsNote =
  'Each framework is used at its defaults for an option nobody declared: Commander, cac, Clipanion and parseArgs refuse one, and sigil (allowUnknownOptions is on by default), yargs and citty accept it. No scenario passes one.';

/** The scenarios the raw tokenizers can be given, which take no commands. */
const floorScenarios = ['flags', 'typed', 'variadic'];

/**
 * What a reader needs about one competitor: the call that was timed, and what
 * it does beyond parsing.
 *
 * @param {any} framework
 * @returns {string}
 */
function noteFor(framework) {
  const parts = [`timed: ${framework.entry}`];
  if (framework.name.startsWith('sigil')) {
    parts.push(
      "main() initializes the schema, parses, calls the matched command's run() and resolves with a RunResult; it has no entry that parses against a schema built once, so its build is part of every call."
    );
  }
  if (framework.name === 'yargs') {
    parts.push(
      "a command's builder runs when the command is reached, so its options are declared during the parse even when the program is prebuilt."
    );
  }
  if (framework.name === 'commander' || framework.name === 'citty') {
    parts.push("the matched command's handler is called and only records what it was given.");
  }
  if (framework.name === 'cac') {
    parts.push("parse() validates and calls the matched command's action, which does nothing.");
  }
  if (framework.name === 'clipanion') {
    parts.push(
      'process() returns the command and runs no handler, and it compiles the registered commands into a state machine on every call, so a prebuilt program is recompiled by each parse.'
    );
  }
  return parts.join(' ');
}

/**
 * @param {any[]} list
 * @param {string} scenario
 * @returns {string[]} One line per framework that is n/a, with its reason.
 */
function notAvailable(list, scenario) {
  return list
    .filter((framework) => !framework.scenarios[scenario])
    .map(
      (framework) =>
        `n/a, ${framework.name}: ${framework.na?.[scenario] ?? 'it cannot express this scenario.'}`
    );
}

/**
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @param {string[]} [options.only] - Run these scenarios and not the rest, and
 *   `construction` only if it is named. A test uses it; `scripts/run.mjs` does not
 *   pass it.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function run({ quick = false, only } = {}) {
  const settings = quick
    ? { rounds: 2, timeMs: 100, warmupMs: 50 }
    : { rounds: 5, timeMs: 300, warmupMs: 200 };
  const results = [];

  /**
   * @param {object} plan
   * @param {string} plan.scenario
   * @param {string} plan.resultScenario - The name the result is filed under.
   * @param {any[]} plan.list - The competitors in the order they are listed.
   * @param {'build' | 'prebuilt'} plan.mode
   * @param {string} plan.description
   * @param {string[]} plan.notes
   * @param {() => Promise<void>} [plan.check] - Instead of the scenario's own check.
   * @param {(framework: any) => () => unknown} [plan.contenderFor]
   * @param {string} [plan.modeLabel] - The settings' `mode`, instead of the one `mode` implies.
   * @param {(framework: any) => string} [plan.noteFor] - Each competitor's note, instead of
   *   the parse call and what it does beyond parsing.
   */
  async function measure(plan) {
    const { scenario, resultScenario, list, mode, description, notes, check, contenderFor } = plan;
    const label = plan.modeLabel ?? (mode === 'build' ? 'build + parse' : 'prebuilt parse');
    const note = plan.noteFor ?? noteFor;
    const machine = describeMachine();
    const startedAt = new Date().toISOString();
    const taking = list.filter((framework) => specFor(framework, scenario, mode));
    const measured = await measureInProcess({
      contenders: taking.map((framework) =>
        contenderFor
          ? { name: framework.name, run: contenderFor(framework) }
          : contender(framework, scenario, mode)
      ),
      verify: check ?? (() => verify(list, scenario, mode)),
      ...settings,
    });
    results.push(
      createResult({
        suite: name,
        scenario: resultScenario,
        description,
        kind: 'in-process',
        settings: { ...settings, mode: label },
        startedAt,
        machine,
        competitors: taking.map((framework, index) => ({
          package: framework.packageName,
          notes: note(framework),
          ...measured[index],
        })),
        notes,
      })
    );
  }

  for (const scenario of only?.filter((entry) => entry !== 'construction') ?? scenarioNames) {
    const data = scenarioData[scenarioKey(scenario)];
    const checks = scenario === 'typed' ? await verifyRefusals(frameworks) : [];
    const rejected =
      checks.length > 0 ? [`choices refused a bad value in: ${checks.join(', ')}.`] : [];

    await measure({
      scenario,
      resultScenario: scenario,
      list: frameworks,
      mode: 'build',
      description: `${data.description} Build the program and parse, every call.`,
      notes: [...notAvailable(frameworks, scenario), ...rejected, defaultsNote],
    });

    const prebuilt = frameworks.filter((framework) => specFor(framework, scenario, 'prebuilt'));
    if (prebuilt.length >= 2) {
      await measure({
        scenario,
        resultScenario: `${scenario}-prebuilt`,
        list: frameworks,
        mode: 'prebuilt',
        description: `${data.description} Parse against a program built once.`,
        notes: [
          ...notAvailable(frameworks, scenario),
          'n/a, sigil main(): no public entry parses against a schema built once; see the build + parse result.',
          defaultsNote,
        ],
      });
    }

    if (floorScenarios.includes(scenario)) {
      await measure({
        scenario,
        resultScenario: `floor-${scenario}`,
        list: tokenizers,
        mode: 'build',
        description: `${data.description} Raw tokenizers: no commands and no validation. A floor, not a competitor.`,
        notes: [
          'minimist, mri and yargs-parser tokenize an argv with a few hints and validate nothing, so they do less work than any framework in the other results; read them as a floor.',
        ],
      });
    }
  }

  if (only === undefined || only.includes('construction')) {
    await measure({
      scenario: 'wide-tree',
      resultScenario: 'construction',
      list: frameworks.filter((framework) => framework.prebuilt !== false),
      mode: 'build',
      description:
        'Build the fifty-command, ten-option tree and nothing else: the schema construction that "build + parse" includes.',
      notes: [
        ...notAvailable(
          frameworks.filter((framework) => framework.prebuilt !== false),
          'wide-tree'
        ),
        'n/a, sigil main(): its schema is a plain object and the work of initializing it happens inside main(), so it cannot be timed apart from the parse.',
        'Clipanion compiles its commands into a state machine inside process(), so that cost is in the parse and not in this build.',
        "yargs declares a command's options in a builder that runs when the command is reached, so its construction here is the instance and fifty command registrations and not the options.",
      ],
      contenderFor: (framework) => () => framework.scenarios['wide-tree'].build(),
      // what was timed is the build alone, so neither the label nor a note may
      // say a parse or a handler call was
      modeLabel: 'construction',
      noteFor: () => "timed: the wide tree's build() alone; nothing is parsed and no handler runs.",
    });
  }

  return results;
}
