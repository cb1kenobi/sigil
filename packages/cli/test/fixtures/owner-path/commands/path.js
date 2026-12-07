import { jsx } from '@ttylabs/sigil/jsx-runtime';
import { createEffect, createRoot, For } from '@ttylabs/sigil/renderer';

// a component of the app's own, so that a path can be asked about both kinds
function Row() {
  // an `async` effect is refused with a coded diagnostic, raised under the row
  createEffect(async () => {});
  return null;
}

export default {
  desc: 'Prints the owner path of a coded diagnostic raised in a row of a For',
  run() {
    try {
      createRoot(() => jsx(For, { each: () => ['a'], children: () => jsx(Row, {}) }));
    } catch (error) {
      // the second line of the message is the path
      console.log(error.message.split('\n')[1]);
    }
  },
};
