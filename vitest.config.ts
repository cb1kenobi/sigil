import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  configDefaults,
  defineConfig,
  type TestProjectInlineConfiguration,
  type ViteUserConfig,
} from 'vitest/config';

/**
 * One vitest run over every package, rather than one vitest per package driven
 * by turbo.
 *
 * Turbo is the right tool for `build` and `type-check`: they are expensive, they
 * have a dependency order, and their output is cacheable. It is the wrong tool
 * for `test` here. Fanning tests out through it costs everything that makes a
 * test runner usable -- a path argument goes to every package at once and fails
 * in whichever has no such file, `--watch` starts two watchers with no TTY
 * between them, the strict environment drops `DEBUG` and `FORCE_COLOR`, and a
 * cached run replays fifteen hundred lines of output that look like a fresh one.
 * The whole suite runs in under a second, so there was never much cache to win.
 *
 * Each package keeps its own config; this only gathers them. An example has no
 * config of its own, and a directory project inherits nothing, so each example
 * is an inline project below -- the one place it is given the timeout report.
 * See "A test that timed out says how long it really took" in
 * `packages/sigil/src/testing/AGENTS.md`.
 */
const rootDir = dirname(fileURLToPath(import.meta.url));

/**
 * The one setup file. Its path is absolute because vitest resolves a setup file
 * from the project root, and an example's root is its own directory.
 * `SIGIL_NO_TIMEOUT_REPORT` is how the test of the file runs an example without
 * it; a normal run never sets it.
 */
const timeoutReport = join(rootDir, 'packages/sigil/test/timeout-report.ts');
const exampleSetup = process.env.SIGIL_NO_TIMEOUT_REPORT ? [] : [timeoutReport];

/** The manifest's name, which is the project name a directory project would have had. */
function exampleName(dir: string, fallback: string): string {
  const manifestPath = join(dir, 'package.json');
  if (!existsSync(manifestPath)) {
    return fallback;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown };
  return typeof manifest.name === 'string' && manifest.name !== '' ? manifest.name : fallback;
}

/**
 * One project per example directory. `extends: false` keeps the defaults a
 * directory project has. The default `extends` re-loads this file, and with
 * `SIGIL_TEST_DURATIONS` set that puts the durations reporter on the example,
 * which a directory project does not have. The name and the root are what the
 * `examples/*` glob used to resolve, and the setup file is the only thing added.
 * A config file in the directory is not read. `timeout-report.test.ts` fails
 * if one of the names `resolveDirectoryConfig` searches for appears there, so
 * whoever adds it decides rather than having this run ignore the file.
 */
function exampleProjects(setupFiles: string[]): TestProjectInlineConfiguration[] {
  const examples = join(rootDir, 'examples');
  return readdirSync(examples, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const dir = join(examples, name);
      const project: TestProjectInlineConfiguration = {
        extends: false,
        test: {
          name: exampleName(dir, name),
          root: dir,
          setupFiles,
        },
      };
      return project;
    });
}

/** The reporters this run asked for by environment variable, in the order they are listed. */
const extraReporters = [
  ...(process.env.SIGIL_TEST_DURATIONS ? ['./scripts/test-durations-reporter.mjs'] : []),
  ...(Number(process.env.SIGIL_TEST_STALL_MS) > 0 ? ['./scripts/test-stall-reporter.mjs'] : []),
];

const config: ViteUserConfig = defineConfig({
  test: {
    // coverage is workspace-global rather than per-project, so each package's
    // own `coverage.include` is silently ignored when the run comes through
    // here. Without this the report mixes in `packages/sigil/dist/*.mjs` --
    // minified bundle chunks nobody meant to measure -- and the aggregate
    // stops meaning anything
    coverage: {
      include: ['packages/*/src/**/*.ts'],
      reporter: ['html', 'lcov', 'text'],
    },
    // packages keep the config in their own directory. Examples are inline, one
    // per directory, so a file beside them (examples/AGENTS.md) is not a project
    // and is not read as a config. See the comment on exampleProjects()
    projects: ['packages/*', ...exampleProjects(exampleSetup)],
    // reporters of ours, beside whatever vitest would have used (its own default
    // list, which is the agent reporter under an agent and adds
    // `github-actions` on Actions), each only when a run asks for it by an
    // environment variable. CI asks for both. `SIGIL_TEST_DURATIONS` names a file
    // that keeps every test's duration, which the default reporter prints only
    // for a slow one (see "Every test's duration is kept in CI" in
    // packages/sigil/src/testing/AGENTS.md). `SIGIL_TEST_STALL_MS` ends a run
    // in which nothing has happened for that long and names the file it was
    // stuck in (SIG-1254; "A run that goes silent is ended, and says which
    // file", in the same file). A run that names neither has no `reporters`
    // key at all and is exactly the run it was
    ...(extraReporters.length > 0
      ? { reporters: [...configDefaults.reporters, ...extraReporters] }
      : {}),
    silent: false,
    watch: false,
  },
});

export default config;
