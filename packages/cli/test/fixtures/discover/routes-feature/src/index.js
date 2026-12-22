// A routed command behind a feature, named in its directory's commands.json (SIG-1366),
// and one whose module names a different feature from its entry's, which warns
export default {
  name: 'featroutes',
  baseDir: import.meta.dirname,
  features: { beta: { desc: 'Work in progress' }, gamma: { desc: 'Also in progress' } },
  commands: './commands',
};
