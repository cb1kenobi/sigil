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
