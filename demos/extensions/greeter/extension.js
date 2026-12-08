/**
 * A sigil app that is mounted, rather than run: the module a host's `extensions`
 * imports when argv names it. It exports its schema and never calls `main()`, which
 * is the whole of what makes an app mountable -- `package.json` says where it is.
 *
 *   node demos/extensions/01-host.js greeter hello world
 *
 * Run on its own it does nothing, and `demos.test.ts` runs it on its own.
 */
export default {
  // the program's own name, which a mount never takes: the host calls it `greeter`
  // because that is the key it declared it under
  name: 'greeter-program',
  desc: 'Say hello, from an extension',
  // a root's own properties mean nothing to a command somebody else mounted, and
  // nothing is refused for carrying them: a working app is mountable as it is
  version: '9.9.9',
  settings: { helpExitCode: 5 },
  // relative to this file, because the extension says nothing else: `loadCommand()`
  // has no file of its own for a command a loader fetched, and takes this from the
  // schema -- `baseDir`, as a schema has always named where its paths start
  commands: './commands',
};
