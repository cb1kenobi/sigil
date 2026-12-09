// A sigil app that says it can be mounted. `sigil build` writes the module the
// manifest's `sigil.extension` names, and importing that module must run
// nothing -- this entry is evaluated by it, so it only declares.
//
// `EXTENSION_APP=reject` makes the schema itself reject, which is what a
// built executable renders through `errorHandler()` and a host reports on its
// own terms.
import { CLIError } from '@ttylabs/sigil';

export default async () => {
  if (process.env.EXTENSION_APP === 'reject') {
    throw new CLIError('schema rejected', { exitCode: 4 });
  }

  return {
    baseDir: import.meta.dirname,
    commands: './commands',
    desc: 'An app another one mounts',
    name: 'extapp',
    options: {
      '-l, --loud': { desc: 'Say it louder' },
    },
  };
};
