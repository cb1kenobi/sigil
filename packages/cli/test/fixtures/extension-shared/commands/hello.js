import { ansi } from '@ttylabs/sigil/ansi';
import { table } from '@ttylabs/sigil/components';

export default {
  desc: 'say hello',
  run() {
    process.stdout.write(`${ansi.bold('hello')}\n${table([['a', 'b']])}\n`);
  },
};
