// A command behind a feature, three ways (SIG-1366): a placeholder that names it, a
// module that says so only inside itself -- which gates it once it loads and warns --
// and a module naming a different feature from its placeholder's, which warns too. `db` has a
// `default` child gated only by its module, which leaves `db` to run (SIG-1441)
export default {
  name: 'featapp',
  baseDir: import.meta.dirname,
  features: { beta: { desc: 'Work in progress' }, gamma: { desc: 'Also in progress' } },
  commands: {
    ship: { desc: 'Ship it', feature: 'beta', path: './commands/ship.js' },
    plain: { path: './commands/plain.js' },
    late: { path: './commands/late.js' },
    mixed: { feature: 'beta', path: './commands/mixed.js' },
    db: {
      path: './commands/db.js',
      commands: { up: { default: true, path: './commands/late.js' } },
    },
  },
};
