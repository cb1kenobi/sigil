/* oxlint-disable no-dupe-keys, no-useless-computed-key, unicorn/no-useless-spread -- the spellings are the point */
// A command's name repeated by a computed key and by a spread (SIG-1491). Plain
// JavaScript, since TypeScript refuses a duplicate property and the runtime does not.
const more = { deploy: './commands/spread.js' };

export default {
  name: 'computed',
  baseDir: import.meta.dirname,
  features: { beta: {} },
  commands: {
    build: './commands/one.js',
    ['build']: './commands/two.js',
    [`ship`]: { ['desc']: 'ship it', ['path']: './commands/ship.js' },
    ['gated']: { ['feature']: 'beta', path: './commands/one.js' },
    deploy: { feature: 'beta', path: './commands/one.js' },
    ...more,
    ...{ literal: './commands/literal.js' },
  },
};
