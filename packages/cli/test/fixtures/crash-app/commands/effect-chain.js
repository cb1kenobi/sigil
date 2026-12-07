import { createEffects, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Has two scopes that write what the other reads, started by an event listener',
  run() {
    // two scopes, since the default one gives up in MAX_PASSES and not as a chain (SIG-930)
    const one = createEffects();
    const two = createEffects();
    const go = new State(false);
    const a = new State(0);
    const b = new State(0);
    one.effect(() => {
      if (go.get()) {
        a.set(b.get() + 1);
      }
    });
    two.effect(() => {
      if (go.get()) {
        b.set(a.get() + 1);
      }
    });
    // flushed from the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => go.set(true));
  },
};
