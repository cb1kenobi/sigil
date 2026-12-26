/* oxlint-disable no-dupe-keys, no-useless-computed-key -- the spellings are the point */
// A number and the string of it are one key, and the last one written wins (SIG-1510). Plain
// JavaScript, since TypeScript refuses a duplicate property and the runtime does not.
export default {
  name: 'numeric',
  baseDir: import.meta.dirname,
  // oxfmt-ignore
  commands: {
    build: './commands/one.js',
    1: './commands/one.js',
    '1': './commands/two.js',
    '16': './commands/one.js',
    0x10: './commands/two.js',
    '1000': './commands/one.js',
    1e3: './commands/two.js',
    '2': './commands/one.js',
    [2]: './commands/two.js',
    '3': './commands/one.js',
    3n: './commands/two.js',
    '4': './commands/one.js',
    4.0: './commands/two.js',
    7: './commands/two.js',
    nest: {
      commands: { '5': './commands/one.js', 5: './commands/two.js', 0b110: { path: './commands/two.js' } },
    },
  },
};
