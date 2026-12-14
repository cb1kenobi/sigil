import { join } from 'node:path';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

/**
 * The config `test/timeout-report.test.ts` runs a vitest of its own with, over
 * the `*.fixture.ts` files beside it. They are not named `*.test.ts`, so no
 * package's own run picks them up, and every one of them fails on purpose.
 *
 * `SIGIL_TIMEOUT_REPORT_DIR` is a directory in the test's own temporary one, for
 * the results and for vite's cache, both of which would otherwise be written
 * into the working tree. The limits are short so that a stall costs a second
 * rather than ten, and `SIGIL_NO_TIMEOUT_REPORT` leaves the setup file out, which
 * is how the test asks whether having it changes any result.
 */
const scratch = process.env.SIGIL_TIMEOUT_REPORT_DIR ?? '';

const config: ViteUserConfig = defineConfig({
  cacheDir: join(scratch, 'cache'),
  test: {
    environment: 'node',
    hookTimeout: 300,
    include: ['*.fixture.ts'],
    pool: 'threads',
    reporters: [['json', { outputFile: join(scratch, 'results.json') }]],
    setupFiles: process.env.SIGIL_NO_TIMEOUT_REPORT ? [] : ['../../timeout-report.ts'],
    testTimeout: 300,
  },
});

export default config;
