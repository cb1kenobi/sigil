import { defineConfig, type ViteUserConfig } from 'vitest/config';

/**
 * The config `test/timeout-report.test.ts` runs a vitest of its own with, over
 * the `*.fixture.ts` files beside it. They are not named `*.test.ts`, so no
 * package's own run picks them up, and every one of them fails on purpose.
 *
 * `SIGIL_TIMEOUT_REPORT_JSON` is where the results go, a file the test names in its own
 * temporary directory because the reporter's default is a `.vitest` directory in the
 * working tree. The limits are short so that a stall costs a second rather than ten, and
 * `SIGIL_NO_TIMEOUT_REPORT` leaves the setup file out, which is how the test
 * asks whether having it changes any result.
 */
const config: ViteUserConfig = defineConfig({
  test: {
    environment: 'node',
    hookTimeout: 300,
    include: ['*.fixture.ts'],
    pool: 'threads',
    reporters: [['json', { outputFile: process.env.SIGIL_TIMEOUT_REPORT_JSON }]],
    setupFiles: process.env.SIGIL_NO_TIMEOUT_REPORT ? [] : ['../../timeout-report.ts'],
    testTimeout: 300,
  },
});

export default config;
