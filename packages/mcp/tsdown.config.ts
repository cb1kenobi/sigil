import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  // the runtime stays an import, which is the call every package that depends
  // on it makes: an app already has `@ttylabs/sigil`, and inlining it would ship
  // a second copy whose `main()` and registries are not the app's
  deps: { neverBundle: ['@ttylabs/sigil'] },
  entry: { index: './src/index.ts', protocol: './src/protocol.ts' },
  format: ['es'],
  minify: true,
  // tsdown 0.23.11 turned this off by default, which keeps the full name of every
  // binding one chunk imports from another: about 5% more bytes in every minified
  // chunk, read by nobody. On is what rolldown does for a minified build.
  outputOptions: { minifyInternalExports: true },
  platform: 'node',
  tsconfig: './tsconfig.build.json',
});

export default config;
