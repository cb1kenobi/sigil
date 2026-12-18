import { validateResult, writeResult } from '../../lib/results.mjs';
import { run } from './index.mjs';
import { argv, normalize, runParseArgs, runSigil, shortArgv, verify } from './scenario.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const sigil = JSON.parse(
  readFileSync(new URL('../../../packages/sigil/package.json', import.meta.url), 'utf8')
);

describe('the smoke scenario', () => {
  it.each([
    ['long flags', argv],
    ['a short flag', shortArgv],
  ])('should parse %s to the same three values on both sides', async (_, args) => {
    const expected = { verbose: true, port: '8080', name: 'widget' };

    expect(normalize(runParseArgs(args))).toStrictEqual(expected);
    expect(normalize(await runSigil(args))).toStrictEqual(expected);
  });

  it('should agree on an argv that names no flag at all', async () => {
    // sigil reports an unused flag as false and parseArgs leaves it out, which
    // is the difference normalize() exists to absorb and nothing else
    const absent = { verbose: false, port: undefined, name: undefined };

    expect(normalize(runParseArgs([]))).toStrictEqual(absent);
    expect(normalize(await runSigil([]))).toStrictEqual(absent);
  });

  it('should hold the check the bench runs before it times anything', async () => {
    await expect(verify()).resolves.toBeUndefined();
  });
});

describe('the smoke suite', () => {
  it('should produce results that are valid, versioned and written to disk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-smoke-'));
    dirs.push(dir);

    const results = await run({ quick: true });

    expect(results).toHaveLength(1);
    const [result] = results;
    expect(validateResult(result)).toStrictEqual([]);
    expect(result.competitors.map((c) => [c.name, c.package, c.version])).toStrictEqual([
      ['util.parseArgs', 'node:util', process.version],
      ['sigil main()', '@ttylabs/sigil', sigil.version],
    ]);
    expect(JSON.parse(readFileSync(writeResult(result, dir), 'utf8'))).toStrictEqual(result);
  });
});
