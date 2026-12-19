import { validateResult, writeResult } from '../../lib/results.mjs';
import { runOnce } from '../../lib/spawn.mjs';
import { GROUPS, fixture } from './import-cost.mjs';
import { run } from './index.mjs';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/** @type {string[]} */
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const sigil = JSON.parse(
  readFileSync(new URL('../../../packages/sigil/package.json', import.meta.url), 'utf8')
);

describe('the import fixtures', () => {
  const names = [
    ...new Set(GROUPS.flatMap((group) => group.entries.map((entry) => entry.fixture))),
  ];

  it.each(names)('should import %s and exit 0 with nothing on stderr', async (name) => {
    const file = fixture(name);

    expect(existsSync(file)).toBe(true);
    const ran = await runOnce({ command: process.execPath, args: [file] }, { stdio: 'pipe' });
    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
  });

  it('should hold an empty floor in every group, so a reader can subtract node itself', () => {
    for (const group of GROUPS) {
      expect(group.entries[0].fixture, group.scenario).toBe('empty');
    }
  });

  it('should fail the run when a fixture cannot import what it names', async () => {
    const ran = await runOnce(
      {
        command: process.execPath,
        args: ['--input-type=module', '-e', "import 'not-installed-here'"],
      },
      { stdio: 'pipe' }
    );

    expect(ran.code).not.toBe(0);
  });
});

describe('the components suite', () => {
  it(
    'should produce eighteen valid results, each written to disk, and no other',
    { timeout: 300_000 },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-components-'));
      dirs.push(dir);

      const before = { force: process.env.FORCE_COLOR, no: process.env.NO_COLOR };

      const results = await run({ quick: true });

      // colour is forced on while anything draws and is not left that way
      expect({ force: process.env.FORCE_COLOR, no: process.env.NO_COLOR }).toStrictEqual(before);
      expect(results.map((result) => result.scenario)).toStrictEqual([
        'table-ascii',
        'table-cjk',
        'spinner-tty',
        'spinner-pipe',
        'progress-tty',
        'progress-pipe',
        ...['text', 'confirm', 'select', 'multiselect'].flatMap((kind) => [
          `prompt-${kind}-first-frame`,
          `prompt-${kind}-answer`,
        ]),
        'import-spinner',
        'import-progress',
        'import-table',
        'import-prompts',
      ]);
      for (const result of results) {
        expect(validateResult(result), result.scenario).toStrictEqual([]);
        expect(result.suite).toBe('components');
        const file = writeResult(result, dir);
        expect(JSON.parse(readFileSync(file, 'utf8'))).toStrictEqual(result);
        const sigils = result.competitors.filter((c) => c.package === '@ttylabs/sigil');
        expect(sigils, result.scenario).toHaveLength(1);
        expect(sigils[0].version).toBe(sigil.version);
      }
    }
  );
});
