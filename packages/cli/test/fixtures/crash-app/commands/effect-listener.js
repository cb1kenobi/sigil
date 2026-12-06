import { effect, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Has a bug in an effect that an event listener flushes',
  run() {
    const count = new State(0);
    effect(() => {
      if (count.get() > 0) {
        throw new TypeError('[SIGIL_SECRET] an effect of the app author broke');
      }
    });
    // flushed from the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => count.set(1));
  },
};
