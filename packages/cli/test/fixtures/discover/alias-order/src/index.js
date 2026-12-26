// Two commands claim one alias, and the one registered last keeps it (SIG-1517). JavaScript lists
// an integer key first, so a key and a `name` that disagree about being one move a command.
export default {
  name: 'alias-order',
  baseDir: import.meta.dirname,
  commands: {
    // the key is an integer and the name is not: registered before `apple`
    apple: { alias: 'go', path: './apple.js' },
    7: { name: 'deploy', alias: 'go', path: './deploy.js' },
    // the name is an integer and the key is not: registered after `banana`
    banana: { alias: 'up', path: './banana.js' },
    seven: { name: '8', alias: 'up', path: './eight.js' },
    // two commands of one name, which an object keyed by name keeps one of, in a level with no
    // integer to move it
    pair: {
      commands: {
        first: { name: 'twin', alias: 'over', path: './apple.js' },
        between: { alias: 'over', path: './banana.js' },
        last: { name: 'twin', alias: 'over', path: './eight.js' },
      },
    },
    // the same in a nested map
    nest: {
      commands: {
        apple: { alias: 'go', path: './apple.js' },
        7: { name: 'deploy', alias: 'go', path: './deploy.js' },
        banana: { alias: 'up', path: './banana.js' },
        seven: { name: '8', alias: 'up', path: './eight.js' },
      },
    },
  },
};
