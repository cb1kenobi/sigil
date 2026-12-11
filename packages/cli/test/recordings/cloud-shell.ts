import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';

/** F1, as a terminal sends it. */
const F1 = '\u001bOP';

export const cloudShell: Script = {
  name: 'cloud-shell',
  title: 'cloud-shell: an interactive shell in the shape of gcloud interactive',
  columns: 100,
  rows: 30,
  warm: true,
  waitsForReady: true,
  async run(rec) {
    const { App, stylesheet } = await load('cloud-shell', 'root.ui.ts');
    const { EnvironmentContext, appOptions } = await load<{
      EnvironmentContext: Parameters<typeof provideContext>[0];
      appOptions: Record<string, unknown>;
    }>('cloud-shell', 'shell.ts');
    // the history is kept in memory: the real one is a file under the state directory
    const env = { historyFile: undefined, latency: 400 };

    await rec.start(() => provideContext(EnvironmentContext, env, App), {
      ...appOptions,
      sheets: [stylesheet],
    });
    await rec.hold(1500);
    // the menu opens at the word, with what each candidate does
    await rec.type('compute instances ');
    rec.expect('describe');
    await rec.hold(1800);
    await rec.type('create web-3 --zone europe-west1-b --machine-type ');
    await rec.hold(1800);
    await rec.type('e2-s');
    await rec.press(KEYS.tab);
    await rec.hold(800);
    await rec.press(KEYS.enter);
    // a command that changes something takes a moment, and the line is held until it is done
    await rec.hold(1500);
    rec.poster();
    rec.expect('web-3');
    await rec.type('compute instances list');
    await rec.press(KEYS.enter);
    await rec.hold(1800);
    rec.expect('web-3');
    // the help pane follows the line, and F1 opens the whole page
    await rec.type('storage buckets create ');
    await rec.hold(1600);
    await rec.press(F1);
    await rec.hold(2200);
  },
};
