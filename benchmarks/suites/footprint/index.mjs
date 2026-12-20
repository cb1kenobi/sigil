import { graphBytes, staticGraph } from '../../../packages/sigil/test/static-graph.ts';
import { createResult, describeMachine } from '../../lib/results.mjs';
/**
 * The footprint suite: what sigil weighs and costs to load, against the stacks it replaces.
 *
 * Each stack is installed with npm into a fresh directory from a lockfile committed beside
 * this file (sigil and the toolchain from a tarball packed from this checkout, which is
 * what a publish would ship), and the install is weighed: packed and unpacked bytes, files,
 * packages and install scripts. The time is the time a fresh node takes to import the
 * stack's entry points, taken across a spawn, beside `node -e ''` so that what any process
 * pays can be taken off.
 */
import { measureSpawn, runOnce } from '../../lib/spawn.mjs';
import {
  installStack,
  measureTree,
  mismatches,
  packPackage,
  packedBytes,
  readInstalled,
  scratchDirectory,
  sizeByPart,
} from './measure.mjs';
import { publicSubpaths, scenarios, stacks } from './stacks.mjs';
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'footprint';

const here = fileURLToPath(new URL('.', import.meta.url));
const repository = fileURLToPath(new URL('../../../', import.meta.url));
const fixture = join(here, 'import-entries.mjs');

/** What every program is run with: the setting React and Ink recommend, and harmless to the rest. */
const ENV = { NODE_ENV: 'production' };

/**
 * @typedef {object} Installed
 * @property {string} dir - The install.
 * @property {import('./measure.mjs').TreeMeasure} tree
 * @property {import('../../lib/results.mjs').Footprint} footprint
 * @property {Record<string, string>} declared - What the stack's manifest asks for, name to version.
 */

/**
 * The exact versions a stack's manifest asks for.
 *
 * @param {string | undefined} source - A directory under `stacks/`.
 * @returns {Record<string, string>}
 */
export function declaredVersions(source) {
  if (source === undefined) {
    return {};
  }
  return JSON.parse(readFileSync(join(here, 'stacks', source, 'package.json'), 'utf8'))
    .dependencies;
}

/**
 * Names the top-level packages a contender is made of, from what is installed.
 *
 * @param {Installed} installed
 * @param {string[]} names
 * @returns {string}
 */
function versionsNote(installed, names) {
  const byName = new Map(installed.tree.packages.map((p) => [p.path, p.version]));
  return names.map((name) => `${name} ${byName.get(`node_modules/${name}`) ?? '?'}`).join(', ');
}

/**
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function run({ quick = false } = {}) {
  const settings = quick
    ? { rounds: 3, runs: 2, warmup: 1, rssRuns: 1 }
    : { rounds: 10, runs: 3, warmup: 2, rssRuns: 3 };
  const machine = describeMachine();
  const startedAt = new Date().toISOString();
  const scratch = scratchDirectory();
  try {
    const tarballs = {
      sigil: await packPackage(
        join(repository, 'packages', 'sigil'),
        join(scratch.dir, 'tarballs')
      ),
      cli: await packPackage(join(repository, 'packages', 'cli'), join(scratch.dir, 'tarballs')),
      mcp: await packPackage(join(repository, 'packages', 'mcp'), join(scratch.dir, 'tarballs')),
      pty: await packPackage(join(repository, 'packages', 'pty'), join(scratch.dir, 'tarballs')),
      screenshot: await packPackage(
        join(repository, 'packages', 'screenshot'),
        join(scratch.dir, 'tarballs')
      ),
    };

    /** @type {Map<string, Installed>} */
    const installs = new Map();
    for (const stack of stacks) {
      const dir = await installStack({
        name: stack.id,
        source: stack.source === undefined ? undefined : join(here, 'stacks', stack.source),
        tarballs: (stack.tarballs ?? []).map((id) => tarballs[id].file),
        scratch: scratch.dir,
      });
      copyFileSync(fixture, join(dir, 'import-entries.mjs'));
      const tree = measureTree(dir);
      const declared = declaredVersions(stack.source);
      const problems = mismatches(dir, declared);
      const hidden = readInstalled(dir).filter((entry) => !entry.link).length;
      if (hidden !== tree.packages.length) {
        problems.push(
          `npm lists ${hidden} packages and the walk found ${tree.packages.length}: one of them is wrong`
        );
      }
      if (problems.length > 0) {
        throw new Error(
          `The ${stack.id} stack is not what it says it is:\n  ${problems.join('\n  ')}`
        );
      }
      installs.set(stack.id, {
        dir,
        tree,
        declared,
        footprint: {
          packedBytes: await packedBytes(dir),
          unpackedBytes: tree.unpackedBytes,
          codeBytes: tree.codeBytes,
          nativeBytes: tree.nativeBytes,
          packages: tree.packages.length,
          files: tree.files,
          installScripts: tree.installScripts,
        },
      });
    }

    const sigil = /** @type {Installed} */ (installs.get('sigil'));
    const sigilDir = join(sigil.dir, 'node_modules', '@ttylabs', 'sigil');
    const breakdown = sizeByPart(sigilDir)
      .map(({ part, files, bytes }) => `${part} ${bytes.toLocaleString('en-US')} B in ${files}`)
      .join('; ');

    copyFileSync(fixture, join(scratch.dir, 'import-entries.mjs'));
    const floors = [
      { name: "node -e ''", command: process.execPath, args: ['-e', ''], cwd: scratch.dir },
      {
        name: 'node (no imports)',
        command: process.execPath,
        args: ['import-entries.mjs'],
        cwd: scratch.dir,
      },
    ];

    /**
     * Times contenders and the floors in one interleaved measurement, after checking that each
     * of them runs.
     *
     * @param {{ name: string, command: string, args: string[], cwd: string }[]} commands
     */
    async function time(commands) {
      for (const spec of commands) {
        const { code, stderr } = await runOnce({ ...spec, env: ENV }, { env: ENV, stdio: 'pipe' });
        if (code !== 0) {
          throw new Error(`${spec.name} does not run: exit ${code}\n${stderr.trim().slice(-2000)}`);
        }
      }
      return measureSpawn({
        commands: commands.map((spec) => ({ ...spec, env: ENV })),
        ...settings,
      });
    }

    /** @type {import('../../lib/results.mjs').Result[]} */
    const results = [];

    for (const scenario of scenarios) {
      const commands = scenario.contenders.map((contender) => ({
        name: contender.name,
        command: process.execPath,
        args: contender.command ?? ['import-entries.mjs', ...contender.entries],
        cwd: /** @type {Installed} */ (installs.get(contender.stack)).dir,
      }));
      const measured = await time([...commands, ...floors]);
      const competitors = scenario.contenders.map((contender, index) => {
        const installed = /** @type {Installed} */ (installs.get(contender.stack));
        const made = Object.keys(installed.declared);
        const notes = [
          contender.notes,
          made.length > 1 ? `Installed: ${versionsNote(installed, made)}.` : undefined,
          contender.stack === 'sigil' ? `Tarball: ${breakdown}.` : undefined,
        ]
          .filter(Boolean)
          .join(' ');
        return {
          name: contender.name,
          package: contender.package,
          from: installed.dir,
          ...(notes === '' ? {} : { notes }),
          ...(contender.footprint === false ? {} : { footprint: installed.footprint }),
          ...measured[index],
        };
      });
      for (const [index, floor] of floors.entries()) {
        competitors.push({
          name: floor.name,
          package: 'node:process',
          ...measured[commands.length + index],
        });
      }
      results.push(
        createResult({
          suite: name,
          scenario: scenario.name,
          description: scenario.description,
          kind: 'spawn',
          settings: { ...settings, NODE_ENV: ENV.NODE_ENV },
          startedAt,
          machine,
          competitors,
          notes: scenario.notes,
        })
      );
    }

    // sigil by subpath: what an app pays for what it imports. The static figures are
    // staticGraph() over the installed copy's dist/, the function dist.test.ts sets its
    // ceilings with
    const manifest = JSON.parse(readFileSync(join(sigilDir, 'package.json'), 'utf8'));
    const dist = join(sigilDir, 'dist');
    const subpaths = publicSubpaths(manifest.exports);
    const subpathCommands = subpaths.map((subpath) => ({
      name: subpath === '.' ? '@ttylabs/sigil' : `@ttylabs/sigil${subpath.slice(1)}`,
      command: process.execPath,
      args: [
        'import-entries.mjs',
        subpath === '.' ? '@ttylabs/sigil' : `@ttylabs/sigil${subpath.slice(1)}`,
      ],
      cwd: sigil.dir,
    }));
    const measuredSubpaths = await time([...subpathCommands, ...floors]);
    const competitors = subpaths.map((subpath, index) => {
      const entry = manifest.exports[subpath].default.replace(/^\.\/dist\//, '');
      const graph = staticGraph(entry, dist);
      return {
        name: subpathCommands[index].name,
        package: '@ttylabs/sigil',
        from: sigil.dir,
        footprint: { modules: graph.size, staticBytes: graphBytes(graph, dist) },
        ...measuredSubpaths[index],
      };
    });
    for (const [index, floor] of floors.entries()) {
      competitors.push({
        name: floor.name,
        package: 'node:process',
        ...measuredSubpaths[subpathCommands.length + index],
      });
    }
    results.push(
      createResult({
        suite: name,
        scenario: 'sigil-subpaths',
        description:
          'What importing each public subpath of @ttylabs/sigil costs, in the bundles a static import loads and in time.',
        kind: 'spawn',
        settings: { ...settings, NODE_ENV: ENV.NODE_ENV },
        startedAt,
        machine,
        competitors,
        notes: [
          'modules and staticBytes are the bundles a static import of the entry reaches, read off the installed dist/ by staticGraph() from packages/sigil/test/static-graph.ts. An import() inside one is not on that graph, so they are what loading the entry costs and not what calling it will.',
          'The ninety-nine per-component subpaths (`./components/<name>`) and `./internal/*` are left out: an app imports a component one at a time and `./components` is all of them.',
        ],
      })
    );
    return results;
  } finally {
    scratch.remove();
  }
}
