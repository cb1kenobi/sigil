import { parseCapabilityResponse } from '../../src/input/capabilities.js';
import { createMedia, type Media, type MediaContext } from '../../src/renderer/media.js';
import { Cascade } from '../../src/style/index.js';
import type { Terminal } from '../../src/terminal/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The media context on its own: the chain that says which source wins, what a
 * reply leaves behind, and what counts as a change.
 *
 * No renderer, no canvas and no tree -- a cascade to write into, a terminal that
 * is five properties, and a counter for `changed()` (SIG-788). The renderer half,
 * where a published change restyles and repaints a mounted tree, stays in
 * `renderer.test.ts`, which is the proof the move changed nothing.
 */

/** The terminal a media context reads: its size, its level, whether it is a screen. */
interface Screen {
  closed: boolean;
  colorLevel: number | undefined;
  height: number;
  isTTY: boolean;
  width: number;
}

interface Built {
  changed: number;
  cascade: Cascade;
  live: boolean;
  media: Media;
  screen: Screen;
}

/** A media context over a context that records what it was asked. */
function build(
  options: MediaContext['options'] = {},
  screen: Partial<Screen> = {},
  overrides: Partial<MediaContext> = {}
): Built {
  const built = {
    cascade: new Cascade([]),
    changed: 0,
    live: true,
    screen: { closed: false, colorLevel: 2, height: 24, isTTY: true, width: 80, ...screen },
  } as Built;
  built.media = createMedia({
    cascade: built.cascade,
    changed: () => {
      built.changed++;
    },
    live: () => built.live,
    options,
    terminal: built.screen as unknown as Terminal,
    ...overrides,
  });
  return built;
}

/** A router that answers every query with the replies it was given, parsed. */
function answering(replies: readonly string[]) {
  const written: string[] = [];
  return {
    router: {
      query(opts: { write: string }) {
        written.push(opts.write);
        return Promise.resolve(
          replies.map((it) => parseCapabilityResponse(it)).filter((it) => it !== undefined)
        );
      },
    } as never,
    written,
  };
}

/** A terminal that names itself a version a level can be inferred from. */
const KITTY = `\u001bP>|kitty 0.32.2\u001b\\`;
const DA1_REPLY = `\u001b[?62;c`;
/** An OSC 11 reply: a light background and a dark one. */
const LIGHT = `\u001b]11;rgb:ffff/ffff/ffff\u0007`;
const DARK = `\u001b]11;rgb:0000/0000/0000\u0007`;

beforeEach(() => {
  // no variable on this machine decides a scheme or a preference
  vi.stubEnv('SIGIL_COLOR_SCHEME', '');
  vi.stubEnv('COLORFGBG', '');
  vi.stubEnv('SIGIL_REDUCED_MOTION', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('reading the media context', () => {
  it('should write the screen, and never a size below one cell', () => {
    const b = build({}, { height: 0, width: 0 });
    b.media.read();
    expect(b.cascade.media.width).toBe(1);
    expect(b.cascade.media.height).toBe(1);
    b.screen.width = 120;
    b.screen.height = 40;
    b.media.read();
    expect(b.cascade.media.width).toBe(120);
    expect(b.cascade.media.height).toBe(40);
  });

  it('should prefer the level the app named to the terminal it is on', () => {
    const named = build({ colorLevel: 1 }, { colorLevel: 3 });
    named.media.read();
    expect(named.cascade.media.colorLevel).toBe(1);
    const unnamed = build({}, { colorLevel: 3 });
    unnamed.media.read();
    expect(unnamed.cascade.media.colorLevel).toBe(3);
  });

  it('should collapse motion where there is no screen, and let the app overrule that', () => {
    const closed = build({}, { closed: true });
    closed.media.read();
    expect(closed.cascade.media.reducedMotion).toBe('reduce');
    const piped = build({}, { isTTY: false });
    piped.media.read();
    expect(piped.cascade.media.reducedMotion).toBe('reduce');
    const named = build({ reducedMotion: 'no-preference' }, { closed: true });
    named.media.read();
    expect(named.cascade.media.reducedMotion).toBe('no-preference');
    const live = build();
    live.media.read();
    expect(live.cascade.media.reducedMotion).toBe('no-preference');
  });

  it('should read the options on every call rather than copying them at build', () => {
    const options: MediaContext['options'] = { colorScheme: 'dark' };
    const b = build(options);
    b.media.read();
    expect(b.cascade.media.colorScheme).toBe('dark');
    options.colorScheme = 'light';
    b.media.read();
    expect(b.cascade.media.colorScheme).toBe('light');
  });
});

describe('the scheme chain', () => {
  it('should fall back to dark when nothing says', () => {
    const b = build();
    b.media.read();
    expect(b.cascade.media.colorScheme).toBe('dark');
  });

  it('should put the environment between the terminal and the app', () => {
    vi.stubEnv('SIGIL_COLOR_SCHEME', 'light');
    const b = build({ colorScheme: 'dark' });
    b.media.read();
    expect(b.cascade.media.colorScheme, 'the app is above the user override').toBe('dark');
    const unnamed = build();
    unnamed.media.read();
    expect(unnamed.cascade.media.colorScheme).toBe('light');
  });

  it('should put what the user forced above what the terminal said', async () => {
    vi.stubEnv('SIGIL_COLOR_SCHEME', 'dark');
    const b = build();
    b.media.read();
    await b.media.detect(answering([LIGHT, DA1_REPLY]).router, { background: true });
    expect(b.cascade.media.colorScheme, 'a reply beat the user').toBe('dark');
    expect(b.changed).toBe(0);
  });

  it('should let a choice beat the app, and clearing it go back to the app', () => {
    const b = build({ colorScheme: 'dark' });
    b.media.read();
    b.media.setColorScheme('light');
    expect(b.cascade.media.colorScheme).toBe('light');
    b.media.setColorScheme(undefined);
    expect(b.cascade.media.colorScheme).toBe('dark');
    expect(b.changed).toBe(2);
  });

  it('should publish only when the resolved scheme moved', () => {
    const b = build({ colorScheme: 'dark' });
    b.media.read();
    b.media.setColorScheme('dark');
    expect(b.changed, 'a choice that agrees with what is in force is no change').toBe(0);
    b.media.setColorScheme('light');
    expect(b.changed).toBe(1);
    b.media.setColorScheme('light');
    expect(b.changed).toBe(1);
    b.media.setColorScheme(undefined);
    expect(b.changed).toBe(2);
    b.media.setColorScheme(undefined);
    expect(b.changed, 'clearing what was never chosen is no change').toBe(2);
  });

  it('should ignore a choice once the renderer has gone', () => {
    const b = build({ colorScheme: 'dark' });
    b.media.read();
    b.live = false;
    b.media.setColorScheme('light');
    expect(b.cascade.media.colorScheme).toBe('dark');
    expect(b.changed).toBe(0);
  });
});

describe('publishing', () => {
  it('should read first and then say it changed', () => {
    let seen: number | undefined;
    const b = build({}, { width: 50 }, {});
    // `changed` is replaced so that it can look at what had been written by then
    const media = createMedia({
      cascade: b.cascade,
      changed: () => {
        seen = b.cascade.media.width;
      },
      live: () => true,
      options: {},
      terminal: b.screen as unknown as Terminal,
    });
    media.publish();
    expect(seen, 'changed() ran before the context was read').toBe(50);
  });
});

describe('what a reply may do', () => {
  it('should raise the level and publish once', async () => {
    const b = build({ colorLevel: 1 });
    b.media.read();
    const { router } = answering([KITTY, DA1_REPLY]);
    const caps = await b.media.detect(router);
    expect(caps.colorLevel).toBe(3);
    expect(b.cascade.media.colorLevel).toBe(3);
    expect(b.changed).toBe(1);
  });

  it('should keep what a reply said across a read, which is what a resize does', async () => {
    const b = build({ colorLevel: 1 });
    b.media.read();
    await b.media.detect(answering([KITTY, DA1_REPLY]).router);
    b.screen.width = 100;
    b.media.read();
    expect(b.cascade.media.colorLevel, 'a resize undid what the terminal said').toBe(3);
    expect(b.cascade.media.width).toBe(100);
  });

  it('should never raise a level of zero', async () => {
    const b = build({ colorLevel: 0 });
    b.media.read();
    const caps = await b.media.detect(answering([KITTY, DA1_REPLY]).router);
    expect(caps.colorLevel).toBeUndefined();
    expect(b.cascade.media.colorLevel).toBe(0);
    expect(b.changed).toBe(0);
  });

  it('should not raise a level the app pinned, and should raise one it did not', async () => {
    const pinned = build({ colorLevel: 1, pinColorLevel: true });
    pinned.media.read();
    await pinned.media.detect(answering([KITTY, DA1_REPLY]).router);
    expect(pinned.cascade.media.colorLevel).toBe(1);
    expect(pinned.changed).toBe(0);

    const unpinned = build({ colorLevel: 1 });
    unpinned.media.read();
    await unpinned.media.detect(answering([KITTY, DA1_REPLY]).router);
    expect(unpinned.cascade.media.colorLevel).toBe(3);
  });

  it('should not publish a level the screen already has by the time the reply lands', async () => {
    const b = build({}, { colorLevel: 1 });
    b.media.read();
    // the level rose while the probe was out, so what it found is no raise at all
    // and `!==` or `>=` would spend a frame on an answer already in force
    const router = {
      query() {
        b.screen.colorLevel = 3;
        b.media.read();
        return Promise.resolve(
          [KITTY, DA1_REPLY].map((it) => parseCapabilityResponse(it)).filter((it) => it)
        );
      },
    } as never;
    const caps = await b.media.detect(router);
    expect(caps.colorLevel, 'the fixture should have found a raise').toBe(3);
    expect(b.cascade.media.colorLevel).toBe(3);
    expect(b.changed).toBe(0);
  });

  it('should hold the level the environment named as the floor a reply may not lower', async () => {
    const b = build({}, { colorLevel: 3 });
    b.media.read();
    const caps = await b.media.detect(answering([KITTY, DA1_REPLY]).router);
    expect(caps.colorLevel, 'a level of three was offered as a raise').toBeUndefined();
    const named = build({}, { colorLevel: 1 });
    named.media.read();
    const asked = await named.media.detect(answering([KITTY, DA1_REPLY]).router, { colorLevel: 3 });
    expect(asked.colorLevel, "the caller's floor was ignored").toBeUndefined();
  });

  it('should publish a scheme that differs, and record one that agrees without a frame', async () => {
    const b = build();
    b.media.read();
    await b.media.detect(answering([LIGHT, DA1_REPLY]).router, { background: true });
    expect(b.cascade.media.colorScheme).toBe('light');
    expect(b.changed).toBe(1);

    // the same answer again is recorded and moves nothing, so spends no frame
    await b.media.detect(answering([LIGHT, DA1_REPLY]).router, { background: true });
    expect(b.changed, 'a reply that agrees with what is on screen asked for a frame').toBe(1);
  });

  it('should remember a scheme that agreed with the environment, past the environment', async () => {
    vi.stubEnv('COLORFGBG', '0;15');
    const b = build();
    b.media.read();
    expect(b.cascade.media.colorScheme, 'the fixture should start light').toBe('light');
    await b.media.detect(answering([LIGHT, DA1_REPLY]).router, { background: true });
    expect(b.changed, 'agreeing with COLORFGBG is no change').toBe(0);

    // and the variable going away must not take the answer with it
    vi.stubEnv('COLORFGBG', '');
    b.media.read();
    expect(b.cascade.media.colorScheme, 'a reply that agreed was not recorded').toBe('light');
  });

  it('should publish a reply that disagrees with the environment, and keep it', async () => {
    vi.stubEnv('COLORFGBG', '0;15');
    const b = build();
    b.media.read();
    expect(b.cascade.media.colorScheme, 'the fixture should start light').toBe('light');
    await b.media.detect(answering([DARK, DA1_REPLY]).router, { background: true });
    expect(b.cascade.media.colorScheme).toBe('dark');
    expect(b.changed).toBe(1);
  });

  it('should leave a scheme the app named alone, and not spend a frame on it', async () => {
    const b = build({ colorScheme: 'dark' });
    b.media.read();
    await b.media.detect(answering([LIGHT, DA1_REPLY]).router, { background: true });
    expect(b.cascade.media.colorScheme).toBe('dark');
    expect(b.changed).toBe(0);
  });

  it('should say nothing, and publish nothing, when the terminal is silent', async () => {
    const b = build();
    b.media.read();
    const caps = await b.media.detect(answering([]).router, { background: true });
    expect(caps.colorScheme).toBeUndefined();
    expect(b.changed).toBe(0);
    expect(b.cascade.media.colorScheme).toBe('dark');
  });

  it('should ask the terminal nothing once the renderer has gone', async () => {
    const b = build();
    b.media.read();
    b.live = false;
    const probe = answering([KITTY, DA1_REPLY]);
    const caps = await b.media.detect(probe.router);
    expect(probe.written).toEqual([]);
    expect(caps.colorLevel).toBeUndefined();
  });

  it('should drop a reply that arrives after the renderer has gone', async () => {
    const b = build({ colorLevel: 1 });
    b.media.read();
    const router = {
      query() {
        // the renderer goes while the probe is out
        b.live = false;
        return Promise.resolve([DA1_REPLY, KITTY].map((it) => parseCapabilityResponse(it)));
      },
    } as never;
    await b.media.detect(router);
    expect(b.cascade.media.colorLevel).toBe(1);
    expect(b.changed).toBe(0);
  });

  it('should judge raise-only against the level on screen when the reply lands', async () => {
    const b = build({}, { colorLevel: 1 });
    b.media.read();
    // the floor moved while the probe was out -- a resize re-reads `NO_COLOR` -- so
    // the level on screen when the reply lands is 0, and a level of zero is never
    // raised, whatever it was when the query went
    const router = {
      query() {
        b.screen.colorLevel = 0;
        b.media.read();
        return Promise.resolve(
          [KITTY, DA1_REPLY].map((it) => parseCapabilityResponse(it)).filter((it) => it)
        );
      },
    } as never;
    const caps = await b.media.detect(router);
    expect(caps.colorLevel, 'the fixture should have found a raise').toBe(3);
    expect(b.cascade.media.colorLevel, 'a reply raised a floor of zero').toBe(0);
    expect(b.changed).toBe(0);
  });
});
