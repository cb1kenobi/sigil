import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';

export const chat: Script = {
  name: 'chat',
  title: 'chat: message bubbles over a Repl prompt, with a simulated assistant',
  columns: 90,
  rows: 26,
  async run(rec) {
    const { App, stylesheet } = await load('chat', 'root.ui.ts');
    const { EnvironmentContext, appOptions } = await load<{
      EnvironmentContext: Parameters<typeof provideContext>[0];
      appOptions: Record<string, unknown>;
    }>('chat', 'chat.ts');
    // the history is kept in memory: the real one is a file under the state directory.
    // Nothing here is saved, so the directory is never read
    const env = { directory: '/home/dev', historyFile: undefined, pace: 25 };

    await rec.start(() => provideContext(EnvironmentContext, env, App), {
      ...appOptions,
      sheets: [stylesheet],
    });
    await rec.hold(1000);
    // a reply is Markdown, streamed a few characters at a time into a bubble that grows,
    // and a fenced block is highlighted by the language its fence names
    await rec.type('write me some code');
    await rec.press(KEYS.enter);
    await rec.hold(6000);
    rec.poster();
    rec.expect('debounce');
    // a command completes from a popup, and its usage is in the footer
    await rec.type('/mo');
    await rec.hold(900);
    await rec.press(KEYS.tab);
    await rec.type('sigil-m');
    await rec.hold(900);
    await rec.press(KEYS.tab);
    await rec.press(KEYS.enter);
    await rec.hold(800);
    // the small model answers with its first paragraph, and twice as fast
    await rec.type('hello');
    await rec.press(KEYS.enter);
    await rec.hold(1500);
    rec.expect('simulated');
    // PageUp reads back, and the transcript stops following until PageDown
    await rec.press(KEYS.pageUp);
    await rec.hold(1200);
    rec.expect('scrolled up');
    await rec.press(KEYS.pageDown);
    await rec.hold(2000);
  },
};
