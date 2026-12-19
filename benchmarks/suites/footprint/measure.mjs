/**
 * What an installed tree weighs, and how a stack is installed so that there is a
 * tree to weigh.
 *
 * Everything here is deterministic except where a registry is asked how big a
 * tarball is. None of it writes outside a directory it was handed: an install is
 * into a fresh directory under `os.tmpdir()` with npm's cache inside it, never
 * into `~/.npm` and never into this repository.
 */
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** What counts as code and as native in {@link measureTree}, by extension. */
const CODE = new Set(['.js', '.mjs', '.cjs']);
const NATIVE = new Set(['.node', '.wasm', '.so', '.dylib']);

/** The scripts npm runs at install. `binding.gyp` is an implicit `node-gyp rebuild`. */
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'];

/**
 * @typedef {object} TreePackage
 * @property {string} name - The manifest's name.
 * @property {string} version - The manifest's version.
 * @property {string} path - Its directory, relative to the install, `/`-separated.
 * @property {boolean} installScript - Whether npm would run an install script for it.
 *
 * @typedef {object} TreeMeasure
 * @property {TreePackage[]} packages - Every package, a nested copy once each.
 * @property {number} files - Every file of every package, nested `node_modules` excluded
 *   from its parent and counted under the package that holds it.
 * @property {number} unpackedBytes - Their apparent sizes added up.
 * @property {number} codeBytes - Of those, `.js`, `.mjs` and `.cjs`.
 * @property {number} nativeBytes - Of those, `.node`, `.wasm`, `.so` and `.dylib`.
 * @property {number} installScripts - How many packages have an install script.
 */

/**
 * Walks an install's `node_modules` and weighs it.
 *
 * Only regular files and directories are read: a symlink is `.bin`'s shims or a
 * link that points somewhere else's bytes, and neither is this package's own.
 * npm's bookkeeping (`.package-lock.json`, `.bin`) is not a package and is
 * skipped, so the figures are what a user of the packages would count.
 *
 * @param {string} dir - The install, the directory that has `node_modules`.
 * @returns {TreeMeasure}
 */
export function measureTree(dir) {
  /** @type {TreeMeasure} */
  const tree = {
    packages: [],
    files: 0,
    unpackedBytes: 0,
    codeBytes: 0,
    nativeBytes: 0,
    installScripts: 0,
  };

  /**
   * @param {string} absolute - A package's directory.
   * @param {string} relative - The same, relative to `dir`.
   */
  function visitPackage(absolute, relative) {
    const manifestFile = join(absolute, 'package.json');
    /** @type {{ name?: string, version?: string, scripts?: Record<string, string> }} */
    let manifest = {};
    try {
      manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    } catch {
      // a directory under node_modules that is not a package, such as a cache
      // some tool left: it is not counted as one, its bytes still are
    }
    const hasManifest = typeof manifest.name === 'string' && typeof manifest.version === 'string';
    let installScript = false;
    if (hasManifest) {
      installScript =
        INSTALL_SCRIPTS.some((name) => typeof manifest.scripts?.[name] === 'string') ||
        existsSync(join(absolute, 'binding.gyp'));
    }
    walk(absolute, relative);
    if (hasManifest) {
      tree.packages.push({
        name: /** @type {string} */ (manifest.name),
        version: /** @type {string} */ (manifest.version),
        path: relative,
        installScript,
      });
      if (installScript) {
        tree.installScripts++;
      }
    }
  }

  /**
   * Files of a package directory, and the packages in its `node_modules`.
   *
   * @param {string} absolute
   * @param {string} relative
   */
  function walk(absolute, relative) {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const path = join(absolute, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') {
          visitModules(path, `${relative}/node_modules`);
        } else {
          walk(path, `${relative}/${entry.name}`);
        }
      } else if (entry.isFile()) {
        const { size } = statSync(path);
        tree.files++;
        tree.unpackedBytes += size;
        const dot = entry.name.lastIndexOf('.');
        const extension = dot > 0 ? entry.name.slice(dot) : '';
        if (CODE.has(extension)) {
          tree.codeBytes += size;
        } else if (NATIVE.has(extension)) {
          tree.nativeBytes += size;
        }
      }
    }
  }

  /**
   * The packages in one `node_modules`, a scope's included.
   *
   * @param {string} absolute
   * @param {string} relative
   */
  function visitModules(absolute, relative) {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) {
        continue;
      }
      if (entry.name.startsWith('@')) {
        for (const inner of readdirSync(join(absolute, entry.name), { withFileTypes: true })) {
          if (inner.isDirectory()) {
            visitPackage(
              join(absolute, entry.name, inner.name),
              `${relative}/${entry.name}/${inner.name}`
            );
          }
        }
      } else {
        visitPackage(join(absolute, entry.name), `${relative}/${entry.name}`);
      }
    }
  }

  const modules = join(dir, 'node_modules');
  if (existsSync(modules)) {
    visitModules(modules, 'node_modules');
  }
  tree.packages.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return tree;
}

/**
 * @typedef {object} HiddenEntry
 * @property {string} path - `node_modules/a/node_modules/b`, as npm keys it.
 * @property {string} [resolved] - Where the tarball came from.
 * @property {boolean} [link] - A link to somewhere else, not a package of its own.
 */

/**
 * The packages npm says it installed, from the hidden lockfile it leaves in
 * `node_modules/.package-lock.json`. This is a second opinion on what
 * {@link measureTree} found: the two are compared, since a package one of them
 * missed is a footprint that is wrong without anyone being told.
 *
 * @param {string} dir - The install.
 * @returns {HiddenEntry[]}
 */
export function readInstalled(dir) {
  const file = join(dir, 'node_modules', '.package-lock.json');
  const { packages } = JSON.parse(readFileSync(file, 'utf8'));
  return Object.entries(packages ?? {}).map(([path, entry]) => ({
    path,
    .../** @type {{ resolved?: string, link?: boolean }} */ (entry),
  }));
}

/**
 * How big one tarball is, as the registry serves it.
 *
 * A `HEAD` answers without `content-length` on registry.npmjs.org, so this is a
 * `GET` that reads the header and drops the body, and counts the bytes of a body
 * that comes with none.
 *
 * @param {string} url
 * @returns {Promise<number>}
 */
export async function remoteSize(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  const header = response.headers.get('content-length');
  if (header !== null && /^\d+$/.test(header)) {
    await response.body?.cancel();
    return Number(header);
  }
  return (await response.arrayBuffer()).byteLength;
}

/**
 * The size of every tarball the install fetched, added up: what a user downloads.
 *
 * A package that came from a local tarball (`file:`, which npm records relative
 * to the install) is that file's size. A package with no `resolved` and no `link`
 * is refused rather than counted as nothing, since a missing figure that reads as
 * zero is the quiet kind of wrong.
 *
 * @param {string} dir - The install.
 * @param {(url: string) => Promise<number>} [size] - How to size a registry tarball.
 *   Defaults to {@link remoteSize}; a test passes a fake so it needs no network.
 * @returns {Promise<number>}
 */
export async function packedBytes(dir, size = remoteSize) {
  /** @type {Map<string, Promise<number>>} */
  const known = new Map();
  let total = 0;
  const entries = readInstalled(dir).filter((entry) => !entry.link);
  const queue = [...entries];
  /** @returns {Promise<void>} */
  async function worker() {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const { resolved, path } = entry;
      if (resolved === undefined) {
        throw new Error(`${path} has no resolved tarball in the hidden lockfile`);
      }
      if (resolved.startsWith('file:')) {
        total += statSync(resolve(dir, resolved.slice('file:'.length))).size;
        continue;
      }
      let pending = known.get(resolved);
      if (pending === undefined) {
        pending = size(resolved);
        known.set(resolved, pending);
      }
      // read the size before adding it: `total += await x` reads `total` first, and
      // another worker's addition made while this one waits would be written over
      const bytes = await pending;
      total += bytes;
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return total;
}

/**
 * Runs a program, waiting for it, and fails with what it wrote when it does not exit 0.
 * Through a shell on Windows only, where `npm` and `pnpm` are `.cmd` shims. None of
 * this is timed.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, env: Record<string, string | undefined> }} options
 * @returns {Promise<string>} Standard output.
 */
export function execute(command, args, { cwd, env }) {
  return new Promise((resolvePromise, reject) => {
    // through a shell, which joins the arguments with spaces: a temp directory under a
    // user name with one in it has to be quoted for that
    const quoted =
      process.platform === 'win32' ? args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)) : args;
    const child = spawn(command, quoted, {
      cwd,
      env: Object.fromEntries(
        Object.entries({ ...process.env, ...env }).filter(([, value]) => value !== undefined)
      ),
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) {
        resolvePromise(stdout);
      } else {
        reject(
          new Error(
            `${command} ${args.join(' ')} exited ${code} in ${cwd}\n${stderr.trim().slice(-2000)}`
          )
        );
      }
    });
  });
}

/**
 * The environment an install runs in. npm's cache is inside the scratch directory, its
 * user configuration is an empty file there and its registry is npmjs.org, so what is
 * installed does not depend on the machine's `~/.npmrc` and nothing is written to
 * `~/.npm`.
 *
 * @param {string} scratch - The directory everything goes under.
 * @returns {Record<string, string>}
 */
export function installEnv(scratch) {
  const userconfig = join(scratch, 'npmrc-user');
  const globalconfig = join(scratch, 'npmrc-global');
  for (const file of [userconfig, globalconfig]) {
    if (!existsSync(file)) {
      writeFileSync(file, '');
    }
  }
  return {
    npm_config_cache: join(scratch, 'npm-cache'),
    npm_config_userconfig: userconfig,
    npm_config_globalconfig: globalconfig,
    npm_config_registry: 'https://registry.npmjs.org/',
    npm_config_update_notifier: 'false',
    npm_config_loglevel: 'error',
  };
}

/**
 * A fresh scratch directory under `os.tmpdir()`.
 *
 * @param {string} prefix
 * @returns {{ dir: string, remove: () => void }}
 */
export function scratchDirectory(prefix = 'sigil-bench-footprint-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    remove: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
  };
}

/**
 * Packs a workspace package the way a publish does, which is what a user installs: `pnpm
 * pack` writes the `LICENSE` from the root and turns `workspace:*` into the version, which
 * `npm pack` does neither of.
 *
 * @param {string} packageDir - The package's directory.
 * @param {string} into - Where the tarball goes.
 * @returns {Promise<{ file: string, size: number, files: string[] }>}
 */
export async function packPackage(packageDir, into) {
  mkdirSync(into, { recursive: true });
  const out = await execute('pnpm', ['pack', '--pack-destination', into, '--json'], {
    cwd: packageDir,
    env: {},
  });
  const packed = JSON.parse(out.slice(out.indexOf('{')));
  return {
    file: packed.filename,
    size: statSync(packed.filename).size,
    files: packed.files.map((/** @type {{ path: string }} */ file) => file.path),
  };
}

/**
 * Installs a stack into a fresh directory.
 *
 * What the stack's own `package.json` and `package-lock.json` name is installed with `npm
 * ci`, so a version cannot move; what is local (a tarball of this repository's package)
 * is added on top with `--no-save`. Install scripts are not run: none of the stacks has
 * one, which is what the count in the result says, and running a package's own would be
 * measuring its installer instead.
 *
 * @param {object} options
 * @param {string} options.name - The stack's name, for the directory.
 * @param {string | undefined} options.source - The stack's directory under `stacks/`, or
 *   `undefined` for a stack made only of local tarballs.
 * @param {string[]} [options.tarballs] - Local tarballs to install on top.
 * @param {string} options.scratch - Where to make the directory, and the npm cache.
 * @returns {Promise<string>} The install directory.
 */
export async function installStack({ name, source, tarballs = [], scratch }) {
  const dir = mkdtempSync(join(scratch, `${name}-`));
  const env = installEnv(scratch);
  const flags = ['--ignore-scripts', '--no-audit', '--no-fund'];
  if (source === undefined) {
    writeFileSync(
      join(dir, 'package.json'),
      `${JSON.stringify({ name: `footprint-${name}`, version: '0.0.0', private: true }, null, 2)}\n`
    );
  } else {
    for (const file of ['package.json', 'package-lock.json']) {
      copyFileSync(join(source, file), join(dir, file));
    }
    await execute('npm', ['ci', ...flags], { cwd: dir, env });
  }
  if (tarballs.length > 0) {
    await execute('npm', ['install', '--no-save', ...flags, ...tarballs], { cwd: dir, env });
  }
  return dir;
}

/**
 * Whether what is installed at the top level is what a manifest asks for, exactly.
 *
 * @param {string} dir - The install.
 * @param {Record<string, string>} wanted - Name to exact version.
 * @returns {string[]} One message per package that is missing or a different version.
 */
export function mismatches(dir, wanted) {
  /** @type {string[]} */
  const problems = [];
  for (const [name, version] of Object.entries(wanted)) {
    const file = join(dir, 'node_modules', ...name.split('/'), 'package.json');
    let installed;
    try {
      installed = JSON.parse(readFileSync(file, 'utf8')).version;
    } catch {
      problems.push(`${name} is not installed`);
      continue;
    }
    if (installed !== version) {
      problems.push(`${name} is ${installed} where ${version} was asked for`);
    }
  }
  return problems;
}

/**
 * Where an installed package's bytes are, by kind: what a reader asking "how much of
 * this is the runtime" needs. `dist` is split by what the file is, since a package's
 * declarations and its code are different things to what an app runs; every other
 * directory is one part, and the files at the root another.
 *
 * @param {string} packageDir - The installed package's directory.
 * @returns {{ part: string, files: number, bytes: number }[]} Largest first.
 */
export function sizeByPart(packageDir) {
  /** @type {Map<string, { files: number, bytes: number }>} */
  const parts = new Map();
  /**
   * @param {string} absolute
   * @param {string[]} segments
   */
  function visit(absolute, segments) {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') {
          visit(join(absolute, entry.name), [...segments, entry.name]);
        }
      } else if (entry.isFile()) {
        let part = segments.length === 0 ? '(files at the root)' : `${segments[0]}/`;
        if (segments[0] === 'dist') {
          part = entry.name.endsWith('.d.mts')
            ? 'dist/ declarations (.d.mts)'
            : `dist/ ${entry.name.slice(entry.name.lastIndexOf('.'))} files`;
        }
        const total = parts.get(part) ?? { files: 0, bytes: 0 };
        total.files++;
        total.bytes += statSync(join(absolute, entry.name)).size;
        parts.set(part, total);
      }
    }
  }
  visit(packageDir, []);
  return [...parts.entries()]
    .map(([part, total]) => ({ part, ...total }))
    .sort((a, b) => b.bytes - a.bytes || (a.part < b.part ? -1 : 1));
}
