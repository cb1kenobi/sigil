// An app with one command that works, one that reports a failure on purpose and
// one that crashes, so that the three kinds can be asked of a source run and of a
// build. `CRASHES` puts a `settings.crashes` on the schema, which is what beats
// both the build's default and `sigil.json`.
import type { Schema } from '@ttylabs/sigil';

const schema: Schema = {
  name: 'crash-app',
  baseDir: import.meta.dirname,
  commands: './commands',
  ...(process.env.CRASHES && {
    settings: { crashes: process.env.CRASHES as 'message' | 'stack' },
  }),
};

export default schema;
