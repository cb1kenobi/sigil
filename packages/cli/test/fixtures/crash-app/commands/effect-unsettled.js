import { effect, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Has two effects that write what the other reads, started by an event listener',
  run() {
    const go = new State(false);
    const a = new State(0);
    const b = new State(0);
    effect(() => {
      if (go.get()) {
        b.set(a.get() + 1);
      }
    });
    effect(() => {
      if (go.get()) {
        a.set(b.get() + 1);
      }
    });
    // flushed from the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => go.set(true));
  },
};
