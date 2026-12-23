import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  // the toolchain is resolved at run time and never bundled
  // a bin and no API, so there is no declaration to ship
  dts: false,
  entry: { index: './src/index.ts' },
  format: ['es'],
  minify: true,
  platform: 'node',
  tsconfig: './tsconfig.build.json',
});

export default config;
