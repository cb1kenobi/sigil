import { spacedDecrypt } from '../spaced-decrypt.js';

export default {
  desc: 'Makes a decrypt in the call, runs it to the end there, and starts it again from a listener',
  async run() {
    const { decrypt, fail } = spacedDecrypt();
    await decrypt.start().done;
    // started again from the emitter `index.ts` made, where no call is running
    globalThis.crashAppEmitter.once('data', () => {
      decrypt.start();
      fail();
    });
  },
};
