import { jsx } from '@ttylabs/sigil/jsx-runtime';
import { createEffect, createRoot, For, Show as FrameworkShow } from '@ttylabs/sigil/renderer';

// a component of the app's own that is called what a framework component is
function Show() {
  createEffect(async () => {});
  return null;
}

export default {
  desc: 'Prints the owner path of a coded diagnostic raised under a framework Show and an app Show',
  run() {
    try {
      createRoot(() =>
        jsx(For, {
          each: () => ['a'],
          children: () => jsx(FrameworkShow, { when: () => true, children: () => jsx(Show, {}) }),
        })
      );
    } catch (error) {
      console.log(error.message.split('\n')[1]);
    }
  },
};
