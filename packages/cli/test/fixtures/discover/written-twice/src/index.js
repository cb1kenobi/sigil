/* oxlint-disable no-dupe-keys -- the duplicates are the point */
// Keys written twice in one object literal, which JavaScript reads as the last
// spelling (SIG-1473). Plain JavaScript, since TypeScript refuses a duplicate
// property and the runtime does not.
export default {
  name: 'twice',
  baseDir: import.meta.dirname,
  features: { legacyAuth: {}, newDeploy: {} },
  commands: {
    // a package names itself, by the last `name` its module writes
    pkg: './pkg',
    // the same key twice is the last declaration, listed where the first was
    tool: { name: 'build', path: './commands/build.js' },
    other: './commands/other.js',
    tool: { name: 'compile', path: './commands/compile.js' },
    ship: './commands/ship.js',
  },
};
