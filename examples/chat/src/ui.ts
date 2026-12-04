/**
 * The `ui` twin, run as it is: `node src/ui.ts`.
 *
 * The same program as `index.ts` over the `ui`-tag root component, so nothing
 * in its import graph needs compiling. The schema is spelled out a second time
 * rather than imported, because `index.ts` imports `root.tsx` and Node cannot
 * load that. It says one thing `index.ts` does not, its `version`, which the
 * build bakes into the bin and nothing bakes into this file -- `hello`'s
 * `src/ui.ts` has the same line, for the reason `examples/AGENTS.md` records.
 */

import { appOptions, selectWithMouse } from './chat.ts';
import { App, stylesheet } from './root.ui.ts';
import { main } from '@ttylabs/sigil';
import { runApp } from '@ttylabs/sigil/app';
import { readFileSync } from 'node:fs';

await main({
  schema: {
    name: 'chat',
    desc: 'A chat interface, over a simulated assistant',
    version: (): string =>
      JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).version,

    options: {
      '--mouse':
        'Scroll the conversation with the wheel and copy with a drag over OSC 52, in place of the terminal selecting text',
    },

    async run({ argv }: { argv: { mouse: boolean } }): Promise<void> {
      const app = runApp(App, {
        ...appOptions,
        mouse: argv.mouse,
        sheets: [stylesheet],
      });
      if (argv.mouse) {
        selectWithMouse(app);
      }
      process.exitCode = await app.exited;
    },
  },
});
