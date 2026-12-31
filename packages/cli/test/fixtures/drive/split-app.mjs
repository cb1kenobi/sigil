// A sigil app over a terminal that delivers each of its frames in two halves, 300 ms
// apart, as a slow link or a loaded machine does. The app marks nothing itself: what
// says the halves are one frame is what sigil's renderer wrote around them.
import { runApp } from '@ttylabs/sigil/app';
import { box, text } from '@ttylabs/sigil/element';
import { createTerminal } from '@ttylabs/sigil/terminal';

let after = Promise.resolve();
const stdout = {
  columns: process.stdout.columns,
  isTTY: true,
  on() {},
  removeListener() {},
  rows: process.stdout.rows,
  write(chunk) {
    // on a row boundary, so that the first half is a screen that looks finished
    const at = chunk.indexOf('bottom half');
    const halves = at === -1 ? [chunk] : [chunk.slice(0, at), chunk.slice(at)];
    for (const [i, half] of halves.entries()) {
      after = after.then(async () => {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        process.stdout.write(half);
      });
    }
    return true;
  },
};

runApp(() => box({ 'flex-direction': 'column' }, text('top half'), text('bottom half')), {
  terminal: createTerminal({ stdout }),
});
setTimeout(() => process.exit(0), 60_000);
