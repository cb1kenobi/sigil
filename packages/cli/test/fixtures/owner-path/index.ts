// An app with one command, which raises a coded diagnostic from inside a framework
// component and one of its own, and prints the owner path the diagnostic carries.
// Asked of a build, because what a minifier does to a component's name is a
// property of the bundle and nothing in the source changes when it is lost
// (SIG-940).
import type { Schema } from '@ttylabs/sigil';

const schema: Schema = {
  name: 'owner-path',
  baseDir: import.meta.dirname,
  commands: './commands',
};

export default schema;
