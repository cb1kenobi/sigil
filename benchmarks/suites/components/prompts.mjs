/**
 * The prompt scenarios: four kinds of question, asked of five libraries, on a
 * terminal that claims to be one, answered by typed keys.
 *
 * Two things are measured and each is its own scenario:
 *
 * - **first frame**: from the call to the first write that holds the question.
 *   The prompt is then answered with its defaults, which is not in the time.
 *   Cancelling would be a different thing to measure in each library, and
 *   enquirer's Ctrl-C throws on node 26 (see `AGENTS.md`).
 * - **answer**: from the first key to the resolved value, after the question is
 *   on screen. The keys are one read each with two turns of the event loop
 *   after, for every library, so what differs is how long each takes to act.
 *
 * Both are reported with `overriddenDuration`, which tinybench takes in place of
 * its own timer, so the setup and the teardown that bracket each call cost
 * the benchmark's time budget and not the figure.
 *
 * Each library is called the way its README shows and handed the fake terminal
 * through the option it documents for that (`input` and `output`, or `stdin` and
 * `stdout`). The libraries differ in what they draw and in what they hold out
 * for the user to type; the differences that matter are in `AGENTS.md`.
 */
import { assertColoured, clack, Enquirer, inquirer, prompts } from './competitors.mjs';
import { createRig, type } from './fake-tty.mjs';
import { replay } from './replay.mjs';
import { strip } from '@ttylabs/sigil/ansi';
import { confirm, multiselect, select, textPrompt } from '@ttylabs/sigil/components/prompt';
import { KEYS } from '@ttylabs/sigil/testing';
import { performance } from 'node:perf_hooks';

/** 200 labelled choices whose value is their zero-based index. */
export const CHOICES = Array.from({ length: 200 }, (_, i) => ({
  label: `Option ${i + 1}`,
  value: i,
}));

const downs = (/** @type {number} */ n) => Array.from({ length: n }, () => KEYS.down);

/**
 * What each kind of prompt asks, what is typed, and what comes back.
 *
 * `select` moves down 25 places, past a page of any library's list, and takes the
 * 26th. `multiselect` toggles the 4th, 12th and 33rd. `finish` is what answers a
 * prompt that is only being opened, so that nothing is left waiting.
 */
export const KINDS = {
  text: {
    message: 'Name?',
    script: 'type chris, Enter',
    keys: [...'chris', KEYS.enter],
    finish: [KEYS.enter],
    expected: 'chris',
  },
  confirm: {
    message: 'Proceed?',
    script: 'n, Enter',
    keys: ['n', KEYS.enter],
    finish: [KEYS.enter],
    expected: false,
  },
  select: {
    message: 'Pick one',
    script: 'Down 25 times, Enter',
    keys: [...downs(25), KEYS.enter],
    finish: [KEYS.enter],
    expected: 25,
  },
  multiselect: {
    message: 'Pick some',
    script: 'Down 3, Space, Down 8, Space, Down 21, Space, Enter',
    keys: [...downs(3), KEYS.space, ...downs(8), KEYS.space, ...downs(21), KEYS.space, KEYS.enter],
    // clack refuses an empty multiselect, so one is picked before Enter
    finish: [KEYS.space, KEYS.enter],
    expected: [3, 11, 32],
  },
};

/**
 * @typedef {keyof typeof KINDS} Kind
 * @typedef {import('./fake-tty.mjs').Rig} Rig
 * @typedef {object} PromptContender
 * @property {string} name
 * @property {string} package
 * @property {Partial<Record<Kind, (rig: Rig) => Promise<unknown>>>} ask - Starts the prompt;
 *   the promise resolves with what it answered. A kind it cannot ask is missing: it is
 *   not emulated.
 * @property {(kind: Kind, value: any) => unknown} [normalize] - Maps the library's own
 *   answer to the one every library is held to, for a library that answers with something
 *   other than the value it was given.
 */

/** @type {PromptContender[]} */
export const contenders = [
  {
    name: '@inquirer/prompts',
    package: '@inquirer/prompts',
    ask: {
      text: (rig) => inquirer.input({ message: KINDS.text.message }, context(rig)),
      confirm: (rig) => inquirer.confirm({ message: KINDS.confirm.message }, context(rig)),
      select: (rig) =>
        inquirer.select(
          {
            message: KINDS.select.message,
            choices: CHOICES.map(({ label, value }) => ({ name: label, value })),
          },
          context(rig)
        ),
      multiselect: (rig) =>
        inquirer.checkbox(
          {
            message: KINDS.multiselect.message,
            choices: CHOICES.map(({ label, value }) => ({ name: label, value })),
          },
          context(rig)
        ),
    },
  },
  {
    name: '@clack/prompts',
    package: '@clack/prompts',
    ask: {
      text: (rig) => clack.text({ message: KINDS.text.message, ...clackStreams(rig) }),
      confirm: (rig) => clack.confirm({ message: KINDS.confirm.message, ...clackStreams(rig) }),
      select: (rig) =>
        clack.select({
          message: KINDS.select.message,
          options: CHOICES,
          ...clackStreams(rig),
        }),
      multiselect: (rig) =>
        clack.multiselect({
          message: KINDS.multiselect.message,
          options: CHOICES,
          ...clackStreams(rig),
        }),
    },
  },
  {
    name: 'enquirer',
    package: 'enquirer',
    ask: {
      text: (rig) =>
        new Enquirer.Input({ message: KINDS.text.message, ...enquirerStreams(rig) }).run(),
      confirm: (rig) =>
        new Enquirer.Confirm({ message: KINDS.confirm.message, ...enquirerStreams(rig) }).run(),
      select: (rig) =>
        new Enquirer.Select({
          message: KINDS.select.message,
          choices: enquirerChoices(),
          ...enquirerStreams(rig),
        }).run(),
      multiselect: (rig) =>
        new Enquirer.MultiSelect({
          message: KINDS.multiselect.message,
          choices: enquirerChoices(),
          ...enquirerStreams(rig),
        }).run(),
    },
    // enquirer answers with the choice's `name`, so the name is the index
    normalize: (kind, value) =>
      kind === 'select'
        ? Number(value)
        : kind === 'multiselect'
          ? value.map((/** @type {string} */ name) => Number(name))
          : value,
  },
  {
    name: 'prompts',
    package: 'prompts',
    ask: {
      text: (rig) => ask({ type: 'text', message: KINDS.text.message }, rig),
      confirm: (rig) => ask({ type: 'confirm', message: KINDS.confirm.message }, rig),
      select: (rig) =>
        ask(
          {
            type: 'select',
            message: KINDS.select.message,
            choices: CHOICES.map(({ label, value }) => ({ title: label, value })),
          },
          rig
        ),
      multiselect: (rig) =>
        ask(
          {
            type: 'multiselect',
            message: KINDS.multiselect.message,
            choices: CHOICES.map(({ label, value }) => ({ title: label, value })),
          },
          rig
        ),
    },
  },
  {
    name: 'sigil prompts',
    package: '@ttylabs/sigil',
    ask: {
      text: (rig) => textPrompt({ message: KINDS.text.message, terminal: rig.terminal }),
      confirm: (rig) => confirm({ message: KINDS.confirm.message, terminal: rig.terminal }),
      select: (rig) =>
        select({ message: KINDS.select.message, choices: CHOICES, terminal: rig.terminal }),
      multiselect: (rig) =>
        multiselect({
          message: KINDS.multiselect.message,
          choices: CHOICES,
          terminal: rig.terminal,
        }),
    },
  },
];

/** Inquirer takes the streams as a second argument, `{ input, output }`. */
function context(/** @type {Rig} */ rig) {
  return { input: rig.input, output: rig.output };
}

/** Clack takes `input` and `output` among a prompt's own options. */
function clackStreams(/** @type {Rig} */ rig) {
  return { input: rig.input, output: rig.output };
}

/** Enquirer takes `stdin` and `stdout`. */
function enquirerStreams(/** @type {Rig} */ rig) {
  return { stdin: rig.input, stdout: rig.output };
}

/** Enquirer's choices are `{ name, message }`: `name` is the answer, `message` what is drawn. */
function enquirerChoices() {
  return CHOICES.map(({ label, value }) => ({ name: String(value), message: label }));
}

/** `prompts` takes one question, with `stdin` and `stdout` on it, and answers an object. */
async function ask(/** @type {Record<string, unknown>} */ question, /** @type {Rig} */ rig) {
  const answers = await prompts({
    name: 'value',
    stdin: rig.input,
    stdout: rig.output,
    ...question,
  });
  return answers.value;
}

/** The contenders that can ask a kind. */
export function contendersFor(/** @type {Kind} */ kind) {
  return contenders.filter((contender) => contender.ask[kind]);
}

/**
 * Starts a prompt on a fresh terminal. What it settles with, a value or an error, is
 * held in the `answer` promise, which never rejects.
 *
 * @param {PromptContender} contender
 * @param {Kind} kind
 * @param {object} [options]
 * @param {boolean} [options.retain] - Keep the output, for a check to read.
 * @param {Rig} [options.rig] - The terminal to ask on, when the caller built it first so that
 *   building it is not part of what it times. One is built when it is not given.
 * @returns {{ rig: Rig, answer: Promise<{ value?: unknown, error?: unknown }>, shown: Promise<void> }}
 */
export function start(contender, kind, { retain = false, rig = createRig({ retain }) } = {}) {
  const needle = KINDS[kind].message;
  const shown = rig.output.waitForText(needle);
  const ask = contender.ask[kind];
  if (!ask) {
    throw new Error(`${contender.name} has no ${kind} prompt`);
  }
  const answer = ask(rig).then(
    (value) => ({ value }),
    (error) => ({ error })
  );
  return { rig, answer, shown };
}

/**
 * One timed call of "first frame": the call until the question is on screen.
 *
 * @param {PromptContender} contender
 * @param {Kind} kind
 * @returns {Promise<{ overriddenDuration: number, overriddenIterationCost: number }>}
 */
export async function firstFrame(contender, kind) {
  const began = performance.now();
  // built before the clock for the figure starts: a terminal is an app's and not a prompt's
  const rig = createRig();
  const called = performance.now();
  const { answer, shown } = start(contender, kind, { rig });
  await shown;
  const overriddenDuration = performance.now() - called;
  // answered with its defaults and waited for, so nothing is left running
  await type(rig.input, KINDS[kind].finish, 1);
  const result = await answer;
  if (result.error !== undefined) {
    throw new Error(`${contender.name} ${kind} rejected: ${String(result.error)}`);
  }
  return { overriddenDuration, overriddenIterationCost: performance.now() - began };
}

/**
 * One timed call of "answer": the first key until the value.
 *
 * @param {PromptContender} contender
 * @param {Kind} kind
 * @returns {Promise<{ overriddenDuration: number, overriddenIterationCost: number }>}
 */
export async function answered(contender, kind) {
  const began = performance.now();
  const rig = createRig();
  const { answer, shown } = start(contender, kind, { rig });
  await shown;
  const typing = performance.now();
  await type(rig.input, KINDS[kind].keys);
  const result = await answer;
  const overriddenDuration = performance.now() - typing;
  if (result.error !== undefined) {
    throw new Error(`${contender.name} ${kind} rejected: ${String(result.error)}`);
  }
  return { overriddenDuration, overriddenIterationCost: performance.now() - began };
}

/**
 * The value a contender gave, in the form every contender is held to.
 *
 * @param {PromptContender} contender
 * @param {Kind} kind
 * @param {unknown} value
 */
function normalized(contender, kind, value) {
  return contender.normalize ? contender.normalize(kind, value) : value;
}

/**
 * Throws unless, for this kind, every library draws the question in colour,
 * resolves with the expected value for the same typed keys, and leaves the
 * question on screen with the answer beside it.
 *
 * @param {Kind} kind
 * @param {PromptContender[]} [list] - Who is checked. Default all that ask this kind; a test
 *   passes a broken one.
 * @returns {Promise<void>}
 */
export async function verify(kind, list = contendersFor(kind)) {
  const spec = KINDS[kind];
  for (const contender of list) {
    const { rig, answer, shown } = start(contender, kind, { retain: true });
    await shown;
    assertColoured(contender.name, rig.output.text);
    await type(rig.input, spec.keys);
    const result = await answer;
    if (result.error !== undefined) {
      throw new Error(`${contender.name} ${kind} rejected: ${String(result.error)}`);
    }
    const value = normalized(contender, kind, result.value);
    if (JSON.stringify(value) !== JSON.stringify(spec.expected)) {
      throw new Error(
        `${contender.name} ${kind} answered ${JSON.stringify(value)}, not ${JSON.stringify(spec.expected)}`
      );
    }
    const screen = replay(rig.output.text)
      .lines.map((line) => strip(line))
      .join('\n');
    if (!screen.includes(spec.message)) {
      throw new Error(
        `${contender.name} ${kind} left ${JSON.stringify(screen)}, without the question`
      );
    }
  }
}
