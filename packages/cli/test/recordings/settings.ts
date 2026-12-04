import { load, type Root } from './examples.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';

interface Account {
  load(): Record<string, unknown>;
  save(settings: Record<string, unknown>): void;
  signIn(user: string, password: string): Promise<boolean>;
}

/**
 * Appearance, then Notifications with a mistake in it, then the login dialog.
 *
 * The account is a fresh one for each recording, because the real one keeps what
 * was saved in a module, and a second recording in the same process would start
 * from the first one's settings.
 */
export const settings: Script = {
  name: 'settings',
  title: 'settings: a settings screen and a login form',
  columns: 84,
  rows: 20,
  async run(rec) {
    const { App, stylesheet } = await load('settings', 'root.tsx');
    const { AccountContext, DEFAULTS } = await load<{
      AccountContext: Parameters<typeof provideContext>[0];
      DEFAULTS: Record<string, unknown>;
    }>('settings', 'account.ts');
    let kept = { ...DEFAULTS };
    const account: Account = {
      load: () => ({ ...kept }),
      save(next) {
        kept = { ...next };
      },
      signIn: (_user, password) =>
        new Promise((resolve) => {
          setTimeout(() => resolve(password === 'swordfish'), 400);
        }),
    };

    await rec.start((): ReturnType<Root['App']> => provideContext(AccountContext, account, App), {
      mouse: true,
      sheets: [stylesheet],
    });
    await rec.hold(1500);
    // Appearance: dark, and a bigger type size
    await rec.press(KEYS.tab, KEYS.right, KEYS.right);
    rec.expect('◉ dark');
    await rec.hold(700);
    await rec.press(KEYS.tab, KEYS.pageUp, KEYS.pageUp);
    rec.expect('Unsaved changes');
    await rec.hold(1200);
    await rec.press(KEYS.enter);
    rec.expect('No unsaved changes');
    await rec.hold(1200);
    // Notifications: SMS, with no phone number to send them to
    await rec.press(KEYS.shiftTab, KEYS.shiftTab, KEYS.down);
    await rec.hold(800);
    await rec.press(KEYS.tab, KEYS.tab, KEYS.tab, KEYS.tab, KEYS.tab, KEYS.space);
    rec.expect('[x] By SMS');
    await rec.hold(1000);
    await rec.press(KEYS.enter);
    rec.expect("Can't save");
    await rec.hold(1800);
    await rec.press(KEYS.space);
    rec.expect('No unsaved changes');
    await rec.hold(800);
    // Account: signing in, with the wrong password and then the right one
    await rec.press(KEYS.shiftTab, KEYS.shiftTab, KEYS.shiftTab, KEYS.shiftTab, KEYS.shiftTab);
    await rec.press(KEYS.down, KEYS.down);
    rec.expect('not signed in');
    await rec.hold(1000);
    rec.poster();
    await rec.press(KEYS.tab, KEYS.enter);
    rec.expect('Any user name');
    await rec.hold(800);
    await rec.type('ada');
    await rec.press(KEYS.enter);
    await rec.type('lovelace');
    await rec.hold(500);
    await rec.press(KEYS.enter);
    rec.expect('Signing in');
    await rec.hold(1600);
    rec.expect('do not match');
    await rec.type('swordfish');
    await rec.press(KEYS.enter);
    await rec.hold(2200);
  },
};
