// A routed command behind a feature, named in its directory's commands.json (SIG-1366)
export default {
  name: 'featroutes',
  baseDir: import.meta.dirname,
  features: { beta: { desc: 'Work in progress' } },
  commands: './commands',
};
