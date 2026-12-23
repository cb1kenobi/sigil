import { writeExecutable } from '../../sigil/test/executable.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * `@ttylabs/create-sigil`, run as built: it loads the built toolchain through
 * its own dependency. It lives here with the other tests that need `dist/`.
 * What each package manager runs for `create @ttylabs/sigil` needs a registry,
 * and was checked by hand.
 */

const packages = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const create = join(packages, 'create-sigil/dist/index.mjs');
const sigil = join(packages, 'cli/dist/sigil.mjs');

/** A user agent per manager, and the command each one is answered with. */
const MANAGERS = [
  [{ npm_config_user_agent: 'npm/12.0.0 node/v26' }, 'npm create @ttylabs/sigil@latest --'],
  [{ npm_config_user_agent: 'pnpm/12.0.0 npm/?' }, 'pnpm create @ttylabs/sigil'],
  [{ npm_config_user_agent: 'bun/1.5.0 npm/?' }, 'bun create @ttylabs/sigil'],
  [{ __VLT_INTERNAL_EXPLICIT: '{}' }, 'vlt create @ttylabs/sigil --'],
  [{}, 'npm create @ttylabs/sigil@latest --'],
] as const;

describe('create-sigil', { timeout: 60_000 }, () => {
  let dir: string;
  let bin: string;

  beforeEach(() => {
    // a space, since every path here goes through to the toolchain
    dir = mkdtempSync(join(tmpdir(), 'sigil create '));
    bin = join(dir, 'bin');
    mkdirSync(bin);
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  /** Puts a program of each name on the `PATH` the next run gets. */
  function fake(name: string, status = 0): void {
    const windows = process.platform === 'win32';
    writeExecutable(
      join(bin, windows ? `${name}.cmd` : name),
      windows ? `@exit /b ${status}\r\n` : `#!/bin/sh\nexit ${status}\n`
    );
  }

  /** The environment with a `PATH` and user agent of the test's own. */
  function environment(set: Record<string, string>): NodeJS.ProcessEnv {
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      // `Path` on Windows, and whatever ran this suite
      if (/^(?:path|npm_config_user_agent|__VLT_INTERNAL_EXPLICIT)$/i.test(key)) {
        delete env[key];
      }
    }
    return { ...env, PATH: [bin].join(delimiter), ...set };
  }

  function run(
    args: string[],
    env: Record<string, string> = {},
    { entry = create, node = [] as string[] } = {}
  ) {
    return spawnSync(process.execPath, [...node, entry, ...args], {
      cwd: dir,
      encoding: 'utf-8',
      env: environment(env),
    });
  }

  const quiet = ['--yes', '--no-install', '--no-git'];

  it('should create the app its arguments describe', () => {
    const result = run(['demo', '--cwd', 'my apps', '--lang', 'js', ...quiet]);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(existsSync(join(dir, 'my apps', 'demo', 'src', 'index.js'))).toBe(true);
  });

  it('should run its own toolchain and not a `sigil` on the PATH', () => {
    fake('sigil', 7);

    expect(run(['demo', ...quiet]).status).toBe(0);
    expect(existsSync(join(dir, 'demo', 'package.json'))).toBe(true);
  });

  it("should exit with the toolchain's own code when it refuses", () => {
    expect(run(['demo', ...quiet]).status).toBe(0);

    const taken = run(['demo', ...quiet]);
    expect(taken.stderr).toContain('already exists and is not empty');
    expect(taken.status).toBe(1);
    expect(run(['demo', '--nope']).status).toBe(2);
  });

  it.each(MANAGERS)('should name the command in help, given %o', (env, command) => {
    expect(run(['--help'], env).stdout).toContain(`Usage: ${command} [options] [project-name]`);
  });

  it('should leave `sigil new` calling itself that', () => {
    const result = run(['new', '--help'], MANAGERS[1][0], { entry: sigil });

    expect(result.stdout).toContain('Usage: sigil new [options] [project-name]');
  });

  it.each(MANAGERS)('should print a second command that runs, given %o', (env, command) => {
    const result = run(['demo', '--tui', ...quiet], env);
    const hint = /`([^`\n]+ <name> [^`\n]+)`/.exec(result.stdout)?.[1] ?? '';

    expect(hint).toMatch(`${command} <name> --pm `);
    expect(readFileSync(join(dir, 'demo', 'README.md'), 'utf-8')).toContain(hint);

    const args = hint.slice(command.length + 1).replace('<name>', 'second');
    const again = run([...args.split(' '), '--no-install', '--no-git'], env);
    expect(again.stderr).toBe('');
    expect(existsSync(join(dir, 'second', 'src', 'ui', 'app.ts'))).toBe(true);
  });

  /** Which manager `--yes` takes with all three installed. */
  function managerFor(env: Record<string, string>, args: string[] = [], entry = create): string {
    for (const name of ['pnpm', 'vlt', 'npm']) {
      fake(name);
    }
    rmSync(join(dir, 'demo'), { force: true, recursive: true });
    const result = run([...args, 'demo', ...quiet], env, { entry });
    return /^\s*(\S+) run dev/m.exec(result.stdout)?.[1] ?? result.stderr;
  }

  it('should set the app up with the manager that ran `create`', () => {
    expect(managerFor(MANAGERS[0][0])).toBe('npm');
    expect(managerFor(MANAGERS[3][0])).toBe('vlt');
    // no scaffold is set up for bun, so it is the usual preference
    expect(managerFor(MANAGERS[2][0])).toBe('pnpm');
    expect(managerFor({})).toBe('pnpm');
  });

  it('should let --pm outrank the manager that ran it', () => {
    expect(managerFor(MANAGERS[0][0], ['--pm', 'vlt'])).toBe('vlt');
  });

  it('should not read the user agent when run as `sigil new`', () => {
    expect(managerFor(MANAGERS[0][0], ['new'], sigil)).toBe('pnpm');
  });

  /** As if on another Node, since the suite has only the ones it supports. */
  function onNode(version: string) {
    const code = `Object.defineProperty(process.versions,'node',{value:'${version}'})`;
    return run(
      ['demo', ...quiet],
      {},
      { node: ['--import', `data:text/javascript,${encodeURIComponent(code)}`] }
    );
  }

  it('should refuse a Node older than its `engines`, and no newer one', () => {
    const { engines } = JSON.parse(
      readFileSync(join(packages, 'create-sigil/package.json'), 'utf-8')
    ) as { engines: { node: string } };
    expect(engines.node).toBe('>=22.19.0');

    const old = onNode('22.18.9');
    expect(old.stderr).toContain('needs Node.js 22.19.0 or later, and this is 22.18.9.');
    expect(old.status).toBe(1);
    expect(existsSync(join(dir, 'demo'))).toBe(false);
    expect(onNode('22.19.0').status).toBe(0);
  });
});
