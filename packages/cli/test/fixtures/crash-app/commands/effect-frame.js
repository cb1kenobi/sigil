import { fakeTerminal } from '../fake-terminal.js';
import { box, text } from '@ttylabs/sigil/element';
import { createEffect, render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Has a frame handler that throws, for a frame an event listener asked for',
  run() {
    const { terminal } = fakeTerminal();
    const n = new State(0);
    const view = render(
      () => {
        const line = text('');
        createEffect(() => void line.setText(`n=${n.get()}`));
        return box({}, line);
      },
      {
        // rethrowing is what sends it to the renderer's own fallback
        onError: (error) => {
          throw error;
        },
        terminal,
      }
    );
    view.onFrame(() => {
      throw new TypeError('[SIGIL_SECRET] a frame handler of the app author broke');
    });
    // the frame timer is unref'd, and what keeps a real app running is its stdin
    const alive = setInterval(() => {}, 50);
    // the next frame is asked for by the emitter `index.ts` made, after this call has returned
    globalThis.crashAppEmitter.once('data', () => {
      n.set(1);
      setTimeout(() => clearInterval(alive), 500);
    });
  },
};
