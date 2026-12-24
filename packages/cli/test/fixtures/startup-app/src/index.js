// A routed app of a few commands and nothing else, so that what a built run reads
// is the runtime's own start-up and the command it asked for (SIG-1380).
export default {
  name: 'startup-app',
  desc: 'An app that does almost nothing',
  baseDir: import.meta.dirname,
  commands: './commands',
};
