import { CLIError } from '@ttylabs/sigil';
import { __, __n } from '@ttylabs/sigil/i18n';

export default {
  desc: () => __`Greet somebody`,
  args: ['[who]'],
  run({ argv }) {
    const who = argv.who ?? 'you';

    if (who === 'nobody') {
      // a message is translated where it is built, so this is in the language of
      // whichever catalog was in effect when it was thrown
      throw new CLIError(__`Nobody to greet`);
    }

    const out = [
      __`Hello, ${who}!`,
      // in the extension's catalog nowhere, and in the host's: the host's must not reach it
      __`Hello from the host`,
      __n(2, '{0} file changed', '{0} files changed'),
    ];

    process.stdout.write(`${out.join('\n')}\n`);
  },
};
