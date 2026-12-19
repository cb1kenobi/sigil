import { stripping, styling, truncating, widths, wrapping } from './adapters.mjs';
/**
 * What the suite times, and what each scenario means by "the same work".
 *
 * A scenario is one operation on one input: `strip-sgr` is every stripper on
 * the nested-SGR text, `wrap-cjk` is every wrapper on the CJK text. Each names
 * its competitors (from `adapters.mjs`), the input (from `corpus.mjs`), and
 * how two outputs are called equal:
 *
 * - **exact**: the same string or the same number. Strip and width.
 * - **appearance**: the same characters drawn with the same attributes and the
 *   same link, by `sgr-model.mjs`. Styling, wrapping and truncating, where two
 *   packages may write different bytes for what a terminal draws identically.
 *
 * `agree` is the expectation, committed, and it is checked both ways. A
 * scenario marked `agree: true` throws in `verify()` if any competitor's
 * output differs, so nothing is timed for work that was not the same work. One
 * marked `agree: false` is a known disagreement: `verify()` throws if the
 * competitors in fact all agree (the flag is stale and the footnote is false),
 * and the result carries a footnote naming who differs and a pointer to the
 * row in `DISAGREEMENTS.md` that shows how. A disagreement is reported and not
 * hidden, and a row whose output differs is never silently averaged in.
 */
import * as corpus from './corpus.mjs';
import { appearance } from './sgr-model.mjs';

/**
 * @typedef {import('./adapters.mjs').Adapter} Adapter
 *
 * @typedef {object} Scenario
 * @property {string} id - The result's scenario name: lower case, digits, dashes.
 * @property {string} operation - `style`, `strip`, `width`, `wrap` or `truncate`.
 * @property {string} input - A key of `corpus.inputs`.
 * @property {string} description - One sentence.
 * @property {Adapter[]} adapters - The competitors, sigil first.
 * @property {'exact' | 'appearance'} equal - How two outputs are compared.
 * @property {boolean} agree - Whether every competitor is expected to produce equal output.
 * @property {string} [probe] - For a disagreement, the `probes.mjs` row that shows why.
 * @property {boolean} [lines] - The input is the log's lines and each is handled in turn.
 * @property {string} [note] - What a reader needs to know about this scenario.
 */

/** @type {Scenario[]} */
const list = [];

/**
 * @param {Omit<Scenario, 'equal' | 'agree'> & { equal?: Scenario['equal'], agree?: boolean }} scenario
 */
function add(scenario) {
  list.push({ equal: 'appearance', agree: true, ...scenario });
}

// styling
add({
  id: 'style-basic-short',
  operation: 'style',
  input: 'short',
  description: 'Write one color around a 60-column usage line.',
  adapters: styling.basic,
});
add({
  id: 'style-basic-paragraph',
  operation: 'style',
  input: 'paragraph',
  description: 'Write one color around a 920-character paragraph.',
  adapters: styling.basic,
});
add({
  id: 'style-chain-short',
  operation: 'style',
  input: 'short',
  description:
    'Write bold, underline and red around a usage line, composed the way each README does.',
  adapters: styling.chain,
});
add({
  id: 'style-nested-short',
  operation: 'style',
  input: 'short',
  description: 'Write red around a line that has bold text inside it and more red after.',
  adapters: styling.nested,
});
add({
  id: 'style-truecolor-short',
  operation: 'style',
  input: 'short',
  description: 'Write a 24-bit color around a usage line.',
  adapters: styling.truecolor,
  note: 'picocolors, kleur and colorette write the 16 basic colors only, so they are not in this scenario.',
});
add({
  id: 'style-basic-nested',
  operation: 'style',
  input: 'nested',
  description: 'Write one color around text that already holds SGR sequences, resets among them.',
  adapters: styling.basic,
  agree: false,
  probe: 'style: red around a reset',
  note: 'The text carries 0, 22, 24, 27 and 39 closes, each of which would end the outer color early. sigil reads every sequence in the text and opens the color again after one that closed it, including a combined one like 22;39 and a reset; the others replace the exact close code of their own color and nothing else, so sigil does more work and leaves the outer color on where they leave it off.',
});
add({
  id: 'style-basic-multiline',
  operation: 'style',
  input: 'multiline',
  description: 'Write one color around a paragraph of ten lines.',
  adapters: styling.basic,
  agree: false,
  probe: 'style: red around two lines',
  note: 'chalk, ansis and sigil close the color before each newline and open it again after, so it cannot bleed into whatever is drawn at the start of the next line. picocolors, kleur and colorette write it once around the whole text.',
});

// stripping
for (const [input, description] of [
  ['short', 'Strip a plain 60-column line, which holds no sequence to remove.'],
  ['paragraph', 'Strip a plain 920-character paragraph, which holds no sequence to remove.'],
  ['nested', 'Strip the nested-SGR text: color, 256-color, truecolor, background and resets.'],
  ['hyperlinks', 'Strip a line holding two OSC 8 hyperlinks, one inside color.'],
  ['log', 'Strip the 10,000-line log as one 950 KB string; each line has a colored level.'],
]) {
  add({
    id: `strip-${input}`,
    operation: 'strip',
    input,
    description,
    adapters: stripping,
    equal: 'exact',
  });
}

// display width
for (const [input, description, adapters, agree, probe] of /** @type {const} */ ([
  ['short', 'Measure a plain 60-column line.', widths.plain, true],
  ['paragraph', 'Measure a plain 920-character paragraph.', widths.plain, true],
  [
    'nested',
    'Measure the nested-SGR text, whose width is the text between its sequences.',
    widths.all,
    true,
  ],
  ['hyperlinks', 'Measure a line holding two OSC 8 hyperlinks.', widths.all, true],
  [
    'cjk',
    'Measure Chinese, Japanese and Korean text, two columns a character.',
    widths.plain,
    true,
  ],
  [
    'emoji',
    'Measure ZWJ sequences, flags, a keycap, a skin tone and variation selectors.',
    widths.plain,
    false,
    'width: ZWJ family',
  ],
  ['log', 'Measure the log one line at a time, and add the widths up.', widths.all, true],
])) {
  add({
    id: `width-${input}`,
    operation: 'width',
    input: input,
    description,
    adapters,
    equal: 'exact',
    agree,
    lines: input === 'log',
    ...(probe ? { probe } : {}),
    ...(adapters === widths.plain
      ? {
          note: 'get-east-asian-width answers for one code point, so its row is the sum over the code points. It does not strip escape sequences or join clusters, which is why it is only given text with no escape in it.',
        }
      : {}),
  });
}

// wrapping
for (const [input, width, description] of /** @type {const} */ ([
  ['paragraph', 60, 'Wrap a 920-character paragraph at 60 columns.'],
  ['nested', 30, 'Wrap the nested-SGR text at 30 columns, carrying the styles across each break.'],
  [
    'hyperlinks',
    24,
    'Wrap a line with two OSC 8 hyperlinks at 24 columns, carrying the link across each break.',
  ],
  ['cjk', 20, 'Wrap the CJK text at 20 columns.'],
  ['emoji', 24, 'Wrap the emoji text at 24 columns.'],
  ['log', 60, 'Wrap the 10,000-line log, 950 KB, at 60 columns.'],
])) {
  add({
    id: `wrap-${input}`,
    operation: 'wrap',
    input,
    description,
    adapters: wrapping(width),
    ...(input === 'hyperlinks' ? { agree: false, probe: 'wrap: link across a break' } : {}),
  });
}

// truncating
for (const [mode, input, width, description] of /** @type {const} */ ([
  ['ellipsis', 'short', 40, 'Cut a usage line to 40 columns with an ellipsis at the end.'],
  ['ellipsis', 'paragraph', 80, 'Cut a paragraph to 80 columns with an ellipsis at the end.'],
  ['ellipsis', 'nested', 40, 'Cut the nested-SGR text to 40 columns with an ellipsis at the end.'],
  [
    'ellipsis',
    'hyperlinks',
    40,
    'Cut the hyperlink line to 40 columns with an ellipsis at the end.',
  ],
  ['ellipsis', 'cjk', 30, 'Cut the CJK text to 30 columns with an ellipsis at the end.'],
  ['ellipsis', 'emoji', 30, 'Cut the emoji text to 30 columns with an ellipsis at the end.'],
  ['ellipsis', 'log', 60, 'Cut each of the log lines to 60 columns with an ellipsis at the end.'],
  ['ellipsis-start', 'paragraph', 80, 'Cut a paragraph to 80 columns, ellipsis at the start.'],
  ['ellipsis-start', 'nested', 40, 'Cut the nested-SGR text to 40 columns, ellipsis at the start.'],
  ['ellipsis-middle', 'paragraph', 80, 'Cut a paragraph to 80 columns, ellipsis in the middle.'],
  [
    'ellipsis-middle',
    'nested',
    40,
    'Cut the nested-SGR text to 40 columns, ellipsis in the middle.',
  ],
  ['clip', 'paragraph', 80, 'Cut a paragraph to 80 columns with no marker.'],
  ['clip', 'nested', 40, 'Cut the nested-SGR text to 40 columns with no marker.'],
])) {
  add({
    id: `truncate-${mode.replace('ellipsis-', '').replace('ellipsis', 'end')}-${input}`,
    operation: 'truncate',
    input,
    description,
    adapters: truncating(mode, width),
    lines: input === 'log',
    ...(input === 'nested' && mode.startsWith('ellipsis-')
      ? { agree: false, probe: `truncate: ${mode} where a color ends` }
      : {}),
  });
}

export const scenarios = list;

/**
 * The input a scenario is run on.
 *
 * @param {Scenario} scenario
 * @returns {any} A string, or the log's lines.
 */
export function inputOf(scenario) {
  return scenario.lines
    ? corpus.logLines
    : corpus.inputs[/** @type {keyof typeof corpus.inputs} */ (scenario.input)];
}

/**
 * One adapter run over a scenario's input, once.
 *
 * @param {Scenario} scenario
 * @param {Adapter} adapter
 * @returns {string | number}
 */
export function runOnce(scenario, adapter) {
  const value = inputOf(scenario);
  if (!scenario.lines) {
    return /** @type {string | number} */ (adapter.run(value));
  }
  // one call per line; widths are added up and text is joined, so both sides
  // do the same collecting and what is compared is a single value
  let sum = 0;
  const parts = [];
  for (const line of value) {
    const out = adapter.run(line);
    if (typeof out === 'number') {
      sum += out;
    } else {
      parts.push(out);
    }
  }
  return parts.length > 0 ? parts.join('\n') : sum;
}

/**
 * How many calls make one sample. A function of a few hundred nanoseconds
 * cannot be timed by itself: the timer costs about as much, so a sample is a
 * batch of calls and the figures are divided back down to one. The batch is a
 * rule of the input's size and is the same for every competitor of a
 * scenario: about 5,000 characters of input per sample, between 1 and 200
 * calls. A whole-log scenario is one call.
 *
 * @param {Scenario} scenario
 * @returns {number}
 */
export function batchOf(scenario) {
  const value = inputOf(scenario);
  const size = scenario.lines ? value.length * 100 : value.length;
  return Math.max(1, Math.min(200, Math.floor(5000 / size)));
}

/**
 * The key that two outputs share when they count as equal.
 *
 * @param {Scenario} scenario
 * @param {string | number} output
 * @returns {string}
 */
export function keyOf(scenario, output) {
  return scenario.equal === 'exact' ? `${typeof output}:${output}` : appearance(String(output));
}

/**
 * Runs every competitor once and groups them by what they produced.
 *
 * @param {Scenario} scenario
 * @returns {string[][]} Groups of competitor names; one group means they all agree.
 */
export function groups(scenario) {
  /** @type {Map<string, string[]>} */
  const byKey = new Map();
  for (const adapter of scenario.adapters) {
    const key = keyOf(scenario, runOnce(scenario, adapter));
    byKey.set(key, [...(byKey.get(key) ?? []), adapter.name]);
  }
  return [...byKey.values()];
}

/**
 * Throws unless the competitors did the work the scenario says they did: the
 * same output where it is expected to be the same, and a real difference where
 * one is claimed. The bench runs it before it times anything and the
 * correctness test runs it too.
 *
 * @param {Scenario} scenario
 */
export function verify(scenario) {
  const found = groups(scenario);
  const show = found.map((names) => names.join(' + ')).join(' | ');
  if (scenario.agree && found.length !== 1) {
    throw new Error(`${scenario.id}: the competitors do not agree: ${show}`);
  }
  if (!scenario.agree && found.length === 1) {
    throw new Error(
      `${scenario.id} is marked as a disagreement and every competitor agrees: the flag and its footnote are stale`
    );
  }
}

/**
 * The footnote a disagreeing scenario carries.
 *
 * @param {Scenario} scenario
 * @returns {string | undefined}
 */
export function footnote(scenario) {
  if (scenario.agree) {
    return undefined;
  }
  return (
    `Not the same output: ${groups(scenario)
      .map((names) => names.join(' + '))
      .join(' | ')}. ` +
    `See the row "${scenario.probe?.replace(/^[a-z]+: /, '')}" in DISAGREEMENTS.md.`
  );
}
