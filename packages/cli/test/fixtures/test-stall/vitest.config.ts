import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

/**
 * The config `test/test-stall.test.ts` runs a vitest of its own with, over the
 * `*.fixture.ts` files beside it. They are not named `*.test.ts`, so no package's
 * own run picks them up.
 *
 * The reporter is listed here whatever the environment says, which is not what the
 * root `vitest.config.ts` does: this is the config of a run whose point is the
 * reporter, and the root's decision is asked of the root config directly.
 * `SIGIL_TEST_STALL_CACHE` keeps vite's cache out of the working tree.
 */
const reporter = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../scripts/test-stall-reporter.mjs'
);

/** The setup file every project has, which is what writes down the test a worker is in. */
const timeoutReport = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../sigil/test/timeout-report.ts'
);

const config: ViteUserConfig = defineConfig({
  cacheDir: process.env.SIGIL_TEST_STALL_CACHE ?? '',
  test: {
    environment: 'node',
    include: ['*.fixture.ts'],
    name: 'test-stall-fixture',
    pool: 'threads',
    reporters: ['default', reporter],
    setupFiles: [timeoutReport],
  },
});

export default config;
