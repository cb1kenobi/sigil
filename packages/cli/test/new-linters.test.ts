import { scaffold, type ScaffoldOptions } from '../src/scaffold/index.ts';
import { REMOVAL_TIMEOUT, removeTempDir, tempDir } from './temp.ts';
import { spawn } from 'node:child_process';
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
 * names below are what a run prints. Measured at 8 to 20 seconds
 * for the whole file against an empty npm cache (the cases run concurrently, and
 * share one cache, so the registry is asked once per package). It installs what
 * the scaffold's caret ranges resolve to **on the day**, which is the point and
 * the cost: a new rule in a new `eslint` that flags a template turns this red with
 * no commit to blame, and it is meant to, since a new app installs the same.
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

const CASES: readonly Case[] = (['eslint', 'biome', 'oxlint'] as const).flatMap((linter) => [
  ...LANGUAGES.flatMap((language) =>
    SHAPES.map((shape) => ({
      name: `${linter}, ${language}, ${shape.name}`,
      options: { ...shape.options, language, linter },
    }))
  ),
  // the files that differ by manager are the release workflow and the dependabot
  // config, and biome formats YAML
  ...(linter === 'biome' ? (['pnpm', 'vlt'] as const) : []).map((manager) => ({
    name: `${linter}, ts, a plain app, with ${manager}`,
    options: { language: 'ts' as const, linter, manager },
  })),
]);

/** How long vitest gives one case before it calls it hung. */
const TEST_TIMEOUT = 120_000;

/**
 * How long one case's three commands may take **together**, which ends before
 * `TEST_TIMEOUT` does. Each command used to have 100 s of its own under a 120 s
 * test, so an install that took 90 s and a lint that hung put vitest's timeout
 * first: the test was failed, `onTestFinished` removed the app's directory, and
 * the lint went on running in it until its own timer came round. A deadline the
 * commands share, with time left over to end the process and report it, puts the
 * kill first whatever the install took.
 */
const BUDGET = TEST_TIMEOUT - 15_000;

/** What a process printed and how it ended. */
interface Ran {
  readonly output: string;
  readonly status: number;
}

/**
 * Runs a command to its end, whatever its exit code, or until `deadline`.
 *
 * At the deadline the command's whole **process group** is killed, not only the
 * process: `npm run lint` is npm with the linter under it, and killing npm alone
 * leaves the linter running and holding the output pipes open, so this would go
 * on waiting for it. `detached` is what gives the command a group of its own, and
 * it is `spawn()` rather than `execFile()` because `execFile()` does not pass
 * `detached` on: measured on node 26, its child stays in this process's group and
 * `process.kill(-pid)` is `ESRCH`. The cost is that a Ctrl-C at the terminal does
 * not reach a command that is running, which then ends on its own; the file is
 * skipped on Windows, where a negative pid means nothing.
 */
function exec(
  file: string,
  args: string[],
  cwd: string,
  cache: string,
  deadline: number
): Promise<Ran> {
  return new Promise((done) => {
    let expired = false;
    let output = '';
    const child = spawn(file, args, {
      cwd,
      detached: true,
      env: {
        ...process.env,
        // a registry cache of the test's own, shared by every case: nothing
        // here writes to the developer's
        npm_config_cache: cache,
        npm_config_fund: 'false',
        npm_config_update_notifier: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.setEncoding('utf-8').on('data', (chunk: string) => (output += chunk));
    child.stderr.setEncoding('utf-8').on('data', (chunk: string) => (output += chunk));

    const timer = setTimeout(
      () => {
        expired = true;
        try {
          process.kill(-(child.pid as number), 'SIGKILL');
        } catch {
          // the group has already gone
        }
      },
      Math.max(0, deadline - Date.now())
    );

    const end = (status: number, more = ''): void => {
      clearTimeout(timer);
      const ended = expired
        ? `\n(killed: the case's ${BUDGET / 1000} s for all three commands ran out)`
        : '';
      done({ output: `${output}${more}${ended}`, status });
    };
    child.on('error', (error) => end(1, `\n${String(error)}`));
    child.on('close', (code) => end(code ?? 1));
  });
}

describe.skipIf(!enabled).concurrent('a scaffolded linter, installed and run', () => {
  // removed when the file ends, like every directory `tempDir()` makes: the
  // `afterAll` in `test/setup.ts` runs for this file too. Not removed by a case,
  // since every case reads it
  const cache = enabled ? tempDir('sigil-lint-npm-cache-') : '';
  const own = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf-8')) as {
    devDependencies: Record<string, string>;
  };

  it.for(CASES)(
    'should pass its own lint script and fail it on a file of each extension: $name',
    { timeout: TEST_TIMEOUT },
    async ({ options }, { onTestFinished }) => {
      const deadline = Date.now() + BUDGET;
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

      // what a vlt install leaves beside the manifest: compact, which Biome would
      // format where it leaves `package-lock.json` and `pnpm-lock.yaml` alone
      writeFileSync(join(dir, 'vlt-lock.json'), '{"lockfileVersion":0,"nodes":{}}\n');

      const installed = await exec(
        'npm',
        ['install', '--ignore-scripts', '--no-audit'],
        dir,
        cache,
        deadline
      );
      expect(installed.status, installed.output).toBe(0);

      const fresh = await exec('npm', ['run', 'lint'], dir, cache, deadline);
      expect(fresh.status, `the app as scaffolded fails its own lint:\n${fresh.output}`).toBe(0);

      // one defect per extension the language writes. `tsx` and `jsx` are in
      // every app of their language whether or not it has a component, because
      // an app's first `.tsx` is written by its author and has to be linted
      // each under a name that is not a prefix of another's: `defect.ts` is inside
      // `defect.tsx`, so a config that missed `.ts` would still have been "named"
      const extensions = language === 'ts' ? ['ts', 'tsx'] : ['js', 'jsx'];
      for (const extension of extensions) {
        writeFileSync(join(dir, 'src', `defect-${extension}.${extension}`), 'debugger;\n');
      }
      const broken = await exec('npm', ['run', 'lint'], dir, cache, deadline);
      expect(broken.status, `a \`debugger\` was not noticed:\n${broken.output}`).not.toBe(0);
      for (const extension of extensions) {
        expect(broken.output, `defect-${extension}.${extension} was never linted`).toContain(
          `defect-${extension}.${extension}`
        );
      }
    }
  );
});
