import { REPOSITORY } from './build-check.mjs';
import { formatJson, formatValue } from './format.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('formatJson', () => {
  it('should put short arrays on one line, which JSON.stringify does not', () => {
    const value = { load: { before: [1, 2, 3] }, names: ['a', 'b'] };

    expect(JSON.stringify(value, null, 2)).toContain('[\n');
    expect(formatValue(value)).toContain('"before": [1, 2, 3]');
  });

  it('should leave a text it was given as it found it when it is already formatted', () => {
    const once = formatValue({ a: [1, 2], b: { c: 'd' } });

    expect(formatJson(once)).toBe(once);
  });

  it('should say what oxfmt said when the text is not JSON', () => {
    expect(() => formatJson('{ "a": ')).toThrow(/oxfmt exited/);
  });

  it('should leave nothing for the repository formatter to change in what it writes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bench-format-'));
    try {
      const file = join(dir, 'x.json');
      writeFileSync(
        file,
        formatValue({ short: [1, 2, 3], nested: { deep: [{ a: 1 }, { b: 2 }] } })
      );
      // the checker's own answer, with the repository's configuration, on a file it would be shown
      const check = spawnSync(
        process.execPath,
        [
          join(REPOSITORY, 'node_modules', 'oxfmt', 'bin', 'oxfmt'),
          '--config',
          join(REPOSITORY, '.oxfmtrc.json'),
          '--check',
          file,
        ],
        { encoding: 'utf8' }
      );

      expect(check.stdout + check.stderr).toContain('All matched files use the correct format');
      expect(check.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
