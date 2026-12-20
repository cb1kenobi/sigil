import { defineConfig } from 'vitest/config';

// Correctness tests only. The numbers come from `scripts/run.mjs`, not from
// `vitest bench`: see AGENTS.md for why.
export default defineConfig({
  test: {
    // a spawn test starts real processes, which a loaded machine makes slow
    testTimeout: 60_000,
    include: ['lib/**/*.test.mjs', 'scripts/**/*.test.mjs', 'suites/**/*.test.mjs'],
  },
});
