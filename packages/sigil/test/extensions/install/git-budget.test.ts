import { GIT_TEST_TIMEOUT } from './helpers.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The budget a test that runs `git` is given (SIG-1214).
 *
 * `GIT_TEST_TIMEOUT` is below what the installer gives one `git` command, so that a `git` that
 * hangs fails the test before the installer's own timeout would end it. The installer's constant
 * is not exported, and exporting it for a test would put a production export in the published
 * package for this one comparison, so the number is read out of the source text -- the way
 * `test/config/readme.test.ts` reads the barrel it checks. The pattern is anchored to the
 * declaration and to its use as the spawn's `timeout`, so a renamed or unused constant fails here
 * rather than comparing against a number nothing applies.
 */
describe('the budget of a test that runs git', () => {
  const here = import.meta.dirname;
  const installer = readFileSync(join(here, '../../../src/extensions/install/git.ts'), 'utf8');

  it('should be below the time the installer gives one git command', () => {
    const declared = /^const GIT_TIMEOUT = ([\d_]+);$/m.exec(installer);

    expect(declared, 'the installer declares GIT_TIMEOUT as a number').not.toBeNull();
    expect(installer, 'the installer spawns git with it').toMatch(/^\s+timeout: GIT_TIMEOUT,$/m);

    const production = Number(declared![1]!.replaceAll('_', ''));

    expect(Number.isInteger(production)).toBe(true);
    expect(GIT_TEST_TIMEOUT).toBeLessThan(production);
  });

  it('should be defined once, by helpers.ts, and by no test file beside it', () => {
    const spelled = readdirSync(here)
      .filter((name) => name.endsWith('.ts') && name !== 'helpers.ts')
      .filter((name) => /^const \w+ = 90_000;$/m.test(readFileSync(join(here, name), 'utf8')));

    expect(spelled).toEqual([]);
  });
});

/**
 * The helpers that run `git`, by their export name. `git()` spawns it, and `repositoryIn()` and
 * `commit()` do through it. A test file that imports one of these runs a real `git`, which on a
 * stalled Windows runner took three seconds a spawn (SIG-1167), so it needs `GIT_TEST_TIMEOUT`
 * where vitest gives a test 10 s.
 */
const GIT_HELPERS = ['commit', 'git', 'repositoryIn']; // sorted: it is compared with a sorted list

/**
 * A test file that imports one of those and is not given the budget, each with why (SIG-1218).
 * A name here is a decision somebody makes: a file that imports `git()` only to hand it on, and
 * spawns nothing, would be one. Empty today, and an entry whose file no longer imports a git
 * helper fails below, so the list cannot outlive its reason.
 */
const NOT_GIVEN_THE_BUDGET: Record<string, string> = {};

/**
 * The source with its comments taken out: a block comment, and a `//` that starts a line or follows
 * a space (so the `//` of a URL in a string is left alone). A comment in an import clause would
 * otherwise hide the name after it, and a trailing one would be read as the budget.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

/**
 * The git helpers a test file's value import from `./helpers.js` names, or `'*'` for a namespace
 * import, which could reach any of them. An `import type` names no value and spawns nothing.
 */
function gitHelpersImported(source: string): string[] {
  const names: string[] = [];

  for (const [, clause] of withoutComments(source).matchAll(
    /^import\s+(?!type\b)([^;]*?)\s*from\s*'\.\/helpers\.js'/gms
  )) {
    if (clause!.includes('*')) {
      names.push('*');
      continue;
    }

    for (const part of clause!.replace(/[{}]/g, '').split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0]!;

      if (GIT_HELPERS.includes(name)) {
        names.push(name);
      }
    }
  }

  return names;
}

/**
 * Whether the file gives something `GIT_TEST_TIMEOUT` as its `timeout`: `{ timeout: GIT_TEST_TIMEOUT }`
 * on a describe or a case, on one line or several. Comments are left out, because a docblock that
 * says "give it `timeout: GIT_TEST_TIMEOUT`" is the one place a file that has not done it would
 * still write the words. It is the words and nothing more: the same property on a spawn, or in a
 * string, is taken for the budget, and a budget given positionally (`it('x', fn, GIT_TEST_TIMEOUT)`)
 * is not seen -- which fails loudly, and the fix is the object. `\s` takes the line ending
 * whichever it is, so a CRLF checkout on Windows reads the same as an LF one.
 */
function givesTheBudget(source: string): boolean {
  return /\btimeout:\s*GIT_TEST_TIMEOUT\b/.test(withoutComments(source));
}

/**
 * Whether an exported block of `helpers.ts` runs `git`: it calls a helper that does, or
 * `execFileSync()` or `spawnSync()`, or it holds a string that starts with `git` -- which is what
 * `spawn('git', ...)`, `execFile("git", ...)` and `exec(`git fetch`)` have in common, whatever API
 * a new helper reaches for. The string is looked for rather than every spawning API being named,
 * because `stubManager()` writes a stub whose source calls `spawn()` on node, and naming `spawn`
 * would read that as a git helper. What it still cannot see is a command held in a name declared
 * outside the block, `spawn(GIT, ...)` with the constant at the top of the module.
 */
function runsGit(block: string): boolean {
  return /\b(?:execFileSync|spawnSync|git|commit|repositoryIn)\(|['"`]git\b/.test(block);
}

/**
 * A test file that runs `git` through `helpers.ts` is given `GIT_TEST_TIMEOUT` (SIG-1218).
 *
 * `git.test.ts`, `scratch-removal.test.ts` and `repository-in.test.ts` each came to need a ticket
 * for the same reason, a real `git` at vitest's 10 s on a Windows runner that stalled (SIG-1167,
 * SIG-1215), and a fifth file that imports `repositoryIn()` would have been the fourth ticket.
 *
 * The check is per file and not per describe, which is the narrowest that still catches a new
 * file: a file that imports a git helper has to contain a `timeout: GIT_TEST_TIMEOUT` somewhere.
 * What it cannot see is which describe or case carries it, so a file with two blocks, one given
 * the budget and one not, passes; a check that could would have to parse where each describe ends
 * and which of its cases reach a helper, and a source pattern for that is the brittle thing
 * SIG-1215's builder declined to write. That one is for a review to catch. It reads `import`
 * statements only, so a `git` spawned by a test's own `execFileSync`, or a helper reached through a
 * dynamic `import()`, is outside it, and so is a file that gives the budget through a constant of
 * its own (the guard above refuses that for the number). So is a second module in this directory
 * that wraps a helper and is imported instead of `helpers.ts`; there is none, and only `*.test.ts`
 * files are read.
 */
describe('a test file that runs git through helpers.ts', () => {
  const here = import.meta.dirname;
  const users = readdirSync(here)
    .filter((name) => name.endsWith('.test.ts'))
    .filter((name) => gitHelpersImported(readFileSync(join(here, name), 'utf8')).length > 0);

  it('should be found, or the check below says nothing', () => {
    // git.test.ts, repository-in.test.ts, scratch-removal.test.ts and upgrade-options.test.ts, today
    expect(users.length).toBeGreaterThanOrEqual(4);
    expect(users).toContain('repository-in.test.ts');
  });

  it('should have every helper of helpers.ts that runs git on the list it is looked for by', () => {
    // a docblock is written above the `export` it is about, so left in it is read as the code before
    const helpers = readFileSync(join(here, 'helpers.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const spawning = helpers
      .split(/^export /m)
      .slice(1)
      .filter(runsGit)
      // a block whose name cannot be read is named by its first line, which fails the comparison
      .map(
        (block) =>
          /^(?:async )?function (\w+)|^const (\w+)/.exec(block)?.slice(1).find(Boolean) ??
          block.split('\n')[0]!
      )
      .sort();

    expect(spawning, 'add a helper that runs git to GIT_HELPERS above, in order').toEqual(
      GIT_HELPERS
    );
  });

  it('should be given GIT_TEST_TIMEOUT, unless it is named in NOT_GIVEN_THE_BUDGET', () => {
    const without = users.filter(
      (name) =>
        !(name in NOT_GIVEN_THE_BUDGET) && !givesTheBudget(readFileSync(join(here, name), 'utf8'))
    );

    expect(without, 'give each a `timeout: GIT_TEST_TIMEOUT` from helpers.ts').toEqual([]);
  });

  it('should have no entry in NOT_GIVEN_THE_BUDGET that has stopped being one', () => {
    for (const name of Object.keys(NOT_GIVEN_THE_BUDGET)) {
      expect(existsSync(join(here, name)), `${name} exists`).toBe(true);
      expect(users, `${name} imports a git helper`).toContain(name);
    }
  });

  describe('the reading of a source', () => {
    it('should find a git helper however the import is written', () => {
      expect(
        gitHelpersImported("import { built, git, repositoryIn } from './helpers.js';")
      ).toEqual(['git', 'repositoryIn']);
      expect(
        gitHelpersImported("import {\r\n  commit,\r\n  git as run,\r\n} from './helpers.js';")
      ).toEqual(['commit', 'git']);
      expect(gitHelpersImported("import * as helpers from './helpers.js';")).toEqual(['*']);
      expect(gitHelpersImported("import { built, sri } from './helpers.js';")).toEqual([]);
      expect(gitHelpersImported("import type { git } from './helpers.js';")).toEqual([]);
      // a comment in the clause hides nothing after it, and an import in a comment is none
      expect(
        gitHelpersImported(
          "import {\n  // the runner\n  git,\n  /* x */ sri,\n} from './helpers.js';"
        )
      ).toEqual(['git']);
      expect(gitHelpersImported("/*\nimport { git } from './helpers.js';\n*/")).toEqual([]);
    });

    it('should find the budget whatever the line ending or the layout', () => {
      for (const eol of ['\n', '\r\n']) {
        const one = `describe('x', { timeout: GIT_TEST_TIMEOUT }, () => {});${eol}`;
        const several = [
          'describe(',
          "'x',",
          '{',
          'timeout:',
          'GIT_TEST_TIMEOUT,',
          '},',
          ');',
        ].join(eol);

        expect(givesTheBudget(one)).toBe(true);
        expect(givesTheBudget(several)).toBe(true);
        expect(givesTheBudget(`it('x', { timeout: 20_000 }, () => {});${eol}`)).toBe(false);
      }
    });

    it('should take a helper for one that runs git whatever it spawns git with', () => {
      expect(
        runsGit("function fetch(at) {\n  return spawn('git', ['fetch'], { cwd: at });\n}")
      ).toBe(true);
      expect(runsGit('function f(at) {\n  return execFile("git", ["status"]);\n}')).toBe(true);
      expect(runsGit('async function f(at) {\n  await exec(`git fetch ${at}`);\n}')).toBe(true);
      expect(runsGit("const f = (at) => execSync('git status', { cwd: at });")).toBe(true);
      expect(runsGit("function f(at) {\n  return git(at, 'log');\n}")).toBe(true);
      // a spawn of something else, and a name that only starts like git, are not git
      expect(runsGit('function f() {\n  spawn(process.execPath, [script]);\n}')).toBe(false);
      expect(runsGit("function f() {\n  return 'github.com';\n}")).toBe(false);
    });

    it('should not take a comment for the budget', () => {
      expect(givesTheBudget("it('x', () => {}); // { timeout: GIT_TEST_TIMEOUT }")).toBe(false);
      expect(givesTheBudget('/*\n  { timeout: GIT_TEST_TIMEOUT }\n*/')).toBe(false);
      expect(givesTheBudget("// give it { timeout: GIT_TEST_TIMEOUT }\nit('x', () => {});")).toBe(
        false
      );
      expect(givesTheBudget("/**\n * { timeout: GIT_TEST_TIMEOUT }\n */\nit('x', () => {});")).toBe(
        false
      );
    });
  });
});
