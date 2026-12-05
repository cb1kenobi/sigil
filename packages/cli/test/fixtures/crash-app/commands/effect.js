import { effect, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Has a bug in an effect, which is outside runApp()',
  run() {
    const count = new State(0);
    effect(() => {
      if (count.get() > 0) {
        throw new TypeError('[SIGIL_SECRET] an effect of the app author broke');
      }
    });
    count.set(1);
  },
};
