// Run by `node` and by `bun`: `onData` listeners that throw, with the error taken by the
// `onError` option or by `uncaughtException` alone, measured and printed as one JSON object.
// The child is run by the node named in the first argument, and the second is how the error
// is taken, `onError` or `uncaught`.
import { spawn, spawnInEmulator } from '@ttylabs/pty';
import { createEmulator } from '@ttylabs/sigil/vt';
import { fileURLToPath } from 'node:url';

const [node, mode] = process.argv.slice(2);
const child = fileURLToPath(new URL('two-lines.mjs', import.meta.url));

/** The errors taken, by their messages. */
const taken = [];
const take = (error) => taken.push(error.message);
process.on('uncaughtException', (error) => {
  if (mode === 'uncaught') {
    take(error);
  } else {
    taken.push(`uncaught: ${error.message}`);
  }
});
const onError = mode === 'onError' ? take : undefined;
const count = (message) => taken.filter((each) => each === message).length;

// a listener that asks for the second line, then one that throws on every chunk, then one
// that reads. The asking one is first, so that the child is answered even where a throw
// stops the listeners after it
const pty = spawn(node, [child], { onError });
const decoder = new TextDecoder();
const early = new TextDecoder();
let thrown = 0;
let heard = 0;
let text = '';
let seen = '';
let asked = false;
pty.onData((data) => {
  seen += early.decode(data, { stream: true });
  if (!asked && seen.includes('one')) {
    asked = true;
    pty.write('\r');
  }
});
pty.onData(() => {
  thrown++;
  throw new Error('first');
});
pty.onData((data) => {
  heard++;
  text += decoder.decode(data, { stream: true });
});
const exit = await pty.exited;

// and the same under an emulator, where the emulator's listener throws as well
const vt = createEmulator({ cols: 40, rows: 8 });
let changes = 0;
vt.on('change', () => {
  changes++;
  throw new Error('emulator');
});
const drawn = spawnInEmulator(vt, node, [child], { onError });
let askedAgain = false;
drawn.pty.onData(() => {
  if (!askedAgain && vt.text().join('\n').includes('one')) {
    askedAgain = true;
    drawn.write('\r');
  }
});
let thrownAgain = 0;
drawn.pty.onData(() => {
  thrownAgain++;
  throw new Error('second');
});
await drawn.exited;
await new Promise((resolve) => setImmediate(resolve));

const result = {
  runtime: 'Bun' in globalThis ? 'bun' : 'node',
  code: exit.code,
  text,
  screen: vt.text().join('\n'),
  // every chunk reached the second listener, and the first was called for each
  chunks: { thrown, heard, thrownAgain },
  errors: {
    first: count('first'),
    second: count('second'),
    emulator: count('emulator'),
    all: taken.length,
  },
  changes,
};
process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
