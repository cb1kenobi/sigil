import { CLIError } from '@ttylabs/sigil';

export default {
  desc: 'Fails before it attaches the listener `LISTENER` waits for',
  run() {
    throw new CLIError('No project called "demo"', { code: 'no-such-project', exitCode: 3 });
    // where a working command attaches the listener, and what is never reached
  },
};
