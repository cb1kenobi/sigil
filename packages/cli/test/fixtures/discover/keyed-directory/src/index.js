// Schema keys whose string value is a directory of commands (SIG-1487)
export default {
  desc: 'A fixture app whose keys name directories',
  name: 'keyed-directory',
  baseDir: import.meta.dirname,
  commands: {
    db: './commands/db',
    'log, l': './commands/log',
    // a nested command's own map
    tool: { desc: 'tools', commands: { data: './commands/data' } },
    pkg: './commands/pkg',
  },
};
