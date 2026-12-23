/**
 * `sigil new` inside a monorepo (SIG-1430).
 *
 * The workspaces here are fixtures and nothing is installed from a registry: what each manager
 * does with a member glob was measured by hand and is pinned in the table below. Where an
 * install is the subject, the manager is a fake that writes down where it ran and with what.
 */

import { writeExecutable } from '../../sigil/test/executable.ts';
import {
  addToWorkspaceYaml,
  membership,
  readWorkspaceYaml,
  simplePlaces,
} from '../src/scaffold/workspace.ts';
import { tempDir } from './temp.ts';
import { TTY_PRELOAD, typeKeys } from './tty-child.ts';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const cli = resolve(dirname(fileURLToPath(import.meta.url)), '../src/sigil.ts');

/** Every case starts node at least once; see `new.test.ts` for why the file's budget is this. */
const SPAWNED = 60_000;

/** A directory holding the files named, each a string or an object written as JSON. */
function tree(files: Record<string, unknown>): string {
  const root = tempDir('sigil-new-ws-');
  for (const [path, contents] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents));
  }
  return root;
}

const YAML = `# the members\r\npackages:\r\n  - 'packages/*' # libraries\r\n\r\nonlyBuiltDependencies:\r\n  - esbuild\r\n`;

/** A pnpm workspace with one member. */
function pnpm(files: Record<string, unknown> = {}): string {
  return tree({
    'package.json': { name: 'acme-root', private: true },
    'packages/lib/package.json': { name: '@acme/lib' },
    'pnpm-workspace.yaml': YAML,
    ...files,
  });
}

/** An npm workspace, by its lockfile. */
function npm(files: Record<string, unknown> = {}): string {
  return tree({
    'package-lock.json': '{}',
    'package.json': '{\n  "name": "acme-root",\n  "workspaces": ["packages/*"]\n}\n',
    ...files,
  });
}

function run(cwd: string, args: readonly string[], env: Record<string, string> = {}) {
  const inherited = { ...process.env };
  delete inherited.YARN_NODE_LINKER;
  return spawnSync(process.execPath, [cli, 'new', ...args], {
    cwd,
    encoding: 'utf-8',
    env: { ...inherited, ...env },
  });
}

/** The flags that leave nothing to ask and nothing to run. */
const QUIET = ['--yes', '--no-install'];

const read = (root: string, path: string): string => readFileSync(join(root, path), 'utf-8');
const manifest = (root: string, path: string) =>
  JSON.parse(read(root, join(path, 'package.json'))) as Record<string, any>;

describe('a member glob', () => {
  // each row was run in pnpm 12, npm 11, Bun 1.5 and vlt 1.10
  it.each([
    [['packages/*'], 'packages/a', 'member'],
    [['packages/*/'], 'packages/a', 'member'],
    [['./packages/*'], 'packages/a', 'member'],
    [['packages/*'], 'packages/a/nested', 'absent'],
    [['packages/*'], 'packages/.hidden', 'absent'],
    [['apps/**'], 'apps/g/y', 'member'],
    [['**'], 'cli', 'member'],
    [['packages/?'], 'packages/a', 'member'],
    [['packages/*', '!packages/a'], 'packages/a', 'excluded'],
    [['!packages/a', 'packages/*'], 'packages/a', 'excluded'],
    [['**', '!**/test/**'], 'test/z', 'excluded'],
    [['packages/**', '!packages/a/**'], 'packages/a', 'excluded'],
    [['{apps,tools}/*'], 'apps/x', 'unknown'],
    [['packages/*', '!{a,b}'], 'packages/a', 'unknown'],
  ])('should read %j over %s as %s', (patterns, path, state) => {
    for (const manager of ['pnpm', 'npm', 'bun', 'vlt'] as const) {
      expect(membership(patterns, path, manager).state, manager).toBe(state);
    }
  });

  it('should put an excluded directory back for every manager but pnpm when it is named', () => {
    const patterns = ['packages/*', '!packages/a', 'packages/a'];
    expect(membership(patterns, 'packages/a', 'pnpm').state).toBe('excluded');
    for (const manager of ['npm', 'bun', 'vlt'] as const) {
      expect(membership(patterns, 'packages/a', manager).state, manager).toBe('member');
    }
  });

  it('should not trust a vlt glob over a directory inside a package', () => {
    // vlt's `**` stops at a package
    expect(membership(['packages/**'], 'packages/a/nested', 'vlt', true).state).toBe('unknown');
    expect(membership(['packages/**'], 'packages/a/nested', 'npm', true).state).toBe('member');
  });

  it('should offer a place for each glob that plainly has one', () => {
    expect(simplePlaces(['packages/*', 'apps/**', '*', 'cli', 'a/*/b', '{c,d}/*', '!e/*'])).toEqual(
      ['packages', 'apps', '']
    );
  });
});

describe('the edit of pnpm-workspace.yaml', () => {
  it.each([
    ['a comment and CRLF', YAML],
    ['no indent', 'packages:\n- packages/*\n'],
    ['no final newline', 'packages:\n    - "packages/*"'],
    ['an empty list', 'packages:\n'],
    ['no packages key', 'allowBuilds:\n  esbuild: true\n'],
    ['a negation', "packages:\n  - packages/*\n  - '!**/test/**'\ncatalog:\n  a: 1\n"],
  ])('should add one line and keep the rest, with %s', (_, text) => {
    const next = addToWorkspaceYaml(text, 'apps/cli') as string;
    const before = (parse(text) ?? {}) as { packages?: string[] };
    expect(parse(next)).toEqual({ ...before, packages: [...(before.packages ?? []), 'apps/cli'] });
    // every line that was there is there still, with its own ending
    for (const line of text.split(/(?<=\n)/)) {
      expect(next).toContain(line);
    }
    expect(next.includes('\r\n')).toBe(text.includes('\r\n'));
    expect(/(?<!\r)\n/.test(next)).toBe(!text.includes('\r\n'));
  });

  it('should quote a path the way the list is quoted, and when it has to be', () => {
    expect(addToWorkspaceYaml('packages:\n  - "a/*"\n', 'b c')).toContain('- "b c"');
    expect(addToWorkspaceYaml('packages:\n  - a/*\n', "it's")).toContain("- 'it''s'");
    expect(addToWorkspaceYaml('packages:\n  - a/*\n', 'apps/cli')).toContain('- apps/cli');
  });

  it.each([
    ['a flow list', 'packages: [a/*]\n'],
    ['an anchor', 'packages: &members\n  - a/*\n'],
    ['an alias', 'x: &a a/*\npackages:\n  - *a\n'],
    ['a merge key', 'base: &b {x: 1}\n<<: *b\n'],
    ['two documents', 'packages:\n  - a/*\n---\nb: 1\n'],
    ['the key twice', 'packages:\n  - a\npackages:\n  - b\n'],
    ['a flow mapping', '{ packages: [a] }\n'],
    ['a tag', 'packages:\n  - !a/b\n'],
    ['an explicit key', 'x: 1\n? packages\n: - a\n'],
    ['a scalar for a document', 'hello\n'],
    ['lone carriage returns', 'packages:\r  - a\r'],
    ['an indented mapping', '  packages:\n    - a\n'],
    ['an item over two lines', 'packages:\n  - a\n    b\n'],
  ])('should leave %s alone', (_, text) => {
    expect(addToWorkspaceYaml(text, 'apps/cli')).toBeUndefined();
  });

  it.each(['123', 'true', 'null', '1.5', '0x10', '1e3'])(
    'should keep the directory `%s` a string',
    (name) => {
      const next = addToWorkspaceYaml('packages:\n  - a/*\n', name) as string;
      expect(parse(next)).toEqual({ packages: ['a/*', name] });
    }
  );

  it('should read a list on one line, though it does not edit it', () => {
    expect(readWorkspaceYaml('packages: [\'a/*\', "b", c] # d\n')?.patterns).toEqual([
      'a/*',
      'b',
      'c',
    ]);
  });
});

describe('sigil new in a pnpm workspace', { timeout: SPAWNED }, () => {
  it('should add the package and give it nothing that belongs to the root', () => {
    const root = pnpm({ '.oxlintrc.json': '{}' });
    const result = run(root, ['@acme/cli', '--dir', 'apps/cli', '--bin', 'acme', ...QUIET]);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(read(root, 'pnpm-workspace.yaml')).toBe(
      YAML.replace('# libraries\r\n', "# libraries\r\n  - 'apps/cli'\r\n")
    );
    const pkg = manifest(root, 'apps/cli');
    expect(pkg.name).toBe('@acme/cli');
    expect(pkg.bin).toEqual({ acme: './dist/acme.mjs' });
    expect(pkg).not.toHaveProperty('packageManager');
    expect(pkg.scripts).not.toHaveProperty('lint');
    expect(pkg.devDependencies).not.toHaveProperty('oxlint');
    for (const file of ['.github', '.git', '.oxlintrc.json']) {
      expect(existsSync(join(root, 'apps', 'cli', file)), file).toBe(false);
    }
    expect(read(root, 'apps/cli/src/index.ts')).toContain("name: 'acme'");
    expect(read(root, 'apps/cli/test/app.test.ts')).toContain("describe('acme'");
    expect(read(root, 'apps/cli/README.md')).toMatch(/^# @acme\/cli\n/);
    expect(result.stdout).toContain('Added "apps/cli" to `packages` in pnpm-workspace.yaml.');
    expect(result.stdout).toContain('pnpm install');
    expect(result.stdout).toContain('pnpm run dev --help');
  });

  it.each([
    ['biome.json'],
    ['biome.jsonc'],
    // the root's first linter is not Biome, and Biome refuses the second file all the same
    ['eslint.config.js', 'biome.json'],
    ['.prettierrc', 'biome.jsonc'],
  ])('should take a linter that was asked for, over the root with %s %s', (...configs) => {
    const root = pnpm(Object.fromEntries(configs.map((name) => [name, '{}'])));
    const result = run(root, ['tool', '--dir', 'packages/tool', '--linter', 'biome', ...QUIET]);

    expect(result.status).toBe(0);
    // Biome refuses a second root configuration under the first
    expect(JSON.parse(read(root, 'packages/tool/biome.json'))).toHaveProperty('root', false);
    expect(read(root, 'pnpm-workspace.yaml')).toBe(YAML);
    expect(result.stdout).toContain('It is a member of the workspace already');
  });

  it('should go where the globs cover the directory it is run in', () => {
    const root = pnpm();
    const result = run(join(root, 'packages'), ['@acme/tool', ...QUIET]);

    expect(result.status).toBe(0);
    expect(manifest(root, 'packages/tool').name).toBe('@acme/tool');
  });

  it('should take the only place there is under --yes, from inside another member', () => {
    const root = pnpm({ 'packages/lib/src/index.js': '' });
    const result = run(join(root, 'packages', 'lib', 'src'), ['tool', ...QUIET]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('packages/lib is a package');
    expect(existsSync(join(root, 'packages', 'tool', 'package.json'))).toBe(true);
    expect(existsSync(join(root, 'packages', 'lib', 'src', 'tool'))).toBe(false);
  });

  it('should refuse to choose between several places', () => {
    const root = pnpm({ 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n  - apps/*\n' });
    const result = run(root, ['tool', ...QUIET]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--dir');
    expect(result.stderr).toContain('apps/tool');
    expect(result.stderr).toContain('--no-workspace');
    expect(existsSync(join(root, 'tool'))).toBe(false);
  });

  it('should write nothing when the edit cannot be agreed to', () => {
    const root = pnpm();
    const result = run(root, [
      'tool',
      '--dir',
      'apps/tool',
      '--no-install',
      '--lang',
      'ts',
      '--layout',
      'multi',
      '--no-tui',
      '--linter',
      'none',
    ]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--yes');
    expect(existsSync(join(root, 'apps'))).toBe(false);
    expect(read(root, 'pnpm-workspace.yaml')).toBe(YAML);
  });

  it('should refuse a directory the workspace leaves out, before writing', () => {
    const yaml = "packages:\n  - packages/*\n  - '!packages/tool'\n";
    const root = pnpm({ 'pnpm-workspace.yaml': yaml });
    // no `--yes`, so a question asked first would fail for want of a terminal
    const result = run(root, ['tool', '--dir', 'packages/tool', '--no-install']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'packages/tool is left out of the workspace by "!packages/tool"'
    );
    expect(existsSync(join(root, 'packages', 'tool'))).toBe(false);
  });

  it('should print the line for a list it does not edit, and not install', () => {
    const root = pnpm({ 'pnpm-workspace.yaml': 'packages: [packages/*]\n' });
    const result = run(root, ['tool', '--dir', 'apps/tool', '--yes']);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('Installing');
    expect(result.stdout).toContain("  - 'apps/tool'");
    expect(read(root, 'pnpm-workspace.yaml')).toBe('packages: [packages/*]\n');
  });

  it('should not give package.json a second list for a manager that reads no other file', () => {
    const root = pnpm({ 'package-lock.json': '{}' });
    const result = run(root, ['tool', '--dir', 'apps/tool', ...QUIET]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('a file npm does not read');
    expect(manifest(root, '.')).not.toHaveProperty('workspaces');
    expect(existsSync(join(root, 'apps'))).toBe(false);
  });

  it.each([
    ['in it', '.'],
    ['below it', 'work'],
  ])("should not count a home directory's own repository, run %s", (_, from) => {
    const home = tree({ '.git/HEAD': 'ref: refs/heads/main\n', 'work/keep': '' });
    const result = run(join(home, from), ['solo', '--pm', 'npm', ...QUIET], {
      HOME: home,
      USERPROFILE: home,
    });

    expect(result.status).toBe(0);
    expect(existsSync(join(home, from, 'solo', '.git'))).toBe(true);
  });

  it('should refuse a --pm that is not the workspace manager', () => {
    const root = pnpm();
    const result = run(root, ['tool', '--dir', 'packages/tool', '--pm', 'npm', ...QUIET]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('uses pnpm');
    expect(existsSync(join(root, 'packages', 'tool'))).toBe(false);
  });

  it('should make a standalone project with --no-workspace, and no repository in one', () => {
    const root = pnpm({ '.git/HEAD': 'ref: refs/heads/main\n' });
    const result = run(root, ['solo', '--no-workspace', '--pm', 'pnpm', ...QUIET]);

    expect(result.status).toBe(0);
    expect(read(root, 'pnpm-workspace.yaml')).toBe(YAML);
    expect(existsSync(join(root, 'solo', '.github', 'workflows', 'release.yml'))).toBe(true);
    expect(existsSync(join(root, 'solo', '.git'))).toBe(false);
    expect(result.stdout).toContain('pnpm install --ignore-workspace');
  });
});

describe('sigil new in the other workspaces', { timeout: SPAWNED }, () => {
  it('should add to `workspaces` without reformatting package.json', () => {
    const root = npm();
    const result = run(root, ['tool', '--dir', 'apps/tool', ...QUIET]);

    expect(result.status).toBe(0);
    expect(read(root, 'package.json')).toBe(
      '{\n  "name": "acme-root",\n  "workspaces": ["packages/*", "apps/tool"]\n}\n'
    );
    expect(result.stdout).toContain('npm run dev -- --help');
  });

  it('should add to the object form of `workspaces`', () => {
    const root = tree({
      'bun.lock': '',
      'package.json': { workspaces: { catalog: {}, packages: ['packages/*'] } },
    });
    const result = run(root, ['tool', '--dir', 'apps/tool', ...QUIET]);

    expect(result.status).toBe(0);
    expect(manifest(root, '.').workspaces).toEqual({
      catalog: {},
      packages: ['packages/*', 'apps/tool'],
    });
    expect(result.stdout).toContain('bun run dev --help');
  });

  it.each([
    ['beside `workspaces` in package.json', { workspaces: ['packages/*'] }],
    ['alone', { name: 'acme-root' }],
  ])('should edit vlt.json, which vlt reads over package.json: %s', (_, packageJson) => {
    const root = tree({
      'package.json': packageJson,
      'vlt.json': '{\n  "workspaces": "packages/*"\n}\n',
    });
    const result = run(root, ['tool', '--dir', 'apps/tool', ...QUIET]);

    expect(result.status).toBe(0);
    expect(JSON.parse(read(root, 'vlt.json')).workspaces).toEqual(['packages/*', 'apps/tool']);
    expect(manifest(root, '.')).toEqual(packageJson);
    expect(result.stdout).toContain('vlt run dev -- --help');
  });

  it('should ask which manager rather than guess, when nothing says', () => {
    const root = tree({ 'package.json': { workspaces: ['packages/*'] } });
    const bin = tree({});
    for (const name of ['npm', 'bun']) {
      writeExecutable(join(bin, process.platform === 'win32' ? `${name}.cmd` : name), '');
    }
    const path = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
    const result = run(root, ['tool', '--dir', 'packages/tool', ...QUIET], { [path]: bin });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--pm <npm|bun>');
  });

  it.each([
    ['Yarn 2 and later, by default', { '.yarnrc.yml': '' }],
    [
      'a .pnp.cjs, whatever the version',
      { '.pnp.cjs': '', 'package.json': { packageManager: 'yarn@1.22.22', workspaces: ['a/*'] } },
    ],
  ])("should refuse Yarn Plug'n'Play: %s", (_, files) => {
    const root = tree({
      'package.json': { packageManager: 'yarn@4.0.0', workspaces: ['packages/*'] },
      ...files,
    });
    const result = run(root, ['tool', '--dir', 'packages/tool', ...QUIET]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nodeLinker: node-modules');
    expect(existsSync(join(root, 'packages'))).toBe(false);
  });

  it('should write the files for a Yarn workspace and leave Yarn to the reader', () => {
    const root = tree({
      '.yarnrc.yml': 'nodeLinker: node-modules\n',
      'package.json': { packageManager: 'yarn@4.0.0', workspaces: ['packages/*'] },
    });
    const result = run(root, ['tool', '--dir', 'packages/tool', '--yes']);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('Installing');
    expect(result.stdout).toContain('yarn install\n  yarn run dev --help');
  });
});

/**
 * The install is the one thing run at the root, so it is checked with a manager that only
 * writes down where it was started and with what.
 */
describe('the install', { timeout: SPAWNED }, () => {
  function fake(name: string): { env: Record<string, string>; log: () => string } {
    const bin = tree({});
    const log = join(bin, 'log');
    writeExecutable(
      join(bin, process.platform === 'win32' ? `${name}.cmd` : name),
      process.platform === 'win32'
        ? `@echo off\r\n>>"${log}" echo %CD%;%*\r\n`
        : `#!/bin/sh\necho "$PWD;$*" >> '${log}'\n`
    );
    const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
    return {
      env: { [key]: `${bin}${delimiter}${process.env[key]}` },
      log: () => readFileSync(log, 'utf-8').trim(),
    };
  }

  it("should run once, at the workspace's root, with its manager", () => {
    const root = npm();
    const npmFake = fake('npm');
    const result = run(root, ['tool', '--dir', 'packages/tool', '--yes'], npmFake.env);

    expect(result.status).toBe(0);
    const [cwd, args] = npmFake.log().split(';') as [string, string];
    expect(npmFake.log().split('\n')).toHaveLength(1);
    expect(existsSync(join(cwd, 'package-lock.json'))).toBe(true);
    expect(args.trim()).toBe('install');
  });

  it('should keep a standalone pnpm project out of the workspace around it', () => {
    const root = pnpm();
    const pnpmFake = fake('pnpm');
    const result = run(
      root,
      ['solo', '--no-workspace', '--no-git', '--pm', 'pnpm', '--yes'],
      pnpmFake.env
    );

    expect(result.status).toBe(0);
    expect(pnpmFake.log()).toMatch(/solo;install --ignore-workspace$/);
  });
});

/** The questions, over the faked terminal `completion-install-tty.test.ts` uses. */
function prompted(
  cwd: string,
  args: readonly string[],
  keys: readonly string[]
): Promise<{ code: number | null; out: string }> {
  return new Promise((settle, fail) => {
    const child = spawn(process.execPath, ['--import', TTY_PRELOAD, cli, 'new', ...args], {
      cwd,
      env: { ...process.env, COLUMNS: '100', NO_COLOR: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (c: Buffer) => void (out += c.toString()));
    child.stderr.on('data', (c: Buffer) => void (out += c.toString()));
    child.on('error', fail);
    child.on('close', (code) => settle({ code, out }));
    typeKeys(child, keys);
  });
}

describe('the questions in a workspace', { timeout: SPAWNED }, () => {
  const ASKED = ['--lang', 'ts', '--layout', 'multi', '--no-tui', '--no-install'];

  it('should ask where and what to call it, and nothing the workspace has answered', async () => {
    const root = pnpm({
      '.oxlintrc.json': '{}',
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n  - apps/*\n',
    });
    // down to `apps/cli/`, then Enter for the suggested name of the executable
    const { code, out } = await prompted(root, ['@acme/cli', ...ASKED], ['\u001b[B', '\r', '\r']);

    expect(out).toContain('Where should it go?');
    expect(out).not.toContain('package manager');
    expect(out).not.toContain('Which linter');
    expect(code).toBe(0);
    expect(manifest(root, 'apps/cli').bin).toEqual({ acme: './dist/acme.mjs' });
  });

  it('should not offer a directory the workspace leaves out', async () => {
    const root = pnpm({
      '.oxlintrc.json': '{}',
      'pnpm-workspace.yaml':
        "packages:\n  - packages/*\n  - apps/*\n  - '!packages/tool'\n  - '!cli'\n",
    });
    // from `packages/`, where the directory itself would come first and `cli/` after the globs
    const { code, out } = await prompted(join(root, 'packages'), ['tool', ...ASKED], ['\r']);

    expect(out).toContain('apps/tool/');
    expect(out).not.toContain('packages/tool/');
    expect(out).not.toContain('cli/');
    expect(code).toBe(0);
    expect(manifest(root, 'apps/tool').name).toBe('tool');
  });

  it('should refuse a typed directory the workspace leaves out, at the prompt', async () => {
    const root = pnpm({
      '.oxlintrc.json': '{}',
      'pnpm-workspace.yaml': "packages:\n  - packages/*\n  - '!packages/tool'\n",
    });
    // `cli/` is the first choice and `another path` the second; Ctrl-U clears the refused one
    const keys = ['\u001b[B', '\r', 'packages/tool', '\r', '\u0015', 'packages/other', '\r'];
    const { code, out } = await prompted(root, ['tool', ...ASKED], keys);

    expect(out).toContain('packages/tool is left out of the workspace');
    expect(code).toBe(0);
    expect(existsSync(join(root, 'packages', 'tool'))).toBe(false);
    expect(manifest(root, 'packages/other').name).toBe('tool');
  });

  it('should leave the file alone and print the line when the edit is declined', async () => {
    const root = pnpm();
    const { code, out } = await prompted(
      root,
      ['tool', '--dir', 'apps/tool', ...ASKED, '--linter', 'none'],
      ['n']
    );

    expect(code).toBe(0);
    expect(out).toContain('Add "apps/tool" to pnpm-workspace.yaml?');
    expect(out).toContain("  - 'apps/tool'");
    expect(read(root, 'pnpm-workspace.yaml')).toBe(YAML);
    expect(existsSync(join(root, 'apps', 'tool', 'package.json'))).toBe(true);
  });
});
