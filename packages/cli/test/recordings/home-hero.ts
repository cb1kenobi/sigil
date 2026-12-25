import { type Root } from './examples.ts';
import { type Script } from './recorder.ts';
import { KEYS } from '@ttylabs/sigil/testing';
import { fileURLToPath } from 'node:url';

/** The app in the website's hero, which is the website's own and not an example's. */
const APP = new URL('../../../../website/src/content/home/hero-app.mjs', import.meta.url);

/** Where its recording is kept: beside the gallery's directory, which holds the examples' and nothing else. */
export const HOME_HERO_CAST: string = fileURLToPath(
  new URL('../../../../website/public/home/hero.cast', import.meta.url)
);

/**
 * The website's hero: about twenty seconds of a full-screen app, which the page
 * plays by itself and in a loop, so the script presses few keys and holds often.
 */
export const homeHero: Script = {
  name: 'home-hero',
  title: 'The app in the home page hero',
  columns: 88,
  rows: 33,
  async run(rec) {
    const { App, stylesheet } = (await import(APP.href)) as Root;
    await rec.start(App, { sheets: [stylesheet] });
    await rec.hold(1500);
    rec.expect('deploys by day');
    rec.poster();
    await rec.hold(1500);
    // down the table
    for (let i = 0; i < 3; i++) {
      await rec.press(KEYS.down);
      await rec.hold(560);
    }
    await rec.hold(1600);
    // by latency, both ways, and back to requests
    await rec.press('3');
    await rec.hold(2400);
    await rec.press('3');
    await rec.hold(2000);
    await rec.press(KEYS.up);
    await rec.hold(700);
    await rec.press(KEYS.up);
    await rec.hold(1700);
    await rec.press('2');
    await rec.hold(2800);
    await rec.press(KEYS.up);
    await rec.hold(2800);
  },
};
