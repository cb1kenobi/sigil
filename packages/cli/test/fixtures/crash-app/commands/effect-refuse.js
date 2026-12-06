import { CLIError } from '@ttylabs/sigil';
import { effect, State } from '@ttylabs/sigil/signals';

export default {
  desc: 'Reports a failure on purpose from an effect',
  run() {
    const count = new State(0);
    effect(() => {
      if (count.get() > 0) {
        throw new CLIError('No project called "demo"');
      }
    });
    count.set(1);
  },
};
