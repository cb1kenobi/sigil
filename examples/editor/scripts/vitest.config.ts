import { defineConfig, type ViteUserConfig } from 'vitest/config';

/**
 * What runs `row.ts`, which is not a test and so is not in what `pnpm test`
 * finds: `vitest run --config scripts/vitest.config.ts` from `examples/editor`,
 * which `measure.ts` does. Vitest is what reads the JSX, since node does not.
 */
const config: ViteUserConfig = defineConfig({
  test: {
    include: ['scripts/row.ts'],
    // a 50,000-line file, forty keys and the frames that draw them
    testTimeout: 120_000,
  },
});

export default config;
