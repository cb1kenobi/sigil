import { validateResult, writeResult } from '../../lib/results.mjs';
import { contender, specFor, verify, verifyRefusals } from './compare.mjs';
import { frameworks, tokenizers } from './frameworks/index.mjs';
import { run } from './index.mjs';
import { scenarioNames } from './scenarios.mjs';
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

describe('the parse scenarios', () => {
  it.each(scenarioNames)('should give every framework the same values on %s', async (scenario) => {
    await expect(verify(frameworks, scenario, 'build')).resolves.toBeUndefined();
  });

  it.each(scenarioNames)(
    'should give a reused program the same values on %s, whatever it parsed before',
    async (scenario) => {
      await expect(verify(frameworks, scenario, 'prebuilt')).resolves.toBeUndefined();
    }
  );

  it.each(['flags', 'typed', 'variadic'])(
    'should give the raw tokenizers the same values on %s',
    async (scenario) => {
      await expect(verify(tokenizers, scenario, 'build')).resolves.toBeUndefined();
    }
  );

  it('should have every framework that takes typed refuse a value outside its choices', async () => {
    // a framework that accepts `--mode bogus` is doing less work, and is n/a for typed instead
    await expect(verifyRefusals(frameworks)).resolves.toStrictEqual([
      'commander',
      'sigil main()',
      'yargs',
      'clipanion',
    ]);
  });

  it('should have Commander, cac, Clipanion and parseArgs refuse an undeclared option, and the rest accept it', async () => {
    // the results' notes say so, and cac only does it because its commands carry an action
    const refused = [];
    for (const framework of frameworks) {
      const spec = framework.scenarios.flags;
      try {
        await spec.parse(spec.build({ rejecting: true }), ['--alpha', '--nope']);
      } catch {
        refused.push(framework.name);
      }
    }

    expect(refused).toStrictEqual(['commander', 'cac', 'clipanion', 'util.parseArgs']);
  });

  it('should have an error with the unknown command in it from every framework that takes errors', async () => {
    const taking = frameworks.filter((framework) => framework.scenarios.errors);
    expect(taking.map((framework) => framework.name)).toStrictEqual([
      'commander',
      'sigil main()',
      'yargs',
      'citty',
      'clipanion',
    ]);
    for (const framework of taking) {
      const error = await contender(framework, 'errors', 'build').run();
      expect(error, framework.name).toBeInstanceOf(Error);
      expect(String(/** @type {Error} */ (error).message), framework.name).toContain('bogus');
    }
  });
});

describe('the frameworks that are n/a', () => {
  it('should say why for every scenario a framework does not take', () => {
    for (const framework of frameworks) {
      for (const scenario of scenarioNames) {
        if (!framework.scenarios[scenario]) {
          const reason = framework.na?.[scenario];
          const where = `${framework.name} on ${scenario}`;
          expect(typeof reason, where).toBe('string');
          expect(reason.length, where).toBeGreaterThan(10);
        }
      }
    }
  });

  it('should not list a reason for a scenario a framework does take', () => {
    for (const framework of frameworks) {
      for (const scenario of Object.keys(framework.na ?? {})) {
        expect(framework.scenarios[scenario], `${framework.name} on ${scenario}`).toBeUndefined();
      }
    }
  });

  it('should leave only sigil without a prebuilt row, because it has no entry for one', () => {
    const without = frameworks
      .filter((framework) => !specFor(framework, 'flags', 'prebuilt'))
      .map((framework) => framework.name);

    expect(without).toStrictEqual(['sigil main()']);
  });
});

describe('the parse suite', () => {
  it('should write valid results, with sigil left out of the prebuilt one and the tokenizers out of both', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-parse-'));
    dirs.push(dir);

    const results = await run({ quick: true, only: ['flags'] });

    expect(results.map((result) => result.scenario)).toStrictEqual([
      'flags',
      'flags-prebuilt',
      'floor-flags',
    ]);
    for (const result of results) {
      expect(validateResult(result)).toStrictEqual([]);
      expect(JSON.parse(readFileSync(writeResult(result, dir), 'utf8'))).toStrictEqual(result);
    }
    const names = results.map((result) => result.competitors.map((c) => c.name));
    expect(names[0]).toStrictEqual([
      'commander',
      'sigil main()',
      'yargs',
      'cac',
      'citty',
      'clipanion',
      'util.parseArgs',
    ]);
    expect(names[1]).toStrictEqual([
      'commander',
      'yargs',
      'cac',
      'citty',
      'clipanion',
      'util.parseArgs',
    ]);
    expect(names[2]).toStrictEqual(['minimist', 'mri', 'yargs-parser']);
    expect(results[1].notes.join('\n')).toContain(
      'no public entry parses against a schema built once'
    );
    // every version was read from an installed package, and none of them is empty
    for (const result of results) {
      for (const competitor of result.competitors) {
        expect(competitor.version, competitor.name).toMatch(/^v?\d/);
      }
    }
  }, 120_000);

  it('should say construction timed the build alone, and not a parse or a handler', async () => {
    const results = await run({ quick: true, only: ['construction'] });

    expect(results.map((result) => result.scenario)).toStrictEqual(['construction']);
    const [result] = results;
    expect(validateResult(result)).toStrictEqual([]);
    expect(result.settings.mode).toBe('construction');
    expect(result.competitors.length).toBeGreaterThan(1);
    for (const competitor of result.competitors) {
      // the parse runs' notes name the parse call and the handler it reaches
      expect(competitor.notes, competitor.name).toMatch(/^timed: the wide tree's build\(\) alone/);
      expect(competitor.notes, competitor.name).not.toMatch(/handler is called|action/);
    }
  }, 120_000);
});
