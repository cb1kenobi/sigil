import { defineConfig, type ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  test: {
    allowOnly: true,
    coverage: {
      include: ['src/**/*.ts'],
      reporter: ['html', 'lcov', 'text'],
    },
    environment: 'node',
    globals: false,
    include: ['test/**/*.test.ts'],
    // a process per file rather than a thread: a pty is a native module and a forked
    // child, and an app holds one on its main thread, which is what this measures
    pool: 'forks',
    reporters: ['verbose'],
    setupFiles: ['../sigil/test/timeout-report.ts'],
    silent: false,
    testTimeout: 15000,
    watch: false,
  },
});

export default config;
