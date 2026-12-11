// An app that runs a child under a pty: what SIG-1090's build warning and package
// refusal are about, since @ttylabs/pty loads node-pty at run time under Node.
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'A fixture app that runs a child under a pty',
  name: 'pty-app',
};
