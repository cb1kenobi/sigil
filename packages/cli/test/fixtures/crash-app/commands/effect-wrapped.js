import { effect, setErrorHandler, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Wraps the effect error handler, over an effect that an event listener flushes',
  run() {
    // an app that logs what its effects threw and then leaves the report to the default
    const previous = setErrorHandler((error) => {
      process.stdout.write('heard\n');
      previous(error);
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
