import { standinSource } from './standin.mjs';
/**
 * Writes every framework's version of the app from the one tree in `tree.mjs`.
 *
 * The apps are not committed: sixty commands in each of a dozen shapes is
 * about 1,700 files that nobody reviews and that would drift from the
 * description the day it changed. They are written at bench time into
 * `apps/<run>/<variant>/` (ignored by git) beside the suite, which is inside
 * `benchmarks/`, so a bare `import 'commander'` in a generated file resolves to
 * the install the suite pinned. Everything written is plain JavaScript: type
 * stripping is a startup cost, and a `.ts` fixture on one side would skew it.
 *
 * Each app is written the way its framework's own README writes one. Where a
 * framework documents a way to defer work (citty's lazy `subCommands` entry,
 * oclif's manifest), or where there is a common hand-written one that its README
 * does not show (a dynamic `import()` in a Commander action or a yargs handler),
 * there is a second app that uses it, labelled. `variants.mjs` says which is
 * which.
 *
 * A renderer returns a `Map` of path to text and does nothing else, so a test
 * can read every file without running anything; `prepare()` is the part that
 * runs a toolchain (`sigil build`, `oclif manifest`).
 */
import { APP, LEAF_OPTIONS, groups, isLeaf, leaves, ranLine } from './tree.mjs';
import { execFile } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Where generated apps go. Ignored by git. */
export const APPS_DIR = fileURLToPath(new URL('./apps/', import.meta.url));

const benchmarksDir = fileURLToPath(new URL('../../', import.meta.url));

/** A JavaScript string literal. */
const q = (text) => JSON.stringify(text);
/** `db migrate up` as a class name. */
const pascal = (path) => path.map((p) => p[0].toUpperCase() + p.slice(1)).join('');
/** The import a leaf makes of its stand-in; every command module is three directories down. */
const standinImport = (leaf) => `import { work } from '../../../lib/standin-${leaf.id}.js';`;
/** What a command does when it runs, the same lines in every framework. */
const doWork = (leaf, indent) =>
  `${indent}work();\n${indent}process.stdout.write(${q(`${ranLine(leaf)}\n`)});`;
const { flag, value } = LEAF_OPTIONS;
const flagFormat = `-${flag.short}, --${flag.long}`;

/** The stand-ins every app has, under `prefix`. */
function common(tree, files = new Map(), prefix = '') {
  for (const leaf of leaves(tree)) {
    files.set(`${prefix}lib/standin-${leaf.id}.js`, standinSource(leaf.id));
  }
  return files;
}

/** The text of a `package.json`. */
function manifestOf(extra = {}) {
  return `${JSON.stringify(
    { name: APP.name, version: APP.version, description: APP.desc, type: 'module', ...extra },
    null,
    2
  )}\n`;
}

// --- sigil -----------------------------------------------------------------

const sigilLeaf = (leaf) => `${standinImport(leaf)}

export default {
  desc: ${q(leaf.desc)},
  options: {
    ${q(flagFormat)}: ${q(flag.desc)},
    ${q(`--${value.long} [${value.value}]`)}: ${q(value.desc)},
  },
  run() {
${doWork(leaf, '    ')}
  },
};
`;

/**
 * sigil, with a routed `commands/` directory: a file is a command, a directory
 * is a command with subcommands, and a group's `index.js` is its own description.
 *
 * @param {import('./tree.mjs').Group} tree
 * @param {object} options
 * @param {string} options.prefix - Where the commands and lib sit under the app.
 * @param {boolean} options.json - Describe the routes in `commands.json` files
 *   instead of an `index.js` per group.
 */
function sigilCommands(tree, files, { prefix, json }) {
  const describe = (group) => {
    if (json) {
      const entries = Object.fromEntries(
        group.children.map((child) => [child.name, { desc: child.desc }])
      );
      files.set(
        `${prefix}commands/${group.path.join('/')}${group.path.length > 0 ? '/' : ''}commands.json`,
        `${JSON.stringify(entries, null, 2)}\n`
      );
    } else if (group.path.length > 0) {
      files.set(
        `${prefix}commands/${group.path.join('/')}/index.js`,
        `export default { desc: ${q(group.desc)} };\n`
      );
    }
  };
  for (const group of groups(tree)) {
    describe(group);
  }
  for (const leaf of leaves(tree)) {
    files.set(`${prefix}commands/${leaf.path.join('/')}.js`, sigilLeaf(leaf));
  }
}

/**
 * The schema. From source it names its version the documented way, a function that reads
 * `package.json` and is called only for `--version`; `sigil build` reads the version
 * itself and adds the flag, so the built app's schema says none (`versionPath` is null).
 */
const sigilSchema = (versionPath) => `${
  versionPath
    ? "import { readFileSync } from 'node:fs';\n\nconst manifest = new URL(" +
      q(versionPath) +
      ', import.meta.url);\n\n'
    : ''
}export default {
  name: ${q(APP.name)},
  desc: ${q(APP.desc)},
${
  versionPath ? "  version: () => JSON.parse(readFileSync(manifest, 'utf8')).version,\n" : ''
}  baseDir: import.meta.dirname,
  commands: './commands',
};
`;

/** sigil from source: `main.js` imports the schema and calls `main()`. */
export function renderSigilSource(tree, { json }) {
  const files = common(tree);
  files.set('package.json', manifestOf());
  files.set(
    'main.js',
    `import { main } from '@ttylabs/sigil';\nimport schema from './schema.js';\n\nawait main({ schema });\n`
  );
  files.set('schema.js', sigilSchema('./package.json'));
  sigilCommands(tree, files, { prefix: '', json });
  return files;
}

/** The source `sigil build` reads: the entry is `src/index.js`, and the executable is `dist/<name>.mjs`. */
export function renderSigilBuild(tree) {
  const files = common(tree, new Map(), 'src/');
  files.set(
    'package.json',
    manifestOf({
      bin: { [APP.name]: `./dist/${APP.name}.mjs` },
      dependencies: { '@ttylabs/sigil': '*' },
    })
  );
  files.set('src/index.js', sigilSchema(null));
  sigilCommands(tree, files, { prefix: 'src/', json: false });
  return files;
}

// --- commander -------------------------------------------------------------

/**
 * Commander, eager: every command is a module that registers itself, and the
 * entry imports all sixty before it parses, which is how most apps are written.
 */
export function renderCommanderEager(tree) {
  const files = common(tree);
  files.set('package.json', manifestOf());
  for (const leaf of leaves(tree)) {
    files.set(
      `commands/${leaf.path.join('/')}.js`,
      `${standinImport(leaf)}

export function register(parent) {
  parent
    .command(${q(leaf.name)})
    .description(${q(leaf.desc)})
    .option(${q(flagFormat)}, ${q(flag.desc)})
    .option(${q(`--${value.long} <${value.value}>`)}, ${q(value.desc)})
    .action(() => {
${doWork(leaf, '      ')}
    });
}
`
    );
  }
  const imports = [];
  const body = [];
  let n = 0;
  const walk = (group, parent) => {
    for (const child of group.children) {
      if (isLeaf(child)) {
        const alias = `register${child.id}`;
        imports.push(
          `import { register as ${alias} } from './commands/${child.path.join('/')}.js';`
        );
        body.push(`${alias}(${parent});`);
      } else {
        const variable = `group${n++}`;
        body.push(
          `const ${variable} = ${parent}.command(${q(child.name)}).description(${q(child.desc)});`
        );
        walk(child, variable);
      }
    }
  };
  walk(tree, 'program');
  files.set(
    'index.js',
    `import { Command } from 'commander';
${imports.join('\n')}

const program = new Command();
program.name(${q(APP.name)}).description(${q(APP.desc)}).version(${q(APP.version)});

${body.join('\n')}

program.parse();
`
  );
  return files;
}

/**
 * Commander, lazy: the tree is declared in the entry and an action imports its
 * module when that command is the one that runs.
 */
export function renderCommanderLazy(tree) {
  const files = common(tree);
  files.set('package.json', manifestOf());
  const body = [];
  let n = 0;
  const walk = (group, parent) => {
    for (const child of group.children) {
      if (isLeaf(child)) {
        body.push(`${parent}
  .command(${q(child.name)})
  .description(${q(child.desc)})
  .option(${q(flagFormat)}, ${q(flag.desc)})
  .option(${q(`--${value.long} <${value.value}>`)}, ${q(value.desc)})
  .action(async () => {
    const { run } = await import('./commands/${child.path.join('/')}.js');
    run();
  });`);
        files.set(
          `commands/${child.path.join('/')}.js`,
          `${standinImport(child)}

export function run() {
${doWork(child, '  ')}
}
`
        );
      } else {
        const variable = `group${n++}`;
        body.push(
          `const ${variable} = ${parent}.command(${q(child.name)}).description(${q(child.desc)});`
        );
        walk(child, variable);
      }
    }
  };
  walk(tree, 'program');
  files.set(
    'index.js',
    `import { Command } from 'commander';

const program = new Command();
program.name(${q(APP.name)}).description(${q(APP.desc)}).version(${q(APP.version)});

${body.join('\n')}

await program.parseAsync();
`
  );
  return files;
}

// --- yargs -----------------------------------------------------------------

const yargsOptions = `{
      ${flag.long}: { alias: ${q(flag.short)}, type: 'boolean', describe: ${q(flag.desc)} },
      ${value.long}: { type: 'string', describe: ${q(value.desc)} },
    }`;

/**
 * yargs, eager: each command is a module (`command`, `describe`, `builder`,
 * `handler`) and a group's builder registers the modules under it, all of them
 * imported up front.
 */
export function renderYargsEager(tree) {
  const files = common(tree);
  files.set('package.json', manifestOf());
  for (const leaf of leaves(tree)) {
    files.set(
      `commands/${leaf.path.join('/')}.js`,
      `${standinImport(leaf)}

export default {
  command: ${q(leaf.name)},
  describe: ${q(leaf.desc)},
  builder: (yargs) => yargs.options(${yargsOptions}),
  handler() {
${doWork(leaf, '    ')}
  },
};
`
    );
  }
  for (const group of groups(tree).filter((g) => g.path.length > 0)) {
    const imports = group.children.map((child) =>
      isLeaf(child)
        ? `import ${child.name}Command from './${child.name}.js';`
        : `import ${child.name}Command from './${child.name}/index.js';`
    );
    files.set(
      `commands/${group.path.join('/')}/index.js`,
      `${imports.join('\n')}

export default {
  command: ${q(group.name)},
  describe: ${q(group.desc)},
  builder: (yargs) =>
    yargs
${group.children.map((child) => `      .command(${child.name}Command)`).join('\n')}
      .demandCommand(1),
  handler() {},
};
`
    );
  }
  const top = tree.children;
  files.set(
    'index.js',
    `import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
${top.map((g) => `import ${g.name}Command from './commands/${g.name}/index.js';`).join('\n')}

await yargs(hideBin(process.argv))
  .scriptName(${q(APP.name)})
  .version(${q(APP.version)})
${top.map((g) => `  .command(${g.name}Command)`).join('\n')}
  .demandCommand(1)
  .strict()
  .parseAsync();
`
  );
  return files;
}

/**
 * yargs, lazy: the tree is declared in the entry, a group's builder is only
 * called when it matches, and a handler imports its module when it runs.
 */
export function renderYargsLazy(tree) {
  const files = common(tree);
  files.set('package.json', manifestOf());
  const render = (group, indent) =>
    group.children
      .map((child) => {
        if (isLeaf(child)) {
          files.set(
            `commands/${child.path.join('/')}.js`,
            `${standinImport(child)}

export function run() {
${doWork(child, '  ')}
}
`
          );
          return `${indent}.command(${q(child.name)}, ${q(child.desc)}, (yargs) => yargs.options(${yargsOptions}), async () => {
${indent}  const { run } = await import('./commands/${child.path.join('/')}.js');
${indent}  run();
${indent}})`;
        }
        return `${indent}.command(${q(child.name)}, ${q(child.desc)}, (yargs) =>
${indent}  yargs
${render(child, `${indent}    `)}
${indent}    .demandCommand(1)
${indent})`;
      })
      .join('\n');
  files.set(
    'index.js',
    `import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

await yargs(hideBin(process.argv))
  .scriptName(${q(APP.name)})
  .version(${q(APP.version)})
${render(tree, '  ')}
  .demandCommand(1)
  .strict()
  .parseAsync();
`
  );
  return files;
}

// --- citty -----------------------------------------------------------------

const cittyMeta = (node) => `meta: { name: ${q(node.name)}, description: ${q(node.desc)} }`;

function cittyFiles(tree, { lazy }) {
  const files = common(tree);
  files.set('package.json', manifestOf());
  for (const leaf of leaves(tree)) {
    files.set(
      `commands/${leaf.path.join('/')}.js`,
      `import { defineCommand } from 'citty';
${standinImport(leaf)}

export default defineCommand({
  ${cittyMeta(leaf)},
  args: {
    ${flag.long}: { type: 'boolean', alias: ${q(flag.short)}, description: ${q(flag.desc)} },
    ${value.long}: { type: 'string', description: ${q(value.desc)} },
  },
  run() {
${doWork(leaf, '    ')}
  },
});
`
    );
  }
  const subCommands = (group, from) =>
    group.children
      .map((child) => {
        const path = isLeaf(child) ? `${from}${child.name}.js` : `${from}${child.name}/index.js`;
        return lazy
          ? `    ${q(child.name)}: () => import(${q(path)}).then((m) => m.default),`
          : `    ${q(child.name)}: ${child.name}Command,`;
      })
      .join('\n');
  const staticImports = (group, from) =>
    lazy
      ? ''
      : `${group.children
          .map((child) =>
            isLeaf(child)
              ? `import ${child.name}Command from ${q(`${from}${child.name}.js`)};`
              : `import ${child.name}Command from ${q(`${from}${child.name}/index.js`)};`
          )
          .join('\n')}\n`;
  for (const group of groups(tree).filter((g) => g.path.length > 0)) {
    files.set(
      `commands/${group.path.join('/')}/index.js`,
      `import { defineCommand } from 'citty';
${staticImports(group, './')}
export default defineCommand({
  ${cittyMeta(group)},
  subCommands: {
${subCommands(group, './')}
  },
});
`
    );
  }
  files.set(
    'index.js',
    `import { defineCommand, runMain } from 'citty';
${staticImports(tree, './commands/')}
const main = defineCommand({
  meta: { name: ${q(APP.name)}, version: ${q(APP.version)}, description: ${q(APP.desc)} },
  subCommands: {
${subCommands(tree, './commands/')}
  },
});

await runMain(main);
`
  );
  return files;
}

export const renderCittyEager = (tree) => cittyFiles(tree, { lazy: false });
export const renderCittyLazy = (tree) => cittyFiles(tree, { lazy: true });

// --- oclif -----------------------------------------------------------------

/**
 * oclif: a class per command under `commands/`, found by its pattern strategy,
 * topics in the manifest `package.json` keeps, and a `bin/run.js`. The manifest
 * file itself is written by `prepare()`, for the variant that has one.
 */
export function renderOclif(tree) {
  const files = common(tree);
  const topics = Object.fromEntries(
    groups(tree)
      .filter((g) => g.path.length > 0)
      .map((g) => [g.path.join(':'), { description: g.desc }])
  );
  files.set(
    'package.json',
    manifestOf({
      bin: { [APP.name]: './bin/run.js' },
      dependencies: { '@oclif/core': '*' },
      files: ['./bin', './commands', './lib'],
      oclif: {
        bin: APP.name,
        dirname: APP.name,
        commands: './commands',
        topicSeparator: ' ',
        topics,
      },
    })
  );
  files.set(
    'bin/run.js',
    `#!/usr/bin/env node
import { execute } from '@oclif/core';

await execute({ dir: import.meta.url });
`
  );
  for (const leaf of leaves(tree)) {
    const className = pascal(leaf.path);
    files.set(
      `commands/${leaf.path.join('/')}.js`,
      `import { Command, Flags } from '@oclif/core';
${standinImport(leaf)}

export default class ${className} extends Command {
  static description = ${q(leaf.desc)};

  static flags = {
    ${flag.long}: Flags.boolean({ char: ${q(flag.short)}, description: ${q(flag.desc)} }),
    ${value.long}: Flags.string({ description: ${q(value.desc)} }),
  };

  async run() {
    await this.parse(${className});
    work();
    this.log(${q(ranLine(leaf))});
  }
}
`
    );
  }
  return files;
}

// --- writing ---------------------------------------------------------------

/** Every variant that is written from a renderer, by the directory it lands in. */
export const RENDERERS = {
  'sigil-source': (tree) => renderSigilSource(tree, { json: false }),
  'sigil-json': (tree) => renderSigilSource(tree, { json: true }),
  'sigil-build': renderSigilBuild,
  'commander-eager': renderCommanderEager,
  'commander-lazy': renderCommanderLazy,
  'yargs-eager': renderYargsEager,
  'yargs-lazy': renderYargsLazy,
  'citty-eager': renderCittyEager,
  'citty-lazy': renderCittyLazy,
  'oclif-plain': renderOclif,
  'oclif-manifest': renderOclif,
};

/**
 * Writes the sources of every app under `root`, replacing what was there.
 *
 * @param {import('./tree.mjs').Group} tree
 * @param {string} root - A directory under `APPS_DIR`, which is where a bare
 *   import of a competitor resolves.
 * @returns {string[]} The variants written.
 */
export function writeApps(tree, root) {
  rmSync(root, { recursive: true, force: true });
  for (const [variant, render] of Object.entries(RENDERERS)) {
    for (const [file, text] of render(tree)) {
      const target = join(root, variant, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
  }
  return Object.keys(RENDERERS);
}

/**
 * Runs what the sources do not carry: `sigil build`, and `oclif manifest`. Both
 * run with `HOME` and the cache variables pointing at `home`, so that neither
 * can write to the real user directories (`sigil build` does not use the runtime
 * cache, and this is what keeps that true of whatever it grows into).
 *
 * @param {string} root - What `writeApps()` wrote into.
 * @param {string} home - A directory the toolchains may write to.
 */
export async function prepare(root, home) {
  // the oclif CLI has an update-check plugin that spawns a detached process to ask the npm
  // registry, which is a network call per setup and a child that outlives it
  const env = { ...process.env, ...isolatedEnv(home), OCLIF_SKIP_NEW_VERSION_CHECK: '1' };
  const sigil = join(benchmarksDir, 'node_modules', '@ttylabs', 'cli', 'dist', 'sigil.mjs');
  await run(process.execPath, [sigil, 'build', '--quiet'], {
    cwd: join(root, 'sigil-build'),
    env,
  });
  const oclif = join(benchmarksDir, 'node_modules', 'oclif', 'bin', 'run.js');
  await run(process.execPath, [oclif, 'manifest'], { cwd: join(root, 'oclif-manifest'), env });
}

/**
 * An environment whose user directories are `home`, for a toolchain or an app
 * that would otherwise write a cache or a config to the real ones.
 *
 * @param {string} home
 * @returns {Record<string, string>}
 */
export function isolatedEnv(home) {
  return {
    HOME: home,
    USERPROFILE: home,
    XDG_CACHE_HOME: join(home, 'cache'),
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    LOCALAPPDATA: join(home, 'local'),
    APPDATA: join(home, 'roaming'),
  };
}
