// A sigil app that says it can be mounted and that its host may share its runtime with it
// (SIG-1013). The command draws with the runtime, so that a self-contained build of this
// holds a copy of the part of it that the host holds as well, which is what a test can
// count.
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app another one mounts, which can share its host runtime',
  name: 'extshared',
};
