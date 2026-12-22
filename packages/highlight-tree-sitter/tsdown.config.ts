import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  // the runtime stays an import, like the sibling packages; the parser and the
  // grammar package are dependencies this manifest declares, so npm installs
  // them and inlining would ship a second copy to an app that also uses one
  deps: { neverBundle: ['@ttylabs/sigil', 'tree-sitter-wasm', 'web-tree-sitter'] },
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
