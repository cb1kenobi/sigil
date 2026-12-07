import { fakeTerminal } from '../fake-terminal.js';
import { createInput } from '@ttylabs/sigil/input';

export default {
  desc: 'Has a key binding that throws, pressed by an event listener',
  run() {
    const { stdin, terminal } = fakeTerminal();
    // `onError` that rethrows is what sends it to the router's own fallback
    const input = createInput({
      onError: (error) => {
        throw error;
      },
      terminal,
    });
    input.bind('x', () => {
      throw new TypeError('[SIGIL_SECRET] a key binding of the app author broke');
    });
    // pressed from the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => stdin.write('x'));
  },
};
