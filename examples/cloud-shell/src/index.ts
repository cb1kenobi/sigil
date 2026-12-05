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
// `appOptions` is `quitKey: false`: `q` is a letter in a command, and leaving is
// `exit`, or Ctrl-D on an empty line.
//
// The mouse is off, as the log browser's is: a terminal that reports the mouse stops
// selecting text, and a transcript is text somebody copies out of. `--mouse` turns it on, for the
// wheel, and a drag then selects and copies in the terminal's place (SIG-856).
import { App, stylesheet } from './root.tsx';
import { appOptions } from './shell.ts';
import { runApp } from '@ttylabs/sigil/app';
import { enableSelection } from '@ttylabs/sigil/renderer';

export default {
  name: 'cloud-shell',
  desc: 'An interactive shell in the shape of gcloud interactive, over a simulated cloud',

  options: {
    '--mouse':
      'Scroll the transcript with the wheel and copy with a drag over OSC 52, in place of the terminal selecting text',
  },

  async run({ argv }: { argv: { mouse: boolean } }): Promise<void> {
    const app = runApp(App, {
      ...appOptions,
      mouse: argv.mouse,
      sheets: [stylesheet],
    });
    // `app.input` is what a refusal to start does not have, and the renderer does not exist
    // until `runApp()` has returned. A drag selects and letting go copies, over OSC 52: every key
    // is the line editor's or the quit, so release is the trigger
    if (argv.mouse && app.input !== undefined) {
      enableSelection(app.view, app.input, { copyOnRelease: true, keys: false });
    }
    process.exitCode = await app.exited;
  },
};
