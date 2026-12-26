// Directory commands whose `index` modules declare `commands` of their own (SIG-1460)
export default {
  desc: 'A fixture app whose index modules declare commands',
  name: 'index-commands',
  baseDir: import.meta.dirname,
  features: { beta: {} },
  commands: './commands',
};
