// A decrypt over a screen that can be made to fail, for the commands that start one from
// where a call is not (SIG-934). Not in `commands/`, where it would be a route.
import { fakeTerminal } from './fake-terminal.js';
import { createDecrypt } from '@ttylabs/sigil/components/decrypt';

/**
 * A decrypt whose text is a space, which has nothing to hide, so that it finishes on its
 * first frame and queues the teardown that fails once `fail()` has been called.
 *
 * @returns The decrypt, and the call that breaks its screen.
 */
export function spacedDecrypt() {
  let failing = false;
  const { terminal } = fakeTerminal({
    onWrite() {
      if (failing) {
        throw new Error('[SIGIL_SECRET] a pipe of the app author broke');
      }
    },
  });
  const decrypt = createDecrypt({
    onError: (error) => {
      throw error;
    },
    terminal,
    text: ' ',
  });
  return {
    decrypt,
    fail() {
      failing = true;
    },
  };
}
