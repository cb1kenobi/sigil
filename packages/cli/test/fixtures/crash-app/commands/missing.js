import { readFileSync } from 'node:fs';

export default {
  desc: 'Reads a file that is not there',
  run() {
    // the path is the user's, which is why `MISSING_PATH` can put a sequence in it
    readFileSync(process.env.MISSING_PATH || 'no-such-file.json');
  },
};
