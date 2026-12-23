import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  // a bin and no API, so there is no declaration to ship
  dts: false,
  // the toolchain is resolved at run time, so nothing of it is bundled
  entry: { index: './src/index.ts' },
  format: ['es'],
  minify: true,
  platform: 'node',
  tsconfig: './tsconfig.build.json',
});

export default config;
