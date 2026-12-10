// A sigil app that says it can be mounted and brings a catalog of its own. Its `__` is
// its own copy of the runtime's, so what turns these sentences into German is the
// catalog it declares here, picked by the locale its host was asked for -- and the host's
// catalog, which says something else about two of the same sentences, never is.
import { __ } from '@ttylabs/sigil/i18n';

export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app another one mounts',
  locales: {
    de: () => import('./locales/de.json', { with: { type: 'json' } }),
  },
  name: 'extlang',
  options: {
    // a thunk, because this literal is evaluated when the module is imported, which
    // is before any catalog is in effect
    '-l, --loud': { desc: () => __`Say it louder` },
  },
};
