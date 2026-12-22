import { getFeature, setFeature } from '@ttylabs/sigil';
import * as sigil from '@ttylabs/sigil';
import { useFeature } from '@ttylabs/sigil/renderer';

export default {
  args: ['[who]', { desc: 'More', feature: 'zqVioletRelic9', name: '[more]' }],
  options: { '--tint': { desc: 'Tint', feature: 'zqVioletRelic9' } },
  async run() {
    const violet = getFeature('zqVioletRelic9');
    const named = sigil.getFeature(`zqVioletRelic9`);
    const amber = getFeature('zqAmberKeep');
    const cell = useFeature('zqVioletRelic9').get();

    let refused = 'no';
    try {
      setFeature('zqVioletRelic9', true);
    } catch (error) {
      refused = error.code ?? 'threw';
    }

    // the gated implementation is imported inside the branch that is gated, which is the shape the
    // docs ask for and the one a folded read leaves dead
    if (getFeature('zqVioletRelic9')) {
      const { heavy } = await import('../heavy.js');
      heavy();
    }

    // the same shape through the signal a component reads, which folds with its `.get()`
    if (useFeature('zqVioletRelic9').get()) {
      const { glow } = await import('../glow.js');
      glow();
    }

    process.stdout.write(
      `open ran violet=${violet} named=${named} amber=${amber} cell=${cell} refused=${refused}\n`
    );
  },
};
