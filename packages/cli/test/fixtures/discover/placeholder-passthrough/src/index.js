// A placeholder that claims the rest of argv, whose module says nothing about it
// (SIG-1003): the parser asks the *loaded* command, and the module's own is
// `undefined`, so the placeholder's is the only declaration a built app has
export default {
  name: 'placeholder-passthrough',
  baseDir: import.meta.dirname,
  options: { '--verbose': 'Say more' },
  commands: {
    tool: { desc: 'A different program', passthrough: true, path: './commands/tool.js' },
    // the module claims it for itself, which has always carried
    own: { path: './commands/own.js' },
    plain: { path: './commands/plain.js' },
  },
};
