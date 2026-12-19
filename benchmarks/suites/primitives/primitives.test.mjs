import { validateResult } from '../../lib/results.mjs';
import { styling } from './adapters.mjs';
import { inputs, log, logLines, makeLog } from './corpus.mjs';
import { render, show } from './disagreements.mjs';
import { perCall, runScenarios } from './index.mjs';
import { probes } from './probes.mjs';
import { batchOf, footnote, groups, keyOf, scenarios, verify } from './scenarios.mjs';
import { draw } from './sgr-model.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const sigil = JSON.parse(
  readFileSync(new URL('../../../packages/sigil/package.json', import.meta.url), 'utf8')
);
const byId = (/** @type {string} */ id) => {
  const found = scenarios.find((scenario) => scenario.id === id);
  if (found === undefined) {
    throw new Error(`No scenario ${id}`);
  }
  return found;
};

describe('the corpus', () => {
  it('should be the log it was pinned to, line for line', () => {
    // a change to the generator or to what it writes moves every log scenario,
    // so it is a decision: change this hash with it
    expect(logLines).toHaveLength(10_000);
    expect(createHash('sha256').update(log).digest('hex')).toBe(
      'a6f06d674a92c70f8715dfc6a4f45d11d5b9928c2a78dd08578ecc8b79cef959'
    );
    expect(makeLog(10_000)).toStrictEqual(logLines);
  });

  it('should hold what each input is for', () => {
    // the inputs are chosen for what they exercise, and an edit that loses
    // that makes a scenario measure something else under the same name
    expect(inputs.short).toMatch(/^[\x20-\x7e]+$/);
    expect(inputs.paragraph).toMatch(/^[\x20-\x7e]+$/);
    expect(inputs.multiline.split('\n')).toHaveLength(10);
    expect(inputs.nested).toContain('38;2;255;100;0');
    expect(inputs.nested).toContain('38;5;39');
    expect(draw(inputs.hyperlinks).some((d) => d.link !== '')).toBe(true);
    expect(inputs.cjk).toMatch(/[぀-ヿ]/);
    expect(inputs.cjk).toMatch(/[가-힯]/);
    expect(inputs.cjk).toMatch(/[一-鿿]/);
    expect(inputs.emoji).toContain('\u200d');
    expect(inputs.emoji).toContain('\ufe0f');
    expect(inputs.emoji).toMatch(/\u{1F1EF}\u{1F1F5}/u);
  });
});

describe('every scenario', () => {
  it('should have a result-safe name that is its own', () => {
    const ids = scenarios.map((scenario) => scenario.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it.each(scenarios.map((scenario) => [scenario.id, scenario]))(
    'should hold the check the bench makes before it times %s',
    (_, scenario) => {
      expect(() => verify(scenario)).not.toThrow();
    }
  );

  it('should name, for a disagreement, a probe row that disagrees in the table', () => {
    const disagreements = scenarios.filter((scenario) => !scenario.agree);

    expect(disagreements.map((scenario) => scenario.id)).toStrictEqual([
      'style-basic-nested',
      'style-basic-multiline',
      'width-emoji',
      'wrap-hyperlinks',
      'truncate-start-nested',
      'truncate-middle-nested',
    ]);
    for (const scenario of disagreements) {
      const row = probes.find((probe) => probe.label === scenario.probe);
      expect(row, `${scenario.id} names ${scenario.probe}`).toBeDefined();
      const keys = new Set(
        row?.adapters.map((adapter) => keyOf({ equal: row.equal }, adapter.run(row.input)))
      );
      expect(keys.size, `${scenario.id}: its probe row`).toBeGreaterThan(1);
    }
  });

  it('should keep sigil in every scenario, first', () => {
    for (const scenario of scenarios) {
      expect(scenario.adapters[0].name).toBe('sigil');
      expect(scenario.adapters.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('verify', () => {
  it('should refuse competitors that did different work', () => {
    const scenario = byId('strip-nested');
    const broken = {
      ...scenario,
      adapters: [
        scenario.adapters[0],
        { name: 'broken', package: 'node:util', run: (/** @type {string} */ t) => `${t}!` },
      ],
    };

    expect(() => verify(broken)).toThrow(
      /strip-nested: the competitors do not agree: sigil \| broken/
    );
  });

  it('should refuse a disagreement flag that has gone stale', () => {
    expect(() => verify({ ...byId('strip-nested'), agree: false })).toThrow(/stale/);
  });

  it('should see a difference in what is drawn and not one in how it is written', () => {
    const chain = byId('style-chain-short');
    // kleur closes bold and underline in the other order: different bytes, one drawing
    const bytes = chain.adapters.map((adapter) => adapter.run('x'));

    expect(new Set(bytes).size).toBeGreaterThan(1);
    expect(groups(chain)).toHaveLength(1);
  });

  it('should footnote only a disagreement, naming who differs', () => {
    expect(footnote(byId('strip-nested'))).toBeUndefined();
    expect(footnote(byId('wrap-hyperlinks'))).toMatch(
      /Not the same output: sigil \| wrap-ansi\. See the row "link across a break" in DISAGREEMENTS\.md\./
    );
  });
});

describe('the stylers', () => {
  it('should write color at truecolor from every one of them, whatever the environment says', () => {
    for (const adapter of styling.basic) {
      expect(draw(String(adapter.run('x')))[0].style, adapter.name).toBe('|31|');
    }
    for (const adapter of styling.truecolor) {
      expect(draw(String(adapter.run('x')))[0].style, adapter.name).toBe('|38;2;255;100;0|');
    }
  });

  it('should still write color when the environment asks for none', async () => {
    // the point of forcing a level is that detection is not what is timed, so
    // an environment that says NO_COLOR must not turn a styler off
    const { spawnSync } = await import('node:child_process');
    const here = fileURLToPath(new URL('adapters.mjs', import.meta.url));
    const script = `import(${JSON.stringify(pathToFileURL(here).href)}).then(({ styling }) => {
      const out = Object.fromEntries(styling.basic.map((a) => [a.name, a.run('x')]));
      process.stdout.write(JSON.stringify(out));
    })`;
    const { stdout, status } = spawnSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', TERM: 'dumb', FORCE_COLOR: '0' },
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
    });

    expect(status).toBe(0);
    for (const [name, written] of Object.entries(JSON.parse(stdout))) {
      expect(draw(String(written))[0].style, name).toBe('|31|');
    }
  });
});

describe('batching', () => {
  it('should size a sample by the input, between one call and two hundred', () => {
    expect(batchOf(byId('style-basic-short'))).toBe(83);
    expect(batchOf(byId('style-basic-paragraph'))).toBe(5);
    expect(batchOf(byId('strip-log'))).toBe(1);
    expect(batchOf(byId('width-log'))).toBe(1);
    for (const scenario of scenarios) {
      expect(batchOf(scenario)).toBeGreaterThanOrEqual(1);
      expect(batchOf(scenario)).toBeLessThanOrEqual(200);
    }
  });

  it('should divide every figure back to one call and leave the count alone', () => {
    const divided = perCall(
      {
        name: 'x',
        timing: { n: 10, min: 4, median: 8, mean: 9, p95: 16, max: 40 },
        rounds: [8, 12],
      },
      4
    );

    expect(divided.timing).toStrictEqual({ n: 10, min: 1, median: 2, mean: 2.25, p95: 4, max: 10 });
    expect(divided.rounds).toStrictEqual([2, 3]);
  });
});

describe('the suite', () => {
  it('should produce valid results that name their versions, batch and footnotes', async () => {
    const results = await runScenarios([byId('strip-short'), byId('wrap-hyperlinks')], {
      quick: true,
    });

    expect(results.map((result) => result.scenario)).toStrictEqual([
      'strip-short',
      'wrap-hyperlinks',
    ]);
    for (const result of results) {
      expect(validateResult(result)).toStrictEqual([]);
      expect(result.suite).toBe('primitives');
      expect(result.competitors[0].version).toBe(sigil.version);
    }
    expect(results[0].settings.batch).toBe(batchOf(byId('strip-short')));
    expect(results[0].notes?.join(' ')).toMatch(/Each sample is \d+ calls/);
    expect(results[1].notes?.join(' ')).toMatch(/Not the same output/);
    expect(results[1].competitors.map((c) => c.notes !== undefined)).toStrictEqual([false, true]);
  });
});

describe('DISAGREEMENTS.md', () => {
  it('should be what the installed packages do, as the generator prints it', () => {
    // regenerate with: node suites/primitives/disagreements.mjs --write
    const committed = readFileSync(new URL('DISAGREEMENTS.md', import.meta.url), 'utf8');

    expect(committed).toBe(render());
  });

  it('should not name the Node that ran the generator', () => {
    // it did, in the stripVTControlCharacters column, so the comparison above failed
    // on every Node but the one the file was written with, though no answer moved
    expect(render()).not.toContain(process.version);
    expect(render()).not.toMatch(/node v\d/);
  });

  it('should run each row with its own adapters, not the first of its table', () => {
    // the start and middle truncate rows share their columns with the end rows, and
    // were run in the end rows' mode and width: the table said `same` for both
    const lines = render().split('\n');
    // a label is unique within its operation only (`SGR` is a strip row and a width
    // row), so a row is looked for after the heading of its own operation's section
    const titles = {
      style: 'Styling',
      strip: 'Stripping',
      width: 'Display width',
      wrap: 'Wrapping',
      truncate: 'Truncating',
    };
    /** @param {string} operation */
    const section = (operation) => {
      const title = /** @type {Record<string, string>} */ (titles)[operation];
      const start = lines.findIndex((l) => l === `## ${title}`);
      const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
      expect(start, operation).toBeGreaterThan(-1);
      return lines.slice(start, end === -1 ? undefined : end);
    };

    for (const row of probes) {
      const label = `| ${row.label.replace(/^[a-z]+: /, '')}${row.args ? ` (${row.args})` : ''}: `;
      const line = section(row.operation).find((l) => l.startsWith(label));
      expect(line, row.label).toBeDefined();
      for (const adapter of row.adapters) {
        const answer = `\`${show(adapter.run(row.input)).replace(/\|/g, '\\|')}\``;
        expect(line, `${row.label}: ${adapter.name}`).toContain(answer);
      }
    }
    for (const label of [
      'ellipsis-start where a color ends',
      'ellipsis-middle where a color ends',
    ]) {
      expect(lines.find((l) => l.startsWith(`| ${label}`))).toContain('**differs**');
    }
  });

  it('should hold no character a diff cannot show', () => {
    const text = render();

    expect(
      [...text.matchAll(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu)]
        .map((match) => match[0])
        .filter((char) => char !== '\n')
    ).toStrictEqual([]);
  });
});
