import { validateResult, writeResult } from '../../lib/results.mjs';
import { summarize } from '../../lib/stats.mjs';
import { runOnce } from './first-frame.mjs';
import { run } from './index.mjs';
import { StaticTree } from './ink-static.mjs';
import { runChild } from './rounds.mjs';
import { STATIC_ELEMENTS, SCROLL, UPDATE, updateRow, words } from './scenario.mjs';
import { staticTree } from './sigil-static.mjs';
import * as sigil from './sigil.mjs';
import { CHART_ROWS, W } from './stress-data.mjs';
import { sameLines, sameStress, verify, INK } from './verify.mjs';
import { effect, State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const sigilPackage = JSON.parse(
  readFileSync(new URL('../../../packages/sigil/package.json', import.meta.url), 'utf8')
);

/** Elements in a sigil tree: every node of it. */
function countElements(element) {
  return 1 + element.children.reduce((sum, child) => sum + countElements(child), 0);
}

/** React elements in a tree that are Ink's, which is every one of them but a text child. */
function countReact(node) {
  if (!React.isValidElement(node)) {
    return 0;
  }
  const kids = React.Children.toArray(node.props.children);
  return 1 + kids.reduce((sum, child) => sum + countReact(child), 0);
}

describe('the static tree', () => {
  it('should have the same 40 elements on both sides', () => {
    expect(STATIC_ELEMENTS).toBe(40);
    expect(countElements(staticTree())).toBe(STATIC_ELEMENTS);
    expect(countReact(StaticTree())).toBe(STATIC_ELEMENTS);
  });
});

describe('the screens', () => {
  it('should be the same screen in sigil and in every Ink configuration that is timed', async () => {
    await expect(verify()).resolves.toBeUndefined();
  });

  it('should hold on a screen that says something, and not two blank ones', async () => {
    const screens = [
      await sigil.updateScreen(3),
      await sigil.scrollScreen(5),
      await sigil.stressScreen(2),
    ];

    for (const screen of screens) {
      expect(screen.join('').replace(/\s/g, '').length).toBeGreaterThan(300);
    }
    // the counter moved three times, on the row it is meant to
    expect(screens[0][1 + UPDATE.target].trimEnd()).toBe(updateRow(UPDATE.target, 3).trimEnd());
    // and the list moved five rows
    expect(screens[1][0]).toBe(`${SCROLL.gutter}Item 00006  foxtrot`);
  });

  it('should be told apart when one row is a different row', async () => {
    const ours = await sigil.scrollScreen(5);
    const theirs = [...ours];
    theirs[7] = theirs[7].replace('00013', '00014');

    expect(() => sameLines('scroll', ours, theirs)).toThrow(/differ at row 7/);
    expect(() => sameLines('scroll', ours, ours.slice(0, -1))).toThrow(/differ/);
  });

  describe('the stress frame', () => {
    /** @returns {Promise<{ ours: string[], theirs: string[] }>} */
    async function screens() {
      const ours = await sigil.stressScreen(2);
      const { stressScreen } = await import('./ink-stress.mjs');
      return { ours, theirs: await stressScreen(2) };
    }

    it('should draw the same chart panels and the same rows, as SIG-933 compared them', async () => {
      const { ours, theirs } = await screens();

      expect(() => sameStress('stress', ours, theirs)).not.toThrow();
    });

    it('should notice a chart cell that differs', async () => {
      const { ours, theirs } = await screens();
      const changed = [...theirs];
      // a cell inside the third panel's chart, which is where the bars are
      const column = (W / 4) * 2 + 20;
      const row = changed.findIndex(
        (line, i) => i > 3 && i < CHART_ROWS && /[▁▂▃▄▅▆▇█]/u.test(line.slice(column, column + 8))
      );
      expect(row).toBeGreaterThan(-1);
      changed[row] = [...changed[row]].map((ch, i) => (i === column + 1 ? 'X' : ch)).join('');

      expect(() => sameStress('stress', ours, changed)).toThrow(/chart panel 2 differs/);
    });

    it('should notice a table that holds different processes', async () => {
      const { ours, theirs } = await screens();
      const changed = theirs.map((line, i) =>
        i === CHART_ROWS + 5 ? line.replace(/\d{3}/, '999') : line
      );

      expect(() => sameStress('stress', ours, changed)).toThrow(/table row \d+ differs/);
    });

    it('should notice a table with a row short, as Yoga once drew one', async () => {
      const { ours, theirs } = await screens();
      const short = theirs.filter((_, i) => i !== CHART_ROWS + 20);

      expect(() => sameStress('stress', ours, short)).toThrow(/table row \d+ differs|rows/);
    });

    it('should read the panels as their words, so a title on the border and one inside it agree', () => {
      expect(words('╭─ cpu · 54% ──╮\n│▅▅▅    │')).toBe(
        words('╭──────────╮\n│cpu · 54%   │\n│▅▅▅    │')
      );
    });
  });
});

describe("a contender's process", () => {
  it('should write all of a result that is larger than a pipe holds before it exits', async () => {
    // a pipe takes tens of kilobytes at a time and a process that exits at once leaves the rest
    // of the line behind, which a full run met and a quick one, with a tenth of the samples, did
    // not. The line is what has to be big, not the sample count, which is the machine's speed:
    // three seconds wrote 230 KB here and under 64 KiB with five suites running at once, so a
    // line that came out short is asked for again over twice as long
    let length = 0;
    for (let ms = 3000; ms <= 24_000 && length <= 65_536; ms *= 2) {
      const result = await runChild('static', { name: 'sigil', framework: 'sigil' }, [
        '--static-ms',
        String(ms),
      ]);
      length = JSON.stringify(result).length;
    }

    expect(length).toBeGreaterThan(65_536);
  }, 120_000);
});

describe('an Ink contender', () => {
  it.each(['production', 'development'])(
    'should load the %s build of React, which NODE_ENV picks when it loads',
    async (build) => {
      const loaded = await runChild('react-build', { name: build, framework: 'ink', build });

      expect(loaded).toBe(build);
    }
  );

  it('should be measured in every build and with incremental rendering on and off', () => {
    expect(INK.frames.map((c) => [c.build, c.incremental ?? false])).toStrictEqual([
      ['production', false],
      ['production', true],
      ['development', false],
      ['development', true],
    ]);
    expect(INK.static.map((c) => c.build)).toStrictEqual(['production', 'development']);
  });
});

describe('the first frame', () => {
  /** A fixture that is a plain script in a directory of its own. */
  function fixture(source) {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-tui-test-'));
    dirs.push(dir);
    const file = join(dir, 'fixture.mjs');
    writeFileSync(file, source);
    return file;
  }

  it('should read the time and the bytes of a process that draws the frame', async () => {
    const script = fixture(
      'process.stdout.write("\\u001b[1mStatic render\\u001b[22m\\r\\n"); setTimeout(() => {}, 30);'
    );

    const { ms, bytes } = await runOnce({ name: 'draws', script, env: {} });

    expect(ms).toBeGreaterThan(0);
    expect(bytes).toBeGreaterThanOrEqual('Static render'.length);
  });

  it('should count what a border writes in bytes, not in characters', async () => {
    // `\u256d\u2500\u256e` is three characters and nine bytes: a count of characters would read
    // every rounded border of the static tree as a third of what went down the pty
    const script = fixture(
      'process.stdout.write("\\u256d\\u2500\\u256e Static render\\r\\n"); setTimeout(() => {}, 30);'
    );

    const { bytes } = await runOnce({ name: 'border', script, env: {} });

    expect(bytes).toBeGreaterThanOrEqual(Buffer.byteLength('\u256d\u2500\u256e Static render\r\n'));
  });

  it('should run a contender the same whether or not the shell is in CI', async () => {
    // Ink draws only at the end when CI is set, so a first frame timed under it is a
    // different mode's; the fixture is the real one and the variable is the shell's
    const script = fileURLToPath(new URL('./first-frame/ink.mjs', import.meta.url));
    const before = process.env.CI;
    process.env.CI = 'true';
    try {
      const { alternate } = await runOnce({ name: 'ink', script, env: { NODE_ENV: 'production' } });
      expect(alternate).toBe(true);
    } finally {
      if (before === undefined) {
        delete process.env.CI;
      } else {
        process.env.CI = before;
      }
    }
  }, 30_000);

  it('should refuse a process that never draws it, naming the heading it waited for', async () => {
    const script = fixture('process.stdout.write("nothing to see\\r\\n");');

    await expect(runOnce({ name: 'blank', script, env: {} })).rejects.toThrow(
      /never wrote "Static render"/
    );
  });

  it('should refuse a process that fails, and say what it wrote', async () => {
    const script = fixture('process.stdout.write("boom\\r\\n"); process.exit(3);');

    await expect(runOnce({ name: 'fails', script, env: {} })).rejects.toThrow(/exited 3.*boom/s);
  });
});

describe("the stress frame's timer", () => {
  // a workload whose write runs an effect that takes 25 ms: the effect is part of what a
  // reading costs, so a timer that starts after it has run does not see it. It is long next to
  // a frame so that the two timers are an order of magnitude apart whatever else the machine
  // is doing, and the test compares them with each other and not with a number of milliseconds
  const EFFECT_MS = 25;
  const slow = () => {
    const n = new State(0);
    let reading = 0;
    // an effect, which runs on a microtask after the write and not in the frame. It is the
    // machine's and not the component's, so it is made here rather than in `App`: a bare
    // `effect()` in a component body throws SIGIL_BARE_EFFECT_IN_COMPONENT (SIG-1382), and the
    // component's own `createEffect()` runs in the frame, which is the one thing this is not
    effect(() => {
      n.get();
      const until = performance.now() + EFFECT_MS;
      while (performance.now() < until) {
        // the effect's work
      }
    });
    return {
      App: () => ui`<box><text>${() => String(n.get())}</text></box>`,
      produce: () => ++reading,
      apply: (/** @type {number} */ value) => n.set(value),
      step() {
        this.apply(this.produce());
      },
    };
  };

  it('should time the effects a reading runs, and not only the frame it causes', async () => {
    const { ms } = await sigil.measureStress({
      frames: 8,
      warmup: 2,
      workload: slow(),
    });

    // a floor, which a busy machine can only raise: the effect cannot take less than it spins
    expect(Math.min(...ms)).toBeGreaterThanOrEqual(EFFECT_MS * 0.8);
  });

  it('should leave the effects outside the timer when it is asked for the frame alone', async () => {
    // the other direction, so that the test above is a test of the timer and not of the effect
    const outside = await sigil.measureStress({
      frames: 8,
      warmup: 2,
      timeWrites: false,
      workload: slow(),
    });
    const inside = await sigil.measureStress({ frames: 8, warmup: 2, workload: slow() });

    // the two medians, taken one after the other under the same load: with the effect outside
    // the timer a frame is a fraction of it, and with the effect inside it is the effect. The
    // median, so that one frame a GC pause or a busy scheduler held is not read as the effect
    // inside the timer, which would put every frame past it. It was `< 4` ms, which is a
    // number a loaded 4-vCPU runner can pass over
    expect(summarize(outside.ms).median).toBeLessThan(summarize(inside.ms).median / 2);
  });
});

describe("sigil's timed frames", () => {
  it.each([
    ['update', () => sigil.measureUpdate({ frames: 20, warmup: 5 })],
    ['scroll', () => sigil.measureScroll({ frames: 20, warmup: 5 })],
  ])('should draw something in every timed %s frame', async (_name, measure) => {
    // a change settled too late paints the old screen: the frame is timed and writes nothing
    const samples = await measure();

    expect(samples.bytes).toHaveLength(20);
    expect(samples.bytes.every((b) => b > 0)).toBe(true);
  });
});

describe('the tui suite', () => {
  // 450 s: the slowest of 44 runs of the CI job was 151 s, and the timeout is three times that
  // (AGENTS.md, SIG-1331). It is a test of every scenario at its smallest, so it is mostly the
  // processes it starts, and a hosted runner shares four cores between them.
  it('should produce a valid result for every scenario, written to disk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-tui-'));
    dirs.push(dir);

    const results = await run({ quick: true });

    expect(results.map((r) => r.scenario)).toStrictEqual([
      'static-render',
      'stress-frame',
      'incremental-update',
      'list-scroll',
      'first-frame',
    ]);
    for (const result of results) {
      expect(validateResult(result)).toStrictEqual([]);
      expect(JSON.parse(readFileSync(writeResult(result, dir), 'utf8'))).toStrictEqual(result);
      // bytes written is a column of every scenario
      expect(result.competitors.every((c) => c.bytes !== undefined)).toBe(true);
    }
    const frames = results.slice(1, 4);
    for (const result of frames) {
      expect(result.competitors.every((c) => c.allocated !== undefined)).toBe(true);
      // every contender wrote something each frame, and a frame that drew nothing is no frame
      expect(result.competitors.every((c) => c.bytes.min > 0)).toBe(true);
      expect(result.competitors.map((c) => c.name)).toStrictEqual([
        'sigil',
        'ink',
        'ink incremental',
        'ink (development)',
        'ink incremental (development)',
      ]);
    }
    expect(results[0].competitors.map((c) => [c.package, c.version])).toStrictEqual([
      ['@ttylabs/sigil', sigilPackage.version],
      ['ink', '8.0.0'],
      ['ink', '8.0.0'],
    ]);
    // `incrementalRendering` reaches Ink: it writes what changed, so the rows of a
    // list that did not change cost it nothing
    const update = Object.fromEntries(results[2].competitors.map((c) => [c.name, c]));
    expect(update['ink incremental'].bytes.median).toBeLessThan(update.ink.bytes.median);
    expect(update['ink incremental (development)'].bytes.median).toBeLessThan(
      update['ink (development)'].bytes.median
    );
    expect(results[4].kind).toBe('spawn');
    expect(results[4].competitors.every((c) => c.rss !== undefined)).toBe(true);
  }, 450_000);
});
