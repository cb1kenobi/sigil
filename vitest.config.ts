import { configDefaults, defineConfig, type ViteUserConfig } from 'vitest/config';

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
 * Each package keeps its own config; this only gathers them.
 */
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
    // each example is a project of its own, so its tests run under its own
    // name with nothing to configure. The markdown beside them has to be
    // excluded by name: a glob that matches a file is read as a config file,
    // and vitest refuses `examples/AGENTS.md` as one rather than skipping it
    projects: ['packages/*', 'examples/*', '!examples/*.md'],
    // a second reporter, beside whatever vitest would have used (its own default
    // list, which is the agent reporter under an agent and adds
    // `github-actions` on Actions), only when a run asks for it by naming a
    // file. CI does, to keep every test's duration, which the
    // default reporter prints only for a slow one. See "Every test's duration
    // is kept in CI" in packages/sigil/src/testing/AGENTS.md
    ...(process.env.SIGIL_TEST_DURATIONS
      ? { reporters: [...configDefaults.reporters, './scripts/test-durations-reporter.mjs'] }
      : {}),
    silent: false,
    watch: false,
  },
});

export default config;
