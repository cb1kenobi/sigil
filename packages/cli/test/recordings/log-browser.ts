import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';

/** What the browser reads the world through. */
interface Environment {
  backlog: number;
  clock: { every(ms: number, fn: () => void): () => void };
  file: string | undefined;
  interval: number;
  maxLines: number;
  seed: number;
}

export const logBrowser: Script = {
  name: 'log-browser',
  title: 'log-browser: a k9s- and lnav-shaped browser',
  columns: 110,
  rows: 26,
  async run(rec) {
    const { App, stylesheet } = await load('log-browser', 'root.tsx');
    const { EnvironmentContext } = await load<{
      EnvironmentContext: Parameters<typeof provideContext>[0];
    }>('log-browser', 'browser.ts');
    const env: Environment = {
      // a short history: what a reader scrolls back through is not what the
      // recording is of, and fifty thousand lines are built before the first frame
      backlog: 1_500,
      clock: {
        every(ms, fn) {
          const id = setInterval(fn, ms);
          return () => clearInterval(id);
        },
      },
      file: undefined,
      interval: 250,
      maxLines: 200_000,
      seed: 42,
    };

    await rec.start(() => provideContext(EnvironmentContext, env, App), { sheets: [stylesheet] });
    await rec.hold(2500);
    // sorted by CPU, the pods trade places every second and the cursor goes with its pod
    await rec.press('5');
    await rec.hold(2200);
    // a fuzzy filter, then what kubectl would describe
    await rec.press('/');
    await rec.type('work');
    await rec.hold(900);
    await rec.press(KEYS.enter);
    rec.expect('worker');
    await rec.press(KEYS.enter);
    await rec.hold(2200);
    await rec.escape();
    // the pod's log, which follows
    await rec.press('l');
    await rec.hold(3000);
    // a line up stops following; End starts again
    await rec.press(KEYS.up, KEYS.up, KEYS.up);
    await rec.hold(1200);
    await rec.press(KEYS.end);
    await rec.hold(800);
    await rec.press('&');
    await rec.type('error');
    await rec.press(KEYS.enter);
    await rec.hold(2500);
  },
};
