// A command behind a feature, two ways (SIG-1366): a placeholder that names it, and a
// module that says so only inside itself -- which gates it once it loads and warns
export default {
  name: 'featapp',
  baseDir: import.meta.dirname,
  features: { beta: { desc: 'Work in progress' } },
  commands: {
    ship: { desc: 'Ship it', feature: 'beta', path: './commands/ship.js' },
    plain: { path: './commands/plain.js' },
    late: { path: './commands/late.js' },
  },
};
