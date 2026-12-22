import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  // the runtime stays an import, as in every sibling package, and so does node-pty: it is
  // JavaScript around a native binary that is found beside it, which nothing can inline
  deps: { neverBundle: ['@ttylabs/sigil', '@lydell/node-pty'] },
  // one entry, one subpath, as in the config stores
  entry: { index: './src/index.ts' },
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
