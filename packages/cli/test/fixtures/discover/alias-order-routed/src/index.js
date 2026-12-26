// Routes register sorted, `+a` before `7`, which an object keyed by name does not keep (SIG-1517).
export default {
  name: 'alias-order-routed',
  baseDir: import.meta.dirname,
  commands: './commands',
};
