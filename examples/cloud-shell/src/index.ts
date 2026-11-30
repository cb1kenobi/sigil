// cloud-shell's schema: the JSX twin, which `sigil build` compiles into
// `dist/cloud-shell.mjs`.
//
// Exported rather than run, because the build *reads* this module to learn the
// app's shape and does not import it. A `run` on the schema is what a
// single-command app does when argv named no command, so `cloud-shell` opens the
// screen and `cloud-shell --help` is still a CLI's help. `ui.ts` spells the same
// schema out over the `ui`-tag root, because Node cannot load this file's import
// of `root.tsx`.
//
// `appOptions` is `quitKey: false` and a `quit` that leaves Ctrl-D to the line
// editor: `q` is a letter in a command, and leaving is `exit`, or Ctrl-D on an
// empty line.
import { App, stylesheet } from './root.tsx';
import { appOptions } from './shell.ts';
import { runApp } from '@ttylabs/sigil/app';

export default {
  name: 'cloud-shell',
  desc: 'An interactive shell in the shape of gcloud interactive, over a simulated cloud',

  async run(): Promise<void> {
    process.exitCode = await runApp(App, { ...appOptions, sheets: [stylesheet] }).exited;
  },
};
