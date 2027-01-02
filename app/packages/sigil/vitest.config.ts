import { defineConfig, type ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  test: {
    allowOnly: true,
    benchmark: {
      include: ['benchmark/**/*.bench.ts'],
    },
    coverage: {
      include: ['src/**/*.ts'],
      reporter: ['html', 'lcov', 'text'],
    },
    // read by every process a test spawns. pnpm and npm call
    // `module.enableCompileCache()` on startup, which writes
    // `node-compile-cache` into the tmpdir and nothing removes it. See "A
    // spawned tool's compile cache" in packages/sigil/src/testing/AGENTS.md
    env: { NODE_DISABLE_COMPILE_CACHE: '1' },
    environment: 'node',
    globals: false,
    include: ['test/**/*.test.ts'],
    // a worker thread gets node's 4 MB stack, and `test/signals/deep-chain.test.ts`
    // is written against it: its tests build chains whose read must run out of
    // stack, and its first test measures that the margin holds. Vitest has no
    // option to set a thread's stack size, so a change of pool is caught there
    // rather than prevented here
    pool: 'threads',
    reporters: ['verbose'],
    setupFiles: ['./test/setup.ts', './test/timeout-report.ts'],
    silent: false,
    testTimeout: 10000,
    watch: false,
  },
});

export default config;
