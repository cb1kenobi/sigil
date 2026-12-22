import { fakeTerminal } from '../fake-terminal.js';
import { textPrompt } from '@ttylabs/sigil/components';

export default {
  desc: 'Asks a prompt, whose last frame fails once an event listener has answered it',
  async run() {
    let breakNext = false;
    const { stdin, terminal } = fakeTerminal({
      onWrite(chunk) {
        // the first write with text in it after Enter, which is the answer's frame; the message
        // holds an `a` too but was written before
        if (breakNext && chunk.includes('a')) {
          breakNext = false;
          throw new TypeError('[SIGIL_SECRET] a pipe of the app author broke');
        }
      },
    });
    const answer = textPrompt({
      message: 'name?',
      onError: (error) => {
        throw error;
      },
      terminal,
    });
    // answered from the emitter `index.ts` made, after this call has returned, in two keys
    // because one chunk is one key
    globalThis.crashAppEmitter.once('data', () => {
      stdin.write('a');
      setTimeout(() => {
        breakNext = true;
        stdin.write('\r');
      }, 50);
    });
    await answer;
  },
};
