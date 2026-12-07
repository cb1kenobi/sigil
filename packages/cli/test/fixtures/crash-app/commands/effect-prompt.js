import { fakeTerminal } from '../fake-terminal.js';
import { select } from '@ttylabs/sigil/components';

export default {
  desc: 'Asks a prompt as lines, whose last line fails once an event listener has answered it',
  async run() {
    const { stdin, terminal } = fakeTerminal({
      onWrite(chunk) {
        // what a line prompt writes once answered
        if (chunk.includes('Chosen')) {
          throw new TypeError('[SIGIL_SECRET] a pipe of the app author broke');
        }
      },
    });
    const answer = select({
      accessible: true,
      choices: ['a', 'b'],
      message: 'pick?',
      onError: (error) => {
        throw error;
      },
      terminal,
    });
    // answered from the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => stdin.write('1\r'));
    await answer;
  },
};
