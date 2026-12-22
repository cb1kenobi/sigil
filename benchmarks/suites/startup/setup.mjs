import { runOnce } from '../../lib/spawn.mjs';
/**
 * One run's apps: written, built, and turned into commands for the harness.
 *
 * A run owns a directory under `apps/` (so that a competitor's name resolves to
 * the pinned install) and a home directory under the system's temp one. Every
 * spawned app and both toolchains see that home as the user's, so none of them
 * can read or write the real caches and configs: an app that kept state between
 * runs would otherwise be measured against whatever the last user left behind.
 */
import { APPS_DIR, isolatedEnv, prepare, writeApps } from './generate.mjs';
import { scenarios } from './scenarios.mjs';
import { buildTree, leaves, ranLine } from './tree.mjs';
import { FLOOR, VARIANTS } from './variants.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const trace = pathToFileURL(fileURLToPath(new URL('./trace-modules.mjs', import.meta.url))).href;

/**
 * @typedef {object} Run
 * @property {import('./tree.mjs').Group} tree
 * @property {import('./tree.mjs').Leaf} leaf
 * @property {import('./scenarios.mjs').Scenario[]} scenarios
 * @property {string} root - Where the apps are.
 * @property {string} home - The user directory every command sees.
 * @property {() => void} cleanup
 */

/**
 * Writes and builds every app.
 *
 * @returns {Promise<Run>}
 */
export async function setupRun() {
  const tree = buildTree();
  const leaf = leaves(tree)[0];
  const home = mkdtempSync(join(tmpdir(), 'sigil-bench-startup-'));
  mkdirSync(APPS_DIR, { recursive: true });
  const root = mkdtempSync(join(APPS_DIR, 'run-'));
  const run = {
    tree,
    leaf,
    scenarios: scenarios(tree, leaf),
    root,
    home,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    },
  };
  try {
    writeApps(tree, root);
    await prepare(root, home);
  } catch (err) {
    run.cleanup();
    throw err;
  }
  return run;
}

/**
 * The environment every spawned app has: the isolated home, and no colour, since a
 * framework that writes SGR codes to a pipe is writing bytes the others do not.
 *
 * @param {string} home
 */
export function appEnv(home) {
  return { ...isolatedEnv(home), NO_COLOR: '1', FORCE_COLOR: undefined };
}

/**
 * A command for the harness.
 *
 * @param {import('./variants.mjs').Variant | typeof FLOOR} variant
 * @param {Run} run
 * @param {string[]} argv
 * @param {number} [expectExit]
 * @returns {import('../../lib/spawn.mjs').SpawnCommand}
 */
export function commandFor(variant, run, argv, expectExit = 0) {
  const env = appEnv(run.home);
  if (!('entry' in variant)) {
    return {
      name: variant.name,
      command: process.execPath,
      args: ['-e', ''],
      cwd: run.home,
      env,
      expectExit: 0,
    };
  }
  return {
    name: variant.name,
    command: process.execPath,
    args: [join(run.root, variant.id, variant.entry), ...argv],
    cwd: run.home,
    env,
    expectExit,
  };
}

/** Every command a scenario times: the floor first, then the variants. */
export function commandsFor(run, scenario) {
  return [
    commandFor(FLOOR, run, []),
    ...VARIANTS.map((variant) =>
      commandFor(variant, run, scenario.argv, scenario.exitFor(variant))
    ),
  ];
}

/**
 * Runs every variant through every scenario once, with its output kept, and
 * returns what is wrong. Nothing is timed.
 *
 * @param {Run} run
 * @returns {Promise<string[]>} One line per problem; empty when every app did the work.
 */
export async function check(run) {
  const found = [];
  for (const scenario of run.scenarios) {
    for (const variant of VARIANTS) {
      const spec = commandFor(variant, run, scenario.argv, scenario.exitFor(variant));
      const out = await runOnce(spec, { stdio: 'pipe' });
      const wanted = scenario.exitFor(variant);
      const problems = scenario.problems(out, variant);
      if (out.code !== wanted) {
        problems.unshift(`exited ${out.code ?? out.signal}, not ${wanted}`);
      }
      for (const problem of problems) {
        found.push(`${scenario.id} / ${variant.name}: ${problem}`);
      }
    }
  }
  return found;
}

/** Throws unless every variant does the same work. */
export async function verify(run) {
  const problems = [...(await check(run)), ...(await checkEveryLeaf(run))];
  if (problems.length > 0) {
    throw new Error(`The apps do not do the same work:\n  ${problems.join('\n  ')}`);
  }
}

/**
 * How many of the stand-in modules a run read, from a run that is not timed.
 *
 * @param {import('./variants.mjs').Variant} variant
 * @param {Run} run
 * @param {import('./scenarios.mjs').Scenario} scenario
 * @returns {Promise<number>}
 */
export async function loadedModules(variant, run, scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-trace-'));
  const file = join(dir, 'trace');
  try {
    const spec = commandFor(variant, run, scenario.argv, scenario.exitFor(variant));
    const env = { ...spec.env, SIGIL_BENCH_TRACE_FILE: file, NODE_OPTIONS: `--import=${trace}` };
    const out = await runOnce({ ...spec, env });
    if (out.code !== spec.expectExit) {
      throw new Error(`${variant.name} exited ${out.code} on a trace run`);
    }
    let ids = '';
    try {
      ids = readFileSync(file, 'utf8');
    } catch {
      // nothing was loaded that held a stand-in
    }
    return new Set(ids.split('\n').filter(Boolean)).size;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Runs **every** leaf in every variant once, which is what says all of them have sixty
 * commands. The scenarios use one leaf, so an app that dropped another would be timed
 * against competitors doing more work and nothing else would notice. A routed sigil
 * tree used to drop a group called `index` that way, silently; since SIG-1284 it refuses
 * one instead, and this is for whatever drops a command next.
 *
 * @param {Run} run
 * @returns {Promise<string[]>} One line per problem; empty when every leaf ran everywhere.
 */
export async function checkEveryLeaf(run) {
  const scenario = run.scenarios.find((s) => s.id === 'run-leaf');
  if (!scenario) {
    throw new Error('There is no run-leaf scenario');
  }
  const flags = scenario.argv.slice(run.leaf.path.length);
  const jobs = [];
  for (const variant of VARIANTS) {
    for (const leaf of leaves(run.tree)) {
      jobs.push({ variant, leaf });
    }
  }
  const found = [];
  const width = 8;
  for (let i = 0; i < jobs.length; i += width) {
    await Promise.all(
      jobs.slice(i, i + width).map(async ({ variant, leaf }) => {
        const spec = commandFor(variant, run, [...leaf.path, ...flags]);
        const out = await runOnce(spec, { stdio: 'pipe' });
        if (out.code !== 0 || out.stdout.trim() !== ranLine(leaf) || out.stderr.trim() !== '') {
          found.push(
            `${variant.name} / ${leaf.path.join(' ')}: exited ${out.code}, stdout ${JSON.stringify(out.stdout)}, stderr ${JSON.stringify(out.stderr.trim().slice(0, 200))}`
          );
        }
      })
    );
  }
  return found;
}
