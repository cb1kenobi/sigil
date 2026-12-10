import { __ } from '@ttylabs/sigil/i18n';

export default {
  desc: () => __`A command of the host`,
  run() {
    // the same sentence the extension says, and the host's catalog says it another
    // way: each copy of the runtime answers from its own
    process.stdout.write(`${__`Hello, ${'you'}!`}\n${__`Hello from the host`}\n`);
  },
};
