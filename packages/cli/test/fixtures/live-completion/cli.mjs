// an app whose completions come from a `complete` source (SIG-753), which only
// the running app can call -- so a generated shell script has to spawn this to
// get them. Every command is a slot of a different kind of source
import { main } from '@ttylabs/sigil';

const done = () => undefined;

await main({
  argv: process.argv.slice(2),
  schema: {
    name: 'liveapp',
    // mounted extensions (SIG-1026), when the test made some: the app's own tree is the rest
    extensions: process.env.LIVE_EXTENSIONS ? JSON.parse(process.env.LIVE_EXTENSIONS) : undefined,
    commands: {
      // values from the data, and handed what was typed
      get: {
        args: [{ name: '<name>', complete: () => ['alpha', 'beta', 'gamma', 'two words'] }],
        desc: 'Get one',
        options: {
          '--zone [z]': { complete: () => ['east', 'west'], desc: 'Where' },
          '--plain [p]': { choices: ['x', 'y'], desc: 'No source' },
        },
        run: done,
      },
      // the second positional is the sourced one, and the first has choices
      pair: {
        args: [
          { name: '<first>', choices: ['one', 'two'] },
          { name: '<second>', complete: () => ['s1', 's2'] },
        ],
        run: done,
      },
      // a source and a list: what it says is narrowed to what the list accepts
      narrow: {
        args: [{ name: '<v>', choices: ['a', 'b', 'c'], complete: () => ['c', 'z', 'a'] }],
        run: done,
      },
      // a source that fails, with a list to fall back to and without
      boom: {
        args: [
          {
            name: '<v>',
            complete: () => {
              throw new Error('the lookup broke');
            },
          },
        ],
        run: done,
      },
      fallback: {
        args: [
          {
            name: '<v>',
            choices: ['q', 'r'],
            complete: () => Promise.reject(new Error('down')),
          },
        ],
        run: done,
      },
      // one that never answers
      hang: { args: [{ name: '<v>', complete: () => new Promise(() => undefined) }], run: done },
      // one that answers and leaves a handle open, which would keep a process alive
      held: {
        args: [
          {
            name: '<v>',
            complete: () => {
              setInterval(() => undefined, 60_000);
              return ['kept'];
            },
          },
        ],
        run: done,
      },
      // an answer longer than a pipe takes at once, which a process that exited
      // before the pipe was drained cut off
      huge: {
        args: [
          {
            name: '<v>',
            complete: () => Array.from({ length: 20_000 }, (_, i) => `value-number-${i}`),
          },
        ],
        run: done,
      },
      // a source that prints, as an app's own code may
      noisy: {
        args: [
          {
            name: '<v>',
            complete: () => {
              console.log('NOISE');
              process.stdout.write('partial');
              return ['real'];
            },
          },
        ],
        run: done,
      },
      // a source that prints the marker a script looks for, and returns it as a value
      marked: {
        args: [
          {
            name: '<v>',
            complete: () => {
              console.log('sigil-live-answer');
              console.log('fake');
              return ['x', 'sigil-live-answer', 'after'];
            },
          },
        ],
        run: done,
      },
      // a source that succeeds with nothing, and one whose only suggestion is not what a
      // test types: an answer that leaves nothing to offer
      empty: { args: [{ name: '<v>', complete: () => [] }], run: done },
      // a source that blocks the thread, which the app's own timeout cannot interrupt:
      // only the script's can
      block: {
        args: [
          {
            name: '<v>',
            complete: () => {
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
              return ['never'];
            },
          },
        ],
        run: done,
      },
      // a description beside each suggestion (SIG-782): a plain string, a value with one,
      // one with a colon and a backslash, a description with whitespace to collapse, and one
      // with nothing to say
      described: {
        args: [
          {
            name: '<v>',
            complete: () => [
              'bare',
              { description: 'us-east1-b  RUNNING', value: 'web-1' },
              { description: 'has: colons and \\ a backslash', value: 'a:b\\c' },
              { description: 'two\nlines\there', value: 'multi' },
              { description: '', value: 'blank' },
            ],
          },
        ],
        run: done,
      },
      // no source anywhere
      plain: { args: [{ name: '[v]', choices: ['x', 'y'] }], run: done },
    },
  },
});
