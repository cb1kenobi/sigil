/**
 * An app that mounts the extension in `EXT_DIR` and then says which form of it loaded.
 *
 *   EXT_DIR=/path/to/extension node shared-runtime-host.mjs ext
 *
 * For `extension-shared-runtime.test.ts`. The extension's two forms each leave a mark on
 * `globalThis` -- which form it is, and for the shared form the namespace it got for
 * `@ttylabs/sigil` -- so that what is reported is **measured**: `same` is whether the
 * extension's runtime is the very module object this host imported, which is one runtime
 * and not two copies that happen to be alike. `OUTSIDE` names files that are not the
 * extension's own, which import the runtime from a directory that has none, and each is
 * reported as `loaded` or as the error it died of.
 */
import { main } from '@ttylabs/sigil';
import * as runtime from '@ttylabs/sigil';
import { pathToFileURL } from 'node:url';

await main({
  schema: {
    completion: false,
    extensions: { ext: process.env.EXT_DIR },
    name: 'host',
    schema: false,
  },
});

const outside = {};
for (const file of (process.env.OUTSIDE ?? '').split('\n').filter(Boolean)) {
  try {
    await import(pathToFileURL(file).href);
    outside[file] = 'loaded';
  } catch (err) {
    outside[file] = err.code;
  }
}

console.log(
  JSON.stringify({
    form: globalThis.__form,
    own: globalThis.__own,
    outside,
    same: globalThis.__runtime === undefined ? undefined : globalThis.__runtime === runtime,
  })
);
