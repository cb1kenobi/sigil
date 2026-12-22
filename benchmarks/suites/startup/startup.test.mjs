import { validateResult } from '../../lib/results.mjs';
import { runOnce } from '../../lib/spawn.mjs';
import { run as runSuite } from './index.mjs';
import { appEnv, check, checkEveryLeaf, commandFor, loadedModules, setupRun } from './setup.mjs';
import { STANDIN_BYTES, standinSource } from './standin.mjs';
import { buildTree, groups, isLeaf, leaves } from './tree.mjs';
import { FLOOR, VARIANTS } from './variants.mjs';
import { cac } from 'cac';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('the command tree', () => {
  const tree = buildTree();

  it('should have sixty commands that run, in three levels', () => {
    const all = leaves(tree);

    expect(all).toHaveLength(60);
    expect(new Set(all.map((leaf) => leaf.path.length))).toStrictEqual(new Set([3]));
    expect(groups(tree)).toHaveLength(1 + 4 + 20);
    expect(new Set(all.map((leaf) => leaf.id)).size).toBe(60);
  });

  it("should name no route `index`, which is the name of a directory's own command", () => {
    // a group called index was in this tree once and the three sigil apps came out with 57
    // commands where the others had 60; since SIG-1284 a routed tree refuses one, so the
    // three would not start at all
    const names = [...groups(tree), ...leaves(tree)].map((node) => node.name);

    expect(names.filter((name) => name === 'index')).toStrictEqual([]);
  });

  it('should name its children once in each group', () => {
    for (const group of groups(tree)) {
      const names = group.children.map((child) => child.name);
      expect(new Set(names).size, group.path.join(' ')).toBe(names.length);
      expect(
        group.children.every((child) => isLeaf(child)) || group.children.every((c) => !isLeaf(c))
      ).toBe(true);
    }
  });
});

describe('a stand-in', () => {
  it('should be about the size it is generated to, and the same every time', () => {
    const source = standinSource('07');

    expect(source.length).toBeGreaterThanOrEqual(STANDIN_BYTES);
    expect(source.length).toBeLessThan(STANDIN_BYTES * 1.05);
    expect(standinSource('07')).toBe(source);
  });

  it('should differ between commands, and carry the id a trace counts', () => {
    expect(standinSource('08')).not.toBe(standinSource('07'));
    expect(standinSource('07')).toContain("'standin-07'");
  });
});

describe('what the suite says it cannot do', () => {
  it('should be right that cac cannot declare a command three words deep', () => {
    // the claim in the result's notes. cac matches the first word of the command line against
    // a command's name, so `db migrate create` is not the command of that name
    const cli = cac('bench-app');
    let ran = false;
    cli.command('db migrate create', 'Create').action(() => {
      ran = true;
    });
    cli.command('db', 'Db');

    cli.parse(['node', 'bench-app', 'db', 'migrate', 'create']);

    expect(ran).toBe(false);
    expect(cli.matchedCommandName).toBe('db');
  });
});

describe('the apps', () => {
  /** @type {Awaited<ReturnType<typeof setupRun>>} */
  let session;
  beforeAll(async () => {
    session = await setupRun();
  }, 120_000);
  afterAll(() => {
    session?.cleanup();
  });

  /** Every file under a directory, relative. */
  function files(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() && entry.name !== 'node_modules' ? files(path) : [path];
    });
  }

  it('should be plain JavaScript, everywhere a fixture is spawned from', () => {
    for (const variant of VARIANTS) {
      const names = files(join(session.root, variant.id));
      expect(
        names.filter((name) => /\.(?:ts|mts|cts|tsx)$/.test(name)),
        variant.id
      ).toStrictEqual([]);
      expect(names.length, variant.id).toBeGreaterThan(60);
    }
  });

  it('should give every command its own stand-in, in every app', () => {
    for (const variant of VARIANTS.filter((v) => v.id !== 'sigil-build')) {
      for (const leaf of leaves(session.tree)) {
        const source = readFileSync(
          join(session.root, variant.id, 'commands', ...leaf.path) + '.js',
          'utf8'
        );
        expect(source, `${variant.id} ${leaf.path.join(' ')}`).toContain(`standin-${leaf.id}.js`);
      }
    }
  });

  it('should do the same work in every app, on every scenario', async () => {
    await expect(check(session)).resolves.toStrictEqual([]);
  }, 120_000);

  it.each(VARIANTS.map((variant) => [variant.name, variant]))(
    'should load the command modules that %s says it does',
    async (_, variant) => {
      /** @type {Record<string, number>} */
      const loaded = {};
      for (const scenario of session.scenarios) {
        loaded[scenario.id] = await loadedModules(variant, session, scenario);
      }

      if (variant.loads === 'eager') {
        // every module is read whatever was asked, `--version` included
        expect(loaded).toStrictEqual({
          version: 60,
          'help-root': 60,
          'help-leaf': 60,
          'run-leaf': 60,
          'unknown-command': 60,
        });
      } else {
        // only the command that runs, and at most the one a --help describes
        expect(loaded.version).toBe(0);
        expect(loaded['help-root']).toBe(0);
        expect(loaded['unknown-command']).toBe(0);
        expect(loaded['help-leaf']).toBeLessThanOrEqual(1);
        expect(loaded['run-leaf']).toBe(1);
      }
    },
    60_000
  );

  it('should run every app with the user directories pointing at the run', async () => {
    const env = appEnv(session.home);

    for (const key of [
      'HOME',
      'USERPROFILE',
      'XDG_CACHE_HOME',
      'XDG_CONFIG_HOME',
      'XDG_DATA_HOME',
    ]) {
      expect(env[key], key).toContain(session.home);
    }
    // and a child sees it: what node says its home is, is what was handed over
    const child = await runOnce(
      {
        name: 'home',
        command: process.execPath,
        args: ['-p', 'require("node:os").homedir()'],
        env,
      },
      { stdio: 'pipe' }
    );
    expect(child.stdout.trim()).toBe(session.home);
    expect(commandFor(VARIANTS[0], session, []).cwd).toBe(session.home);
    expect(commandFor(FLOOR, session, []).args).toStrictEqual(['-e', '']);
  });

  it('should run every one of the sixty commands in every app', async () => {
    await expect(checkEveryLeaf(session)).resolves.toStrictEqual([]);
  }, 180_000);

  it('should be refused by the check when an app prints something else', async () => {
    // the check is only worth its name if it fails: change what one leaf prints and it must say which
    const leaf = session.leaf;
    const file = join(session.root, 'commander-lazy', 'commands', ...leaf.path) + '.js';
    writeFileSync(file, readFileSync(file, 'utf8').replace(/ran [a-z ]+/, 'ran nothing'));

    const problems = await check(session);

    expect(problems.some((line) => line.startsWith('run-leaf / commander (lazy import)'))).toBe(
      true
    );
    expect(problems.every((line) => line.includes('commander (lazy import)'))).toBe(true);
  }, 120_000);
});

describe('the suite', () => {
  // 400 s: the slowest of 44 CI runs was 130 s, and the timeout is three times that (SIG-1331)
  it('should produce a valid result for each scenario, with the floor first', async () => {
    const results = await runSuite({ quick: true });

    expect(results.map((result) => result.scenario)).toStrictEqual([
      'version',
      'help-root',
      'help-leaf',
      'run-leaf',
      'unknown-command',
    ]);
    for (const result of results) {
      expect(validateResult(result)).toStrictEqual([]);
      expect(result.kind).toBe('spawn');
      expect(result.competitors.map((c) => c.name)).toStrictEqual([
        FLOOR.name,
        ...VARIANTS.map((variant) => variant.name),
      ]);
      expect(result.competitors.every((c) => c.timing.n > 0 && c.rss)).toBe(true);
      expect(result.notes?.some((note) => note.startsWith('cac is not measured'))).toBe(true);
    }
  }, 400_000);
});
