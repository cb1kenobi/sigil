import { effect, setErrorHandler, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Wraps the effect error handler and calls the previous one from a timer',
  run() {
    // an app that hands the error on later, once the delivery is over (SIG-931)
    const previous = setErrorHandler((error) => {
      process.stdout.write('heard\n');
      setTimeout(() => previous(error), 10);
    });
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
