import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { KEYS } from '@ttylabs/sigil/testing';

export const hello: Script = {
  name: 'hello',
  title: 'hello: the smallest full-screen app',
  columns: 60,
  rows: 16,
  async run(rec) {
    const { App, stylesheet } = await load('hello', 'root.tsx');
    await rec.start(App, { sheets: [stylesheet] });
    await rec.hold(900);
    await rec.press(KEYS.enter, KEYS.enter, KEYS.enter);
    await rec.hold(500);
    await rec.press(KEYS.down, KEYS.enter, KEYS.down, KEYS.enter, KEYS.enter);
    await rec.hold(1500);
    rec.poster();
  },
};
