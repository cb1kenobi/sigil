import { dist } from '../static-graph.js';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * What V8 compiles a shared pattern for is decided by the first text or two it is
 * run over, and the choice lasts as long as the process (SIG-1377). A subject that
 * was a character or two and a hit -- `'\n'` to the styler, `'\u001b['` to the
 * stripper -- left every later guard over a paragraph 4 to 7 times slower, and
 * nothing in the output said so. So this is a test of a process whose first calls are
 * exactly those, two of each so that it is the same on a node that decides at the
 * second execution, read as a ratio to a control pattern of the same set that was
 * run over plain text first, in the one process, interleaved: the defect is 3.4
 * to 7 times, and the threshold is 2.5, which is what a ratio can tell apart on a
 * shared machine without a deadline. Rounds that are not timed come first, because
 * `red()` is JavaScript that V8 optimizes over several rounds where a control is a
 * regular expression that is compiled at once, and timing those rounds failed a
 * healthy guard at 2.5 to 2.8 (SIG-1398). It spawns `node` over `dist/`
 * because the state it is about belongs to a process's first call, and a test
 * file's process has had many.
 *
 * Reads `dist/`, so it needs a build first, like `dist.test.ts`.
 */

/** The child: hits first, then each operation against its control over a plain paragraph. */
const child = (entry: string): string => `
import { createAnsi, hasIntroducer, strip } from ${JSON.stringify(entry)};

const red = createAnsi({ level: 3 }).red;
// what is asked of each pattern first, in the spellings that were found to matter
red('\\n');
red('\\r\\n');
strip('\\u001b');
strip('\\u001b[');
hasIntroducer('\\u0085');
hasIntroducer('\\u0086');

// the same sets with the members in another order, because V8 keeps one compiled body for each
// source and flags, and a control spelled as the library spells it would be handed whatever the
// library's was compiled for
const control = (re) => {
  for (let run = 0; run < 3; run++) re.test('abcdefghijklmnop');
  return re;
};
const starters = control(new RegExp('[\\u0090-\\u009f\\u001b]'));
const needsWork = control(new RegExp('[\\n\\u009b\\u001b]'));
const lowC1 = control(new RegExp('[\\u0080-\\u0087\\u0088-\\u008f]'));

const words = 'Builds the app described by the manifest in the current directory. ';
const plain = Array.from({ length: 32 }, (_, i) => words.repeat(14).slice(i % 7) + i);
const operations = {
  'red() of a paragraph': [(t) => red(t), (t) => needsWork.test(t), plain],
  'strip() of a paragraph': [(t) => strip(t), (t) => starters.test(t), plain],
  'hasIntroducer() of a paragraph': [(t) => hasIntroducer(t), (t) => starters.test(t) || lowC1.test(t), plain],
};

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const time = (fn, inputs) => {
  const start = process.hrtime.bigint();
  let sink = 0;
  for (let n = 0; n < 40; n++) for (const input of inputs) sink += fn(input).length ?? 1;
  return Number(process.hrtime.bigint() - start);
};

const ratios = {};
for (const [name, [op, ctl, inputs]] of Object.entries(operations)) {
  const ours = [];
  const theirs = [];
  // the rounds below zero are warm-up, and what they take is thrown away
  for (let round = -20; round < 15; round++) {
    let a;
    let b;
    // the order alternates, so neither one is always the one that ran second
    if (round % 2) {
      b = time((t) => String(ctl(t)), inputs);
      a = time(op, inputs);
    } else {
      a = time(op, inputs);
      b = time((t) => String(ctl(t)), inputs);
    }
    if (round >= 0) {
      ours.push(a);
      theirs.push(b);
    }
  }
  ratios[name] = median(ours) / median(theirs);
}
console.log(JSON.stringify(ratios));
`;

describe('a guard whose first text was a hit', () => {
  it('should be as fast over a paragraph as one whose first text was plain', () => {
    const entry = pathToFileURL(join(dist, 'ansi.mjs')).href;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', child(entry)], {
      encoding: 'utf8',
      env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1' },
    });
    const ratios = JSON.parse(out) as Record<string, number>;

    expect(Object.keys(ratios).length).toBe(3);
    const slow = Object.entries(ratios)
      .filter(([, ratio]) => ratio >= 2.5)
      .map(([name, ratio]) => `${name}: ${ratio.toFixed(2)} times its control`);
    expect(slow).toEqual([]);
  }, 60_000);
});
