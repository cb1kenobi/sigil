import { CLIError } from '@ttylabs/sigil';

export default {
  desc: 'Reports a failure on purpose',
  run() {
    throw new CLIError('No project called "demo"', { code: 'no-such-project', exitCode: 3 });
  },
};
