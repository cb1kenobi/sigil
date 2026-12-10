// The host the bundling test builds. The test writes the `extensions` of this
// schema, which is what a build reads, so what is here is the app around it.
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app that mounts another',
  name: 'exthost',
};
