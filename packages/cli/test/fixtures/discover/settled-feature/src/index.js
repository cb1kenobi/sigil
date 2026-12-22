// Features a build settles (SIG-1367): a routed command behind one, named in its directory's
// commands.json, and an option behind another in a command that is always there
export default {
  name: 'settleapp',
  baseDir: import.meta.dirname,
  features: { zqBeta: { desc: 'Work in progress' }, zqTurbo: {} },
  commands: './commands',
};
