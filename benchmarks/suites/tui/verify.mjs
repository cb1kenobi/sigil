import { runChild } from './rounds.mjs';
/**
 * Proves that the contenders did the same work, before anything is timed: each
 * scenario's screen is read back from sigil and from every Ink configuration that
 * is about to be measured, and compared.
 *
 * This is SIG-933's check made a function. sigil's screen is read in this process
 * and Ink's from a process of its own in the same configuration the timing will use
 * (production and development builds, incremental rendering on and off), because
 * the build is read when React loads.
 */
import { SCROLL, UPDATE, updateRow, stripControl, slice, words } from './scenario.mjs';
import { staticScreen as sigilStatic } from './sigil-static.mjs';
import * as sigil from './sigil.mjs';
import { H, CHART_ROWS, W } from './stress-data.mjs';

/** A screen is read in a second or two; a child whose frame never arrives is ended after this, not after five minutes. */
const SCREEN_MS = 60_000;

/** Every Ink configuration the suite measures, by scenario. */
export const INK = {
  static: [
    { name: 'ink', framework: 'ink', build: 'production' },
    { name: 'ink (development)', framework: 'ink', build: 'development' },
  ],
  frames: [
    { name: 'ink', framework: 'ink', build: 'production' },
    { name: 'ink incremental', framework: 'ink', incremental: true, build: 'production' },
    { name: 'ink (development)', framework: 'ink', build: 'development' },
    {
      name: 'ink incremental (development)',
      framework: 'ink',
      incremental: true,
      build: 'development',
    },
  ],
};

/**
 * @param {string} label
 * @param {string[]} a
 * @param {string[]} b
 */
export function sameLines(label, a, b) {
  const at = a.findIndex((line, i) => line !== b[i]);
  if (a.length !== b.length || at !== -1) {
    const row = at === -1 ? Math.min(a.length, b.length) : at;
    throw new Error(
      `${label}: the screens differ at row ${row}\n  sigil ${JSON.stringify(a[row])}\n  ink   ${JSON.stringify(b[row])}`
    );
  }
}

/**
 * The stress frame's two screens, compared the way SIG-933 compared them. The panels
 * lay a title out differently (on the border in sigil, a row inside it in Ink), the
 * table has a sort indicator in sigil and a selection pointer, and sigil draws one
 * row more: so the four chart panels are compared as the words and numbers in them,
 * and the table row by row, after what the `DataTable` adds is taken out.
 *
 * @param {string} label
 * @param {string[]} ours - sigil's screen.
 * @param {string[]} theirs - Ink's.
 */
export function sameStress(label, ours, theirs) {
  const panel = (/** @type {string[]} */ lines, /** @type {number} */ i) =>
    words(slice(lines.slice(0, CHART_ROWS), (i * W) / 4, ((i + 1) * W) / 4).join(''));
  for (let i = 0; i < 4; i++) {
    if (panel(ours, i) !== panel(theirs, i)) {
      throw new Error(
        `${label}: chart panel ${i} differs\n  sigil ${panel(ours, i)}\n  ink   ${panel(theirs, i)}`
      );
    }
  }
  const row = (/** @type {string} */ line) =>
    line
      .replace(/[│❯█▌▐╭╮╰╯─▼▲]/gu, ' ')
      .trim()
      .split(/\s+/u)
      .join(' ');
  const rows = (/** @type {string[]} */ lines) => lines.slice(CHART_ROWS).map(row).filter(Boolean);
  const a = rows(ours);
  const b = rows(theirs);
  const compared = Math.min(a.length, b.length);
  // the title, the heading and the rows: sigil's table fits one more row than Ink's
  if (compared < 40 || Math.abs(a.length - b.length) > 1) {
    throw new Error(`${label}: the tables hold ${a.length} and ${b.length} rows`);
  }
  for (let i = 0; i < compared; i++) {
    if (a[i] !== b[i]) {
      throw new Error(`${label}: table row ${i} differs\n  sigil ${a[i]}\n  ink   ${b[i]}`);
    }
  }
}

/**
 * Throws unless every contender draws the screen sigil does.
 *
 * @returns {Promise<void>}
 */
export async function verify() {
  const ours = {
    static: sigilStatic(),
    update: await sigil.updateScreen(3),
    scroll: await sigil.scrollScreen(5),
    stress: await sigil.stressScreen(2),
  };
  // what the screens have to show at all, so that two blank screens are not "equal"
  if (!stripControl(ours.static.join('\n')).includes('service-9')) {
    throw new Error('the static screen holds no list');
  }
  if (!ours.update[1 + UPDATE.target].endsWith(updateRow(UPDATE.target, 3).trimEnd())) {
    throw new Error('the update screen does not show the third count');
  }
  if (ours.scroll[0] !== `${SCROLL.gutter}Item 00006  foxtrot`) {
    throw new Error(`the scroll screen starts at ${JSON.stringify(ours.scroll[0])}`);
  }
  if (ours.stress.length < H - 2) {
    throw new Error('the stress screen is not a full screen');
  }

  /** @type {Promise<void>[]} */
  const checks = [];
  for (const contender of INK.static) {
    checks.push(
      runChild('static', contender, ['--screen'], SCREEN_MS).then((lines) =>
        sameLines(`static render, ${contender.name}`, ours.static, lines)
      )
    );
  }
  for (const contender of INK.frames) {
    for (const scenario of /** @type {const} */ (['update', 'scroll'])) {
      checks.push(
        runChild(scenario, contender, ['--screen'], SCREEN_MS).then((lines) =>
          sameLines(`${scenario}, ${contender.name}`, ours[scenario], lines)
        )
      );
    }
    checks.push(
      runChild('stress', contender, ['--screen'], SCREEN_MS).then((lines) =>
        sameStress(`stress frame, ${contender.name}`, ours.stress, lines)
      )
    );
  }
  await Promise.all(checks);
}
