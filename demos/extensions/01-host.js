/**
 * An app that mounts other programs as its own commands, one of each kind.
 *
 *   node demos/extensions/01-host.js
 *   node demos/extensions/01-host.js --help
 *   node demos/extensions/01-host.js greeter hello world --loud
 *   node demos/extensions/01-host.js hello greet there --help
 *   node demos/extensions/01-host.js node -p 1+1
 *
 * The keys name the mounts. The three are told apart by what is on disk, and none of them is imported to find
 * out. `greeter/` is a package whose `package.json` has a `sigil` key, so it is a sigil
 * app and is mounted in-process, its commands and its help part of this one's.
 * `parser/01-hello.js` is a file ending in `.js`, so it is a Node program and is run as
 * `node 01-hello.js` with the rest of argv. `process.execPath` is a native binary, the one
 * every machine this runs on has, and is run as it is.
 *
 * The last two are not the host's to parse: they get everything after their name
 * verbatim, `--help` included, and the host exits with what they exit with. That is
 * what `hello greet there --help` shows -- the demo's own help, not the host's.
 */
import { main } from '@ttylabs/sigil';

const schema = {
  name: 'host',
  desc: 'An app that mounts other programs',
  completion: false,
  schema: false,
  // what `extensions` is relative to, as `commands` is
  baseDir: import.meta.dirname,
  // keyed by the name each is mounted as: the key is the host's to choose, and a package
  // that calls itself something else does not move it. A spread of
  // `installedExtensions(dir)` would go first, and what is written after it wins
  extensions: {
    greeter: './greeter',
    hello: { path: '../parser/01-hello.js', desc: 'A Node program, spawned' },
    node: { path: process.execPath, desc: 'A native executable, spawned' },
  },
};

/** Writes a line and waits for it, so a child's output cannot overtake it on a pipe. */
const say = (text) => new Promise((done) => process.stdout.write(`${text}\n`, done));

if (process.argv.length > 2) {
  await main({ schema });
} else {
  // help lists the three without having imported any of them
  for (const argv of [
    ['--help'],
    ['greeter', 'hello', 'world', '--loud'],
    ['hello', 'greet', 'extension', '--loud'],
    ['node', '-p', '1+1'],
  ]) {
    await say(`\n$ host ${argv.join(' ')}`);
    await main({ argv, schema });
  }
}
