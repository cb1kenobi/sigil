import { scaffold, type ScaffoldOptions } from '../src/scaffold/index.ts';
import { REMOVAL_TIMEOUT, removeTempDir, tempDir } from './temp.ts';
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A scaffolded linter, installed and run on the app that was scaffolded with it
 * (SIG-1109).
 *
 * What `new.test.ts` checks is that a config file exists and that the manifest
 * names the tool its script runs. That is a claim about text, and every defect
 * this file is for was one the text could not show: an eslint config that read
 * `process` as an undefined global in the app's own first command, one that
 * matched no `.ts`, `.tsx` or `.jsx` file at all and so linted nothing, and a
 * `biome check .` that failed a fresh app on its own formatter. Each of them was
 * a green suite over an app whose `npm run lint` exited 1 or linted nothing.
 *
 * So each case is scaffolded, installed from the registry with npm, and its
 * `lint` script is run -- first on the app as written, which has to pass, and
 * then with a file added per extension the language writes, holding
 * `debugger;`, which has to fail and **name every one of them**. The second half
 * is what says the config matches the files and is not merely quiet: a config
 * that matches nothing passes the first half for ever.
 *
 * ## What is installed, and what is not
 *
 * The linter's own devDependencies and the app's `typescript` and `@types/node`.
 * `@ttylabs/sigil`, `@ttylabs/cli` and `vitest` are left out of the manifest
 * before the install: the lint script reads none of them, neither linter here
 * is type-aware, and a scaffold that links the packages it resolves is what
 * `new-tui.test.ts` already does for the half that builds and runs.
 *
 * ## The gate
 *
 * A real install needs the network and a registry, which no other test in this
 * package does, so it runs where that is the point: **on the Linux jobs in CI**,
 * where `CI` is set, and anywhere else when `SIGIL_TEST_LINTERS` is. Windows is
 * out whatever is set, since it is the one platform where `npm` is a `.cmd` that
 * node will not execute without a shell, and the scaffold's output does not
 * differ there. It is a skip that says so rather than a quiet pass, and the
 * names below are what a run prints. Measured at about two seconds per case
 * against a warm npm cache, and every case shares one cache, so the registry is
 * asked once per package.
 */

const here = dirname(fileURLToPath(import.meta.url));

const enabled =
  process.platform !== 'win32' &&
  ((process.env.CI !== undefined && process.platform === 'linux') ||
    process.env.SIGIL_TEST_LINTERS !== undefined);

/** One scaffold, and what it is called in the report. */
interface Case {
  readonly name: string;
  readonly options: Partial<ScaffoldOptions>;
}

const LANGUAGES = ['js', 'ts'] as const;

/**
 * What each linter is run over: a plain app, the full-screen one in JSX, and the
 * same in the `ui` tag with a single layout, so every extension the scaffold writes
 * -- `.js`, `.jsx`, `.ts`, `.tsx` -- is in one case or another.
 */
const SHAPES: readonly { readonly name: string; readonly options: Partial<ScaffoldOptions> }[] = [
  { name: 'a plain app', options: {} },
  { name: 'a full-screen app in JSX', options: { tui: { at: 'command', command: 'ops' } } },
  {
    name: 'a full-screen app in the ui tag, in one layout',
    options: { layout: 'single', syntax: 'ui', tui: { at: 'root' } },
  },
];

const CASES: readonly Case[] = (['eslint', 'biome'] as const).flatMap((linter) => [
  ...LANGUAGES.flatMap((language) =>
    SHAPES.map((shape) => ({
      name: `${linter}, ${language}, ${shape.name}`,
      options: { ...shape.options, language, linter },
    }))
  ),
  // the other two files that differ by manager are the release workflow and the
  // dependabot config, and biome formats YAML
  ...(['pnpm', 'vlt'] as const).map((manager) => ({
    name: `${linter}, ts, a plain app, with ${manager}`,
    options: { language: 'ts' as const, linter, manager },
  })),
]);

/** What a process printed and how it ended. */
interface Ran {
  readonly output: string;
  readonly status: number;
}

/** Runs a command to its end, whatever its exit code. */
function exec(file: string, args: string[], cwd: string, cache: string): Promise<Ran> {
  return new Promise((done) => {
    execFile(
      file,
      args,
      {
        cwd,
        env: {
          ...process.env,
          // a registry cache of the test's own, shared by every case: nothing
          // here writes to the developer's
          npm_config_cache: cache,
          npm_config_fund: 'false',
          npm_config_update_notifier: 'false',
        },
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const code = (error as { code?: number | string } | null)?.code;
        done({
          output: `${stdout}${stderr}`,
          status: error === null ? 0 : typeof code === 'number' ? code : 1,
        });
      }
    );
  });
}

describe.skipIf(!enabled).concurrent('a scaffolded linter, installed and run', () => {
  const cache = enabled ? tempDir('sigil-lint-npm-cache-') : '';
  const own = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf-8')) as {
    devDependencies: Record<string, string>;
  };

  it.for(CASES)(
    'should pass its own lint script and fail it on a file of each extension: $name',
    { timeout: 120_000 },
    async ({ options }, { onTestFinished }) => {
      const dir = tempDir('sigil-lint-app-');
      onTestFinished(() => removeTempDir(dir), REMOVAL_TIMEOUT);

      const language = options.language as 'js' | 'ts';
      for (const entry of scaffold({
        language,
        layout: 'multi',
        linter: 'eslint',
        manager: 'npm',
        name: 'demo',
        version: '0.0.1',
        versions: own.devDependencies,
        ...options,
      })) {
        mkdirSync(dirname(join(dir, entry.path)), { recursive: true });
        writeFileSync(join(dir, entry.path), entry.contents);
      }

      // the manifest as the scaffold wrote it, less what the lint script does
      // not read and a registry would have to serve for no reason
      const manifestPath = join(dir, 'package.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
        dependencies?: unknown;
        devDependencies: Record<string, string>;
        packageManager?: unknown;
        peerDependencies?: unknown;
      };
      for (const dep of ['@ttylabs/cli', 'vitest']) {
        delete manifest.devDependencies[dep];
      }
      delete manifest.dependencies;
      delete manifest.packageManager;
      delete manifest.peerDependencies;
      writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);

      const installed = await exec(
        'npm',
        ['install', '--ignore-scripts', '--no-audit'],
        dir,
        cache
      );
      expect(installed.status, installed.output).toBe(0);

      const fresh = await exec('npm', ['run', 'lint'], dir, cache);
      expect(fresh.status, `the app as scaffolded fails its own lint:\n${fresh.output}`).toBe(0);

      // one defect per extension the language writes. `tsx` and `jsx` are in
      // every app of their language whether or not it has a component, because
      // an app's first `.tsx` is written by its author and has to be linted
      const extensions = language === 'ts' ? ['ts', 'tsx'] : ['js', 'jsx'];
      for (const extension of extensions) {
        writeFileSync(join(dir, 'src', `defect.${extension}`), 'debugger;\n');
      }
      const broken = await exec('npm', ['run', 'lint'], dir, cache);
      expect(broken.status, `a \`debugger\` was not noticed:\n${broken.output}`).not.toBe(0);
      for (const extension of extensions) {
        expect(broken.output, `defect.${extension} was never linted`).toContain(
          `defect.${extension}`
        );
      }
    }
  );
});
