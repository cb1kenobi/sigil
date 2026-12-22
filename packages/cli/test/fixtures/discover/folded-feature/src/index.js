// Features a build folds out of the code (SIG-1368). `zqVioletRelic9` is a name that occurs
// nowhere else in this repository, so a test can ask whether a byte of what a build wrote holds it;
// `zqAmberKeep` is the one nobody settles
export default {
  name: 'foldapp',
  baseDir: import.meta.dirname,
  features: { zqAmberKeep: { default: true }, zqVioletRelic9: { desc: 'Work in progress' } },
  options: {
    '--amber': { desc: 'Amber', feature: 'zqAmberKeep' },
    '--violet': { desc: 'Violet', feature: 'zqVioletRelic9' },
  },
  commands: {
    inline: {
      desc: 'Inline and gated',
      feature: 'zqVioletRelic9',
      run() {
        process.stdout.write('VIOLET_INLINE_MARKER\n');
      },
    },
    open: { desc: 'Always', path: './commands/open.js' },
    violet: {
      desc: 'Only with the feature',
      feature: 'zqVioletRelic9',
      path: './commands/violet.js',
    },
  },
};
