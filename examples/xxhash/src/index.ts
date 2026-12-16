import { ALGORITHMS, hash, type Algorithm } from './hash.ts';
import type { Schema } from '@ttylabs/sigil';
import { readFileSync } from 'node:fs';

// A hashing command over a prebuilt N-API addon (`@node-rs/xxhash`), which is the
// example that `sigil package` carries a native addon into a binary with.
//
// Exported rather than run, for the reason `sigil new` writes down: `sigil build`
// reads this module without importing it.
const schema: Schema = {
  name: 'xxhash',
  desc: 'Print the xxhash of files, or of standard input',
  args: [{ name: '[files...]', desc: 'The files to hash; standard input when there are none' }],
  options: {
    '-a, --algorithm [name]': {
      choices: [...ALGORITHMS],
      default: 'xxh64',
      desc: 'Which hash to print',
    },
  },

  run({ argv }) {
    const files = (argv.files as string[] | undefined)?.length ? (argv.files as string[]) : ['-'];

    for (const file of files) {
      // `-` is standard input, which is how a pipe is hashed
      const bytes = readFileSync(file === '-' ? 0 : file);
      process.stdout.write(`${hash(argv.algorithm as Algorithm, bytes)}  ${file}\n`);
    }
  },
};

export default schema;
