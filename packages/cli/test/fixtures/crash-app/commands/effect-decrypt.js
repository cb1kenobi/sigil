import { fakeTerminal } from '../fake-terminal.js';
import { createDecrypt } from '@ttylabs/sigil/components/decrypt';
import { State, effect } from '@ttylabs/sigil/signals';

export default {
  desc: 'Starts a decrypt from an effect an event listener re-ran, over a screen that then fails',
  run() {
    let failing = false;
    const { terminal } = fakeTerminal({
      onWrite() {
        if (failing) {
          throw new Error('[SIGIL_SECRET] a pipe of the app author broke');
        }
      },
    });
    const go = new State(false);
    effect(() => {
      if (go.get()) {
        // nothing to hide, so it finishes on its first frame and queues its teardown
        createDecrypt({
          onError: (error) => {
            throw error;
          },
          terminal,
          text: ' ',
        }).start();
        failing = true;
      }
    });
    // started from the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => go.set(true));
  },
};
