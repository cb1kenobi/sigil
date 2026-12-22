import { getFeature } from '@ttylabs/sigil';

export default {
  options: { '--turbo': { desc: 'Go faster', feature: 'zqTurbo' } },
  run({ argv }) {
    process.stdout.write(
      `open ran turbo=${argv.turbo} beta=${getFeature('zqBeta')} turboFeature=${getFeature('zqTurbo')}\n`
    );
  },
};
