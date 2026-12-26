/* oxlint-disable no-dupe-keys -- the duplicates are the point */
// `feature` written twice, or written over a spread's, is the last one: the
// build drops the gate of a feature it settles on, and must not uncover the
// earlier one (SIG-1473)
const shared = { feature: 'legacyAuth' };

export default {
  options: {
    '--turbo': { feature: 'legacyAuth', feature: 'newDeploy' },
    '--spread': { ...shared, feature: 'newDeploy' },
  },
  run({ argv }) {
    console.log(JSON.stringify({ turbo: argv.turbo, spread: argv.spread }));
  },
};
