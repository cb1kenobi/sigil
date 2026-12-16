import { copyExecutable, writeExecutable } from '../../executable.js';
import type { Member } from '../../tar.js';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { vi } from 'vitest';

/** What a package is, in the fields the installer reads. */
export type Manifest = Record<string, unknown>;

/** The members of an npm-shaped tarball: everything under `package/`, as `npm pack` writes it. */
export function pkg(
  manifest: Manifest,
  files: Record<string, string | Buffer> = {},
  prefix = 'package/'
): Member[] {
  return [
    { path: `${prefix}package.json`, data: JSON.stringify(manifest) },
    ...Object.entries(files).map(([path, data]) => ({ data, path: `${prefix}${path}` })),
  ];
}

/** A sigil extension's files, which is a manifest and the module it names. */
export function sigilPkg(name: string, version?: string, extra: Manifest = {}): Member[] {
  return pkg(
    {
      name,
      ...(version === undefined ? {} : { version }),
      sigil: { extension: './dist/extension.mjs' },
      ...extra,
    },
    { 'dist/extension.mjs': 'export default { desc: "an extension" };\n' }
  );
}

/** The SRI string for some bytes. */
export function sri(bytes: Buffer, algorithm: 'sha256' | 'sha384' | 'sha512' = 'sha512'): string {
  return `${algorithm}-${createHash(algorithm).update(bytes).digest('base64')}`;
}

/**
 * A reader for what the installer wrote, **independent of the one in `src/`**.
 *
 * It lists the directory and parses each `extension.json` itself, which is what
 * `installedExtensions()` does -- so a test that reads records through this is a
 * test of the format and not of the installer agreeing with itself. The first
 * install test also asks `installedExtensions()` itself, which is the reader that
 * matters.
 */
export function readRecords(dir: string): Record<string, Record<string, unknown>> {
  const found: Record<string, Record<string, unknown>> = {};

  for (const mount of readdirSync(dir)) {
    const file = join(dir, mount, 'extension.json');

    if (existsSync(file)) {
      found[mount] = JSON.parse(readFileSync(file, 'utf-8'));
    }
  }

  return found;
}

/** A `Response` the way `fetch` would answer with these bytes. */
export function answer(
  body: Buffer | string,
  init: ResponseInit & { url?: string } = {}
): Response {
  const response = new Response(body, init);

  if (init.url) {
    Object.defineProperty(response, 'url', { value: init.url });
  }

  return response;
}

/**
 * Takes every `npm_config_*` variable out of the environment, until
 * `vi.unstubAllEnvs()`.
 *
 * A variable set in a shell, or exported by `npm run`, is read by an install
 * (SIG-1005), so a test that asserts the address of the default registry has to
 * start from none.
 */
export function withoutNpmConfig(): void {
  for (const key of Object.keys(process.env)) {
    if (/^npm_config_/i.test(key)) {
      vi.stubEnv(key, undefined);
    }
  }

  // the user's own `.npmrc` is read too (SIG-1019), and a test never reads the
  // developer's: this names a file that is not there. A test that wants one
  // stubs `NPM_CONFIG_USERCONFIG` over it
  vi.stubEnv('NPM_CONFIG_USERCONFIG', join(tmpdir(), 'sigil-test-no-npmrc', '.npmrc'));
}

/**
 * What a test that runs `git` is given, and the hook that makes its repositories: one budget for
 * `git.test.ts`, `scratch-removal.test.ts`, `upgrade-options.test.ts` and `repository-in.test.ts` (SIG-1167,
 * SIG-1214, SIG-1215).
 *
 * Read from the logs of 79 Windows jobs between 2026-12-12 and 2026-12-14 (UTC). On a healthy runner
 * a `git` spawn is 25 to 150 ms, a repository 190 to 510 ms, an install 0.4 to 1 s, and
 * `git.test.ts`'s `beforeAll` that makes its repositories 0.4 to 0.7 s -- nowhere near 10 s, which is
 * what vitest gives a test. The failures are another regime, a runner that stalled: there that hook,
 * ten spawns, took about 30 s on one job (a spawn costing three seconds), and a case that made its
 * own repository and then installed took 30.4 s on two others, with the whole of `git.test.ts` at
 * 47 s to 73 s where a healthy run is 14 s. 30 s is the slowest
 * measured, so three times it is taken as 90 s: long enough that a stalled runner is not a failure.
 *
 * It is below the 180 s the installer gives one `git` command (`GIT_TIMEOUT` in
 * `src/extensions/install/git.ts`, a different number for a different reason: how long one command
 * may run in production), so a `git` that hangs still fails the test first. That module does not
 * export its constant and a test is not reason enough to, so `git-budget.test.ts` reads the number
 * out of the source and holds this one under it.
 *
 * Do not write 90 000 into a test by hand: a second copy is what the next measurement leaves
 * behind. `git-budget.test.ts` fails a test file in this directory with a top-level
 * `const NAME = 90_000;`, which is the shape the three copies had; it cannot see an inline one,
 * and a few cases here write one for budgets of their own. It also fails a test file that imports
 * `git()`, `repositoryIn()` or `commit()` from here and has no `timeout: GIT_TEST_TIMEOUT` (SIG-1218).
 */
export const GIT_TEST_TIMEOUT = 90_000;

/**
 * The flags `git()` puts in front of every command: an identity, and signing turned off.
 *
 * One array, and `git()` spreads it. A test that counts the commands a helper spawns takes this
 * prefix off the front, rather than knowing that there are three `-c` pairs and dropping every
 * `-c` (SIG-1207). A pair added here is taken off with the others, and a `-c` the command
 * itself passes stays in what the test reads.
 */
export const GIT_FLAGS: readonly string[] = [
  '-c',
  'user.name=t',
  '-c',
  'user.email=t@t',
  '-c',
  'commit.gpgsign=false',
];

/** Runs `git` in a repository, with an identity and nothing from the machine's own config. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', [...GIT_FLAGS, ...args], {
    cwd,
    encoding: 'utf-8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();
}

/** A repository with a first commit, and its `file:` address the way a source spells it. */
export function repositoryIn(
  box: string,
  name: string,
  files: Record<string, string>
): { address: string; at: string; first: string } {
  const at = join(box, name);

  mkdirSync(at, { recursive: true });
  // one spawn rather than two (SIG-1205): `--initial-branch` names the branch whatever
  // `init.defaultBranch` says, which is what a `symbolic-ref` after a bare `init` was for
  git(at, 'init', '--quiet', '--initial-branch=main');

  return { address: `git+${pathToFileURL(at).href}`, at, first: commit(at, files, 'first') };
}

/** Writes files, commits them, and answers the commit. */
export function commit(at: string, files: Record<string, string>, message: string): string {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(at, path)), { recursive: true });
    writeFileSync(join(at, path), data);
  }

  git(at, 'add', '--all');
  git(at, 'commit', '--quiet', '--message', message);

  return git(at, 'rev-parse', 'HEAD');
}

/** A built sigil extension's files, as a repository that commits its output holds them. */
export function built(name: string, version: string): Record<string, string> {
  return {
    'dist/extension.mjs': 'export default { desc: "an extension" };\n',
    'package.json': JSON.stringify({
      name,
      sigil: { extension: './dist/extension.mjs' },
      version,
    }),
  };
}

/**
 * The stub's body: records how it was run, then does what the environment says.
 *
 * One definition, for every file that needs a package manager (SIG-1130). `STUB_FAIL` is the
 * message of a manager that fails the install that has its scripts on, which is the second one a
 * dependencies-only install makes and the only one with no `--ignore-scripts`. `STUB_LAG` waits
 * that many milliseconds before a pid is written, which is a node that has not been scheduled yet.
 * `STUB_SAY` is written before the pid files, so those files existing means the line was printed
 * (SIG-1198).
 */
const STUB = `
const { appendFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const env = process.env;
appendFileSync(env.STUB_LOG, JSON.stringify({
  argv: process.argv.slice(2),
  exec: process.execPath,
  cwd: process.cwd(),
  config: ['.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs', '.yarnrc', '.yarnrc.yml', 'bunfig.toml', 'pnpm-workspace.yaml'].filter((file) => existsSync(join(process.cwd(), file))),
  nodeDefault: env.NoDefaultCurrentDirectoryInExePath,
  manifest: existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')) : null,
  bunfig: existsSync('bunfig.toml') ? readFileSync('bunfig.toml', 'utf8') : null,
  scriptEnv: Object.entries(env).filter(([key]) => key.toLowerCase() === 'npm_config_ignore_scripts'),
  yarnEnv: Object.entries(env).filter(([key]) => key.toLowerCase() === 'yarn_ignore_scripts'),
  yarnrc: process.argv.includes('--use-yarnrc') && existsSync(process.argv[process.argv.indexOf('--use-yarnrc') + 1]) ? readFileSync(process.argv[process.argv.indexOf('--use-yarnrc') + 1], 'utf8') : null,
  modules: existsSync('node_modules') ? require('node:fs').readdirSync('node_modules').sort() : null,
  registry: Object.fromEntries(Object.entries(env).filter(([key]) => /^(npm|pnpm|bun)_config_registry$/i.test(key))),
}) + '\\n');
if (env.STUB_TTY) {
  let result = 'opened';
  try { require('node:fs').closeSync(require('node:fs').openSync('/dev/tty', 'r+')); } catch (error) { result = error.code; }
  writeFileSync(env.STUB_TTY, result);
}
if (process.argv[2] === '--version') { process.stdout.write((env.STUB_VERSION ?? '1.22.22') + '\\n'); process.exit(0); }
if (process.argv[2] === 'config') { if (env.STUB_CONFIG === 'fail') process.exit(2); process.stdout.write((env.STUB_CONFIG ?? 'undefined') + '\\n'); process.exit(0); }
if (env.STUB_IGNORE_TERM) process.on('SIGTERM', () => {});
// before any pid: a deadline that starts at spawn() is already running while this waits
if (env.STUB_LAG) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(env.STUB_LAG));
// before the pid files: once they exist, the line the message asserts is already written (SIG-1198)
if (env.STUB_SAY) process.stderr.write(env.STUB_SAY.replace('<cwd>', process.cwd()) + '\\n');
if (env.STUB_PIDS) {
  // one per directory, for installs that run at once
  writeFileSync(join(env.STUB_PIDS, env.STUB_PID_BY_DIR ? require('node:path').basename(process.cwd()) : 'manager'), String(process.pid));
  // a child that holds the pipes, as a build a package manager started would
  // and one in a group of its own, where a signal to the manager's group does not reach it.
  // its pid is written here, at spawn, and nowhere else: the script writing it again
  // truncates the file, and a reader can see it empty (SIG-1198)
  if (env.STUB_CHILD) {
    const child = require('node:child_process').spawn(process.execPath, [env.STUB_CHILD], { detached: Boolean(env.STUB_CHILD_ESCAPES), stdio: ['ignore', 'inherit', 'inherit'] });
    if (child.pid !== undefined) writeFileSync(join(env.STUB_PIDS, 'grandchild'), String(child.pid));
  }
}
if (env.STUB_WAIT) { const until = Date.now() + 30000; while (!existsSync(env.STUB_WAIT) && Date.now() < until) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); } }
if (env.STUB_FAIL && !process.argv.includes('--ignore-scripts')) { process.stderr.write(env.STUB_FAIL); process.exit(3); }
if (env.STUB_EXIT && env.STUB_EXIT !== '0') process.exit(Number(env.STUB_EXIT));
if (env.STUB_LAYOUT === 'outside') {
  mkdirSync('node_modules');
  symlinkSync(env.STUB_TARGET, join('node_modules', 'left'), 'dir');
  process.exit(0);
}
if (env.STUB_EXTRA) {
  // a link the manifest does not name, which is what an optional dependency or a workspace is
  mkdirSync(join('node_modules', 'left'), { recursive: true });
  writeFileSync(join('node_modules', 'left', 'package.json'), '{"name":"left"}');
  mkdirSync(join('node_modules', 'left', 'node_modules'), { recursive: true });
  symlinkSync(env.STUB_TARGET === 'none' ? join(process.cwd(), 'nowhere') : env.STUB_TARGET, join('node_modules', 'left', 'node_modules', 'extra'), 'dir');
  process.exit(0);
}
if (env.STUB_LAYOUT === 'pnpm') {
  const real = join('node_modules', '.pnpm', 'left', 'node_modules', 'left');
  mkdirSync(real, { recursive: true });
  writeFileSync(join(real, 'package.json'), '{"name":"left"}');
  symlinkSync(join('.pnpm', 'left', 'node_modules', 'left'), join('node_modules', 'left'), 'dir');
  process.exit(0);
}
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
for (const name of Object.keys(manifest.dependencies ?? {})) {
  const at = join('node_modules', name);
  // what is already there is left alone, as a manager leaves a bundled dependency
  if (existsSync(join(at, 'package.json'))) continue;
  mkdirSync(at, { recursive: true });
  const dep = { name, version: '1.0.0', ...JSON.parse(env.STUB_DEP ?? '{}') };
  writeFileSync(join(at, 'package.json'), JSON.stringify(dep));
  if (env.STUB_GYP) writeFileSync(join(at, 'binding.gyp'), '{}');
  // a chain of packages inside one another, which is how deep a tree can be
  if (env.STUB_DEEP) {
    let inner = at;
    for (let level = 0; level < Number(env.STUB_DEEP); level++) {
      inner = join(inner, 'node_modules', 'deep');
      mkdirSync(inner, { recursive: true });
      writeFileSync(join(inner, 'package.json'), JSON.stringify({ name: 'deep', version: '1.0.' + level }));
    }
  }
}
// what a script does when it is allowed to run: it leaves a link to outside the package
if (env.STUB_SCRIPT_LINK && !process.argv.includes('--ignore-scripts')) symlinkSync(env.STUB_SCRIPT_LINK, join('node_modules', 'sneaky'), 'dir');
`;

/** What `stubManager()` is told besides where to put it. */
export interface StubManagerOptions {
  /** Variables the stub reads, set for the test (`vi.unstubAllEnvs()` takes them back). */
  env?: Record<string, string>;
  /** Where the stub records each run: a line of JSON per run. */
  log: string;
  /** A program of its own instead of a script, as a native `pnpm` or `bun` is. */
  native?: boolean;
}

/**
 * Writes a package manager called `name` under `box` and answers the directory it is in. It does
 * not set `PATH`: the caller makes that directory the whole of it, or one entry of it. It does set
 * `STUB_LOG`, `env` and, for `native`, `NODE_OPTIONS`, through `vi.stubEnv()`.
 *
 * A `.cmd` on Windows, where that is what a manager is and what `which()` finds. `native` is a
 * program of its own instead (a copy of `node`), which only answers to a word as its first
 * argument, such as `install`: node answers `--version` itself and takes an option there for its own.
 */
export function stubManager(
  box: string,
  name: string,
  { env = {}, log, native = false }: StubManagerOptions
): string {
  const bin = join(box, `bin-${name}`);
  const body = join(bin, 'stub.cjs');

  mkdirSync(bin, { recursive: true });
  writeFileSync(body, STUB);

  if (native) {
    // a program of its own, which is not what any other manager here is on Windows:
    // `.cmd` goes through a shell, and a native `pnpm.exe` or `bun.exe` is
    // started by node directly, with no shell. (Off Windows a script is started the same
    // way and this adds nothing to what the shim covers.) No manager
    // like that can be had without installing one, so this is `node` itself under the
    // manager's name, told by a preload to be the stub when it was started the way a manager
    // is (with a word where a script would be) and to be node when it was started with a
    // script, which is what the child it starts is
    const exe = join(bin, process.platform === 'win32' ? `${name}.exe` : name);
    const preload = join(bin, 'preload.cjs');

    copyExecutable(process.execPath, exe);
    writeFileSync(
      preload,
      `const { existsSync } = require('node:fs');
const { relative } = require('node:path');
const script = process.argv[1];
if (script !== undefined && !existsSync(script)) {
  process.argv.splice(1, 1, ${JSON.stringify(body)}, relative(process.cwd(), script));
  require(${JSON.stringify(body)});
  process.exit(0);
}
`
    );
    vi.stubEnv(
      'NODE_OPTIONS',
      `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(preload)}`.trim()
    );
  } else if (process.platform === 'win32') {
    writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "${body}" %*\r\n`);
  } else {
    writeExecutable(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${body}" "$@"\n`);
  }

  vi.stubEnv('STUB_LOG', log);

  for (const [key, value] of Object.entries(env)) {
    vi.stubEnv(key, value);
  }

  return bin;
}
