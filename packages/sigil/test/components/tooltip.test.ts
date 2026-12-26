import { strip } from '../../src/ansi/index.js';
import { ScrollBox, scrollControl } from '../../src/components/scroll-box.js';
import {
  attachTooltip,
  placeTooltip,
  type TooltipOptions,
  type TooltipSide,
} from '../../src/components/tooltip.js';
import { box, type Element, renderToLines, text } from '../../src/element/index.js';
import { createInput, ESCAPE_TIMEOUT, type InputRouter } from '../../src/input/index.js';
import type { Box } from '../../src/layout/index.js';
import { createRoot } from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { setQuiet } from '../../src/style/index.js';
import { createTestTerminal, KEYS } from '../../src/testing/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A tooltip: where it goes, what shows it, and what it never takes.
 *
 * Driven through a real router over a test terminal, with mouse reports fed as
 * the bytes a terminal sends, because the claims are about the router's order --
 * the hover state written before anything is told, the focus signal, a binding
 * that sees Escape first -- and a handler called by hand would be in none of them.
 * The clock is faked for the show delay and the Escape deadline, and nothing else:
 * the test terminal settles on `setImmediate`.
 */

const WIDTH = 40;
const HEIGHT = 12;
const ESC = String.fromCharCode(0x1b);

/** Pointer motion with nothing held, at a one-based screen cell. */
const move = (column: number, row: number) => `${ESC}[<35;${column};${row}M`;
/** A left press and its release. */
const click = (column: number, row: number) => [
  `${ESC}[<0;${column};${row}M`,
  `${ESC}[<0;${column};${row}m`,
];

/** A canvas at the screen's origin, which is all the router asks of one. */
function surface() {
  return {
    height: HEIGHT,
    locate: async () => true,
    origin: { x: 0, y: 0 },
    toCanvas: (column: number, row: number) => ({ x: column - 1, y: row - 1 }),
    width: WIDTH,
  };
}

/** The screen as a person would read it, trailing space trimmed. Also lays the tree out. */
function picture(root: Element): string[] {
  return renderToLines(root, {
    cascade: themedCascade(),
    colorLevel: 0,
    height: HEIGHT,
    width: WIDTH,
  }).map((line) => strip(line).trimEnd());
}

/**
 * An app with an anchor somewhere on it, and a router over it.
 *
 * `at` puts the anchor's top-left corner on a cell, which is how a test reaches an
 * edge or a corner of the screen.
 */
function scene(
  opts: { at?: { x: number; y: number }; mouse?: boolean; offset?: { x: number; y: number } } = {}
) {
  const term = createTestTerminal({ columns: WIDTH, rows: HEIGHT });
  const anchor = text('Save', { focusable: true, id: 'anchor' });
  const other = text('Other', { focusable: true, id: 'other' });
  const at = opts.at ?? { x: 2, y: 2 };
  const root = box(
    {
      height: HEIGHT,
      left: opts.offset?.x,
      position: 'relative',
      top: opts.offset?.y,
      width: WIDTH,
    },
    box({ left: at.x, position: 'absolute', top: at.y }, anchor),
    box({ left: 30, position: 'absolute', top: 0 }, other)
  );
  const input = createInput({
    ...(opts.mouse === false ? {} : { mouse: { motion: true, surface: surface() } }),
    root,
    terminal: term.terminal,
  });
  routers.push(input);
  picture(root);
  return { anchor, at, input, other, root, term };
}

const routers: InputRouter[] = [];
const handles: Array<{ dispose(): void }> = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  setQuiet(undefined);
  for (const handle of handles.splice(0)) {
    handle.dispose();
  }
  for (const input of routers.splice(0)) {
    input.stop();
  }
  vi.useRealTimers();
});

/** Attaches a tooltip and registers it for cleanup. */
function tipOn(s: ReturnType<typeof scene>, opts: Partial<TooltipOptions> = {}) {
  const handle = attachTooltip(s.anchor, {
    ascii: true,
    input: s.input,
    text: 'Writes it',
    ...opts,
  });
  handles.push(handle);
  return handle;
}

/** Moves the pointer onto the anchor's first cell, wherever the layout put it. */
async function hover(s: ReturnType<typeof scene>): Promise<void> {
  const at = s.anchor.box ?? { x: 0, y: 0 };
  await s.term.press(move(at.x + 1, at.y + 1));
}

/** Lets the delay run out, and the effects it caused. */
function wait(ms = 500): void {
  vi.advanceTimersByTime(ms);
  flush();
}

describe('placeTooltip()', () => {
  const screen = { height: 10, width: 20, x: 0, y: 0 };
  const size = { height: 3, width: 8 };
  const at = (x: number, y: number, width = 4) => ({ height: 1, width, x, y });

  it.each<[string, ReturnType<typeof at>, TooltipSide, TooltipSide, number, number]>([
    // the preferred side, where it fits, starting where the anchor starts
    ['below, with room', at(5, 2), 'bottom', 'bottom', 5, 3],
    ['above, with room', at(5, 5), 'top', 'top', 5, 2],
    ['right, with room', at(2, 2), 'right', 'right', 6, 2],
    ['left, with room', at(12, 2), 'left', 'left', 4, 2],
    // each edge flips the main axis to the other side
    ['the bottom edge', at(5, 8), 'bottom', 'top', 5, 5],
    ['the top edge', at(5, 1), 'top', 'bottom', 5, 2],
    ['the right edge', at(14, 2), 'right', 'left', 6, 2],
    ['the left edge', at(3, 2), 'left', 'right', 7, 2],
    // the far edge of the cross axis ends the bubble where the anchor ends
    ['the right edge, below', at(14, 2), 'bottom', 'bottom', 10, 3],
    ['the bottom edge, beside', at(2, 8, 2), 'right', 'right', 4, 6],
    // a corner is both at once
    ['the bottom-right corner', at(16, 9), 'bottom', 'top', 12, 6],
    ['the top-right corner', at(16, 0), 'top', 'bottom', 12, 1],
    ['the bottom-left corner', at(0, 9, 2), 'left', 'right', 2, 7],
    ['the top-right corner, beside', at(18, 0, 2), 'right', 'left', 10, 0],
  ])('should place it at %s', (_, anchor, side, landed, x, y) => {
    expect(placeTooltip(anchor, size, screen, side)).toEqual({ side: landed, x, y });
  });

  it('should take the side with more room where neither fits, and cover the anchor', () => {
    // two rows below, one above, and three needed: below has more, and the clamp
    // pulls the bubble up over the anchor rather than off the screen
    const short = { height: 4, width: 20, x: 0, y: 0 };
    expect(placeTooltip(at(5, 1), size, short, 'top')).toEqual({ side: 'bottom', x: 5, y: 1 });
  });

  it('should keep the preferred side on a tie', () => {
    const short = { height: 3, width: 20, x: 0, y: 0 };
    expect(placeTooltip(at(5, 1), size, short, 'top').side).toBe('top');
    expect(placeTooltip(at(5, 1), size, short, 'bottom').side).toBe('bottom');
  });

  it('should start a bubble wider than the screen at its left edge', () => {
    expect(placeTooltip(at(5, 2), { height: 3, width: 30 }, screen, 'bottom')).toEqual({
      side: 'bottom',
      x: 0,
      y: 3,
    });
  });

  it('should place against a screen that is not at the origin', () => {
    const offset = { height: 10, width: 20, x: 10, y: 5 };
    expect(placeTooltip(at(26, 14), size, offset, 'bottom')).toEqual({
      side: 'top',
      x: 22,
      y: 11,
    });
  });
});

describe('attachTooltip()', () => {
  it('should show after the delay while the anchor is hovered, and not before', async () => {
    const s = scene();
    const tip = tipOn(s);
    await hover(s);

    wait(499);
    expect(tip.shown).toBe(false);
    wait(1);
    expect(tip.shown).toBe(true);

    // below the anchor, starting where it starts, and the anchor where it was
    const lines = picture(s.root);
    expect(tip.side).toBe('bottom');
    expect(lines[2]?.slice(2, 6)).toBe('Save');
    expect(lines[3]?.slice(2)).toMatch(/^\+-+\+$/);
    expect(lines[4]?.slice(2)).toBe('| Writes it |');
  });

  it('should hide the moment the pointer leaves', async () => {
    const s = scene();
    const tip = tipOn(s);
    await hover(s);
    wait();
    picture(s.root);

    await s.term.press(move(20, 10));
    expect(tip.shown).toBe(false);
    expect(picture(s.root).join('\n')).not.toContain('Writes it');
  });

  it('should not show for a pointer that passed over before the delay ran out', async () => {
    const s = scene();
    const tip = tipOn(s);
    await hover(s);
    wait(200);
    await s.term.press(move(20, 10));
    wait(1000);
    expect(tip.shown).toBe(false);
  });

  it('should stay while the pointer moves from the anchor onto the bubble', async () => {
    // content shown on hover has to be hoverable, or it cannot be read by
    // anybody who needs the pointer to follow the words
    const s = scene();
    const tip = tipOn(s);
    await hover(s);
    wait();
    picture(s.root);

    await s.term.press(move(s.at.x + 6, s.at.y + 3));
    expect(tip.element?.states).toContain('hover');
    expect(tip.shown).toBe(true);
  });

  it('should not show for a hover that ended in reports the tree stopped', async () => {
    // the state is the answer and an event only the reminder, so the timer asks
    // the state again rather than trusting that a leave would have reached it
    const s = scene();
    const tip = tipOn(s);
    await hover(s);
    // the anchor stops its own leave, and the root every motion after it
    s.anchor.onMouse = (event) => event.stop();
    s.root.onMouse = (event) => event.stop();
    await s.term.press(move(20, 10));
    expect(s.anchor.states).toEqual([]);

    wait(1000);
    expect(tip.shown).toBe(false);
  });

  it('should not show for an anchor taken out of the tree while it waited', async () => {
    const s = scene();
    const tip = tipOn(s);
    await hover(s);
    s.anchor.remove();

    wait(1000);
    expect(tip.shown).toBe(false);
  });

  it('should leave the anchor its own mouse handler', async () => {
    const s = scene();
    const seen: string[] = [];
    s.anchor.onMouse = (event) => void seen.push(event.kind);
    const tip = tipOn(s);
    await hover(s);
    wait();

    expect(seen).toContain('mouseenter');
    expect(tip.shown).toBe(true);
  });

  it('should flip above an anchor on the bottom row', async () => {
    const s = scene({ at: { x: 2, y: HEIGHT - 1 } });
    const tip = tipOn(s);
    await hover(s);
    wait();

    const lines = picture(s.root);
    expect(tip.side).toBe('top');
    expect(lines[HEIGHT - 2]?.slice(2)).toMatch(/^\+-+\+$/);
    expect(lines[HEIGHT - 3]?.slice(2)).toBe('| Writes it |');
    expect(lines[HEIGHT - 1]?.slice(2)).toBe('Save');
  });

  it('should end where the anchor ends against the right edge', async () => {
    const s = scene({ at: { x: WIDTH - 4, y: 2 } });
    const tip = tipOn(s);
    await hover(s);
    wait();

    const lines = picture(s.root);
    expect(lines[4]?.endsWith('| Writes it |')).toBe(true);
    expect(lines[4]?.length).toBe(WIDTH);
    expect(tip.side).toBe('bottom');
  });

  it('should flip both ways in the bottom-right corner', async () => {
    const s = scene({ at: { x: WIDTH - 4, y: HEIGHT - 1 } });
    const tip = tipOn(s, { side: 'right' });
    await hover(s);
    wait();

    // no room on the right, so it goes on the left -- and no room below its start,
    // so it ends on the anchor's row instead of starting there
    const lines = picture(s.root);
    expect(tip.side).toBe('left');
    expect(lines[HEIGHT - 1]).toMatch(/\+-+\+Save$/);
    expect(lines[HEIGHT - 2]).toMatch(/\| Writes it \|$/);
  });

  it('should place against a root the layout moved off the origin', async () => {
    // `left` and `top` resolve against the root's box, so the placement has to be
    // handed back in the root's terms rather than the screen's
    const s = scene({ offset: { x: 3, y: 1 } });
    const tip = tipOn(s);
    await hover(s);
    wait();
    picture(s.root);

    const anchor = s.anchor.box;
    expect(anchor).toMatchObject({ x: 5, y: 3 });
    expect(tip.element?.box).toMatchObject({ x: 5, y: 4 });
  });

  it('should hide what is under the bubble, with no colour, over a raised box', async () => {
    const s = scene();
    // raised, so it is the z-index and not the order of appending that puts the
    // bubble over it
    s.root.append(
      box(
        { left: 0, position: 'absolute', top: 4, 'z-index': 10 },
        text('#'.repeat(WIDTH), { id: 'wall' })
      )
    );
    picture(s.root);
    const tip = tipOn(s);
    await hover(s);
    wait();

    const row = picture(s.root)[4] ?? '';
    expect(tip.shown).toBe(true);
    expect(row.slice(2, 15)).toBe('| Writes it |');
    expect(row.slice(0, 2)).toBe('##');
  });

  describe('the keyboard', () => {
    it('should show on focus, with no mouse tracked at all', () => {
      const s = scene({ mouse: false });
      const tip = tipOn(s);

      s.input.focus.focus(s.anchor);
      flush();
      wait();
      expect(tip.shown).toBe(true);
      expect(picture(s.root)[4]?.slice(2)).toBe('| Writes it |');

      s.input.focus.focus(s.other);
      flush();
      expect(tip.shown).toBe(false);
    });

    it('should show on Tab, after the same delay', async () => {
      const s = scene({ mouse: false });
      const tip = tipOn(s);

      await s.term.press(KEYS.tab);
      flush();
      expect(s.input.focus.current.get()).toBe(s.anchor);
      wait(499);
      expect(tip.shown).toBe(false);
      wait(1);
      expect(tip.shown).toBe(true);
    });

    it('should show for the focus anywhere inside the anchor', () => {
      const s = scene({ mouse: false });
      const inner = text('inner', { focusable: true });
      const holder = box({}, inner);
      s.root.append(holder);
      picture(s.root);
      const tip = attachTooltip(holder, { input: s.input, text: 'Holds one' });
      handles.push(tip);

      s.input.focus.focus(inner);
      flush();
      wait();
      expect(tip.shown).toBe(true);
    });

    it('should hide on Escape without taking it from the app', async () => {
      const s = scene();
      const tip = tipOn(s);
      const heard: string[] = [];
      // bound after the tooltip, so a tooltip that stopped Escape would starve it
      s.input.bind((event) => void heard.push(event.key.name));
      s.anchor.onKey = (event) => void heard.push(`anchor:${event.key.name}`);

      s.input.focus.focus(s.anchor);
      flush();
      wait();
      expect(tip.shown).toBe(true);

      await s.term.press(KEYS.escape);
      wait(ESCAPE_TIMEOUT + 1);
      expect(tip.shown).toBe(false);
      expect(heard).toEqual(['escape', 'anchor:escape']);
    });

    it('should not carry an Escape pressed over nothing to the next hover', async () => {
      const s = scene();
      const tip = tipOn(s);
      await s.term.press(KEYS.escape);
      wait(ESCAPE_TIMEOUT + 1);

      await hover(s);
      wait();
      expect(tip.shown).toBe(true);
    });

    it('should stay dismissed until the focus leaves and comes back', async () => {
      const s = scene({ mouse: false });
      const tip = tipOn(s);

      s.input.focus.focus(s.anchor);
      flush();
      wait();
      await s.term.press(KEYS.escape);
      wait(ESCAPE_TIMEOUT + 1);
      wait(1000);
      expect(tip.shown).toBe(false);

      s.input.focus.focus(s.other);
      flush();
      s.input.focus.focus(s.anchor);
      flush();
      wait();
      expect(tip.shown).toBe(true);
    });
  });

  describe('the focus', () => {
    it('should never take it, whether the bubble is shown on hover or on focus', async () => {
      const s = scene();
      const tip = tipOn(s);
      s.input.focus.focus(s.other);
      flush();

      await hover(s);
      wait();
      picture(s.root);
      expect(tip.shown).toBe(true);
      expect(s.input.focus.current.get()).toBe(s.other);
      expect(s.input.focus.ring()).toEqual([s.anchor, s.other]);
    });

    it('should leave the focus alone when the bubble is clicked', async () => {
      const s = scene();
      const tip = tipOn(s);
      s.input.focus.focus(s.other);
      flush();
      await hover(s);
      wait();
      picture(s.root);

      await s.term.press(...click(s.at.x + 6, s.at.y + 3));
      expect(tip.shown).toBe(true);
      expect(s.input.focus.current.get()).toBe(s.other);
    });
  });

  describe('hold (SIG-607)', () => {
    it('should show while it returns true with no pointer and no focus, and hide when it stops', () => {
      const s = scene();
      const held = new State(false);
      const tip = tipOn(s, { delay: 0, hold: () => held.get() });
      flush();
      expect(tip.shown).toBe(false);

      held.set(true);
      flush();
      expect(tip.shown).toBe(true);
      expect(s.input.focus.current.get()).toBeUndefined();

      held.set(false);
      flush();
      expect(tip.shown).toBe(false);
    });

    it('should outlast the pointer and the focus leaving, while it is held', async () => {
      const s = scene();
      const tip = tipOn(s, { delay: 0, hold: () => true });
      s.input.focus.focus(s.anchor);
      flush();
      s.input.focus.focus(s.other);
      flush();
      await hover(s);
      await s.term.press(move(20, 10));
      expect(tip.shown).toBe(true);
    });

    it('should show for a hold set while the pointer left and the focus is elsewhere', async () => {
      const s = scene();
      const held = new State(false);
      const tip = tipOn(s, { delay: 0, hold: () => held.get() });
      await hover(s);
      s.input.focus.focus(s.other);
      flush();
      await s.term.press(move(20, 10));
      expect(tip.shown).toBe(false);
      held.set(true);
      flush();
      expect(tip.shown).toBe(true);
    });

    it('should wait out the delay for a hold, as for the pointer', () => {
      const s = scene();
      const held = new State(false);
      const tip = tipOn(s, { delay: 500, hold: () => held.get() });
      held.set(true);
      flush();
      wait(499);
      expect(tip.shown).toBe(false);
      wait(1);
      expect(tip.shown).toBe(true);
    });

    it('should not let Escape or hide() take away a bubble that is held', async () => {
      const s = scene();
      const held = new State(true);
      const tip = tipOn(s, { delay: 0, hold: () => held.get() });
      flush();
      expect(tip.shown).toBe(true);
      await s.term.press(KEYS.escape);
      wait(ESCAPE_TIMEOUT + 1);
      tip.hide();
      flush();
      expect(tip.shown).toBe(true);
      // and once it is let go, Escape is the pointer's and the focus's again
      held.set(false);
      flush();
      expect(tip.shown).toBe(false);
    });

    it('should refuse a hold that is not a function', () => {
      const s = scene();
      expect(() => tipOn(s, { hold: true as never })).toThrow('hold');
    });
  });

  describe('the quiet axis', () => {
    it('should not show under --quiet', async () => {
      const s = scene();
      setQuiet(true);
      const tip = tipOn(s);
      await hover(s);
      wait();
      expect(tip.shown).toBe(false);
    });

    it('should read --quiet when it shows, not when it was attached', async () => {
      const s = scene();
      const tip = tipOn(s);
      setQuiet(true);
      await hover(s);
      wait();
      expect(tip.shown).toBe(false);
    });

    it('should show under --quiet where it says it is not chrome', async () => {
      const s = scene();
      setQuiet(true);
      const tip = tipOn(s, { quiet: false });
      await hover(s);
      wait();
      expect(tip.shown).toBe(true);
    });
  });

  describe('the timer', () => {
    it('should be cleared by dispose(), with the bubble', async () => {
      const s = scene();
      const tip = tipOn(s);
      await hover(s);
      expect(vi.getTimerCount()).toBe(1);

      tip.dispose();
      expect(vi.getTimerCount()).toBe(0);
      wait(1000);
      expect(tip.shown).toBe(false);
    });

    it('should be cleared when the component it was attached in unmounts', async () => {
      const s = scene();
      let tip: ReturnType<typeof attachTooltip> | undefined;
      const unmount = createRoot((dispose) => {
        tip = attachTooltip(s.anchor, { input: s.input, text: 'Writes it' });
        return dispose;
      });
      await hover(s);
      expect(vi.getTimerCount()).toBe(1);

      unmount();
      expect(vi.getTimerCount()).toBe(0);
      wait(1000);
      expect(tip?.shown).toBe(false);
    });

    it('should take a shown bubble out of the tree on unmount', async () => {
      const s = scene();
      let tip: ReturnType<typeof attachTooltip> | undefined;
      const unmount = createRoot((dispose) => {
        tip = attachTooltip(s.anchor, { delay: 0, input: s.input, text: 'Writes it' });
        return dispose;
      });
      await hover(s);
      const bubble = tip?.element;
      expect(bubble?.parent).toBe(s.root);

      unmount();
      expect(bubble?.parent).toBeUndefined();
    });
  });

  it('should re-place what it says when the words change', async () => {
    const s = scene();
    const tip = tipOn(s, { delay: 0 });
    await hover(s);
    picture(s.root);

    tip.setText('Writes it to disk');
    expect(picture(s.root)[4]?.slice(2)).toBe('| Writes it to disk |');
  });

  it('should draw an SGR sequence in its text as nothing rather than as literal characters (SIG-652)', async () => {
    // the element tree strips the ESC and not what follows it, so `ESC[31mhi` was
    // drawn `[31mhi` -- as note() and outline() record of a string they are given
    const red = `${ESC}[31mred${ESC}[39m`;
    const s = scene();
    const tip = tipOn(s, { delay: 0, text: `Is ${red}` });
    await hover(s);
    expect(picture(s.root)[4]?.slice(2)).toBe('| Is red |');

    tip.setText(`${ESC}[1mBold${ESC}[22m and ${red}`);
    const lines = picture(s.root).join('\n');
    expect(lines).toContain('| Bold and red |');
    expect(lines).not.toContain('[');
  });

  it('should treat a text of only an SGR sequence as nothing to say (SIG-652)', async () => {
    const s = scene();
    const tip = tipOn(s, { delay: 0, text: `${ESC}[31m${ESC}[39m` });
    await hover(s);
    expect(picture(s.root).join('\n')).not.toContain('+-');

    tip.setText(`${ESC}[31mhi${ESC}[39m`);
    expect(picture(s.root)[4]?.slice(2)).toBe('| hi |');
  });

  it('should hide a bubble with nothing to say, and bring it back with words (SIG-464)', async () => {
    // what a line chart's crosshair asks for where the app's readout says
    // nothing at a sample: an empty box beside the anchor says only that
    // something is missing
    const s = scene();
    const tip = tipOn(s, { delay: 0, text: '' });
    await hover(s);
    expect(picture(s.root).join('\n')).not.toContain('+-');

    tip.setText('Writes it');
    expect(picture(s.root)[4]?.slice(2)).toBe('| Writes it |');

    tip.setText('');
    expect(picture(s.root).join('\n')).not.toContain('+-');
    expect(tip.shown).toBe(true);
  });

  it('should re-place against the right edge when the words grow', async () => {
    // its own size is one of the three things a place is computed from: left where
    // it was, a longer bubble would run into the edge and wrap there
    const s = scene({ at: { x: WIDTH - 4, y: 2 } });
    const tip = tipOn(s, { delay: 0 });
    await hover(s);
    picture(s.root);

    tip.setText('Writes it to disk');
    let lines = picture(s.root);
    expect(lines[4]?.endsWith('| Writes it to disk |')).toBe(true);
    expect(lines[4]?.length).toBe(WIDTH);

    // and every time, not only the first
    tip.setText('Writes it all to disk');
    lines = picture(s.root);
    expect(lines[4]?.endsWith('| Writes it all to disk |')).toBe(true);
  });

  it('should re-place against a root that narrowed with no resize', async () => {
    // the screen is the third: a root whose own width moved, which no terminal
    // resize announced, leaves the bubble running past its new right edge
    const s = scene({ at: { x: 25, y: 2 } });
    const tip = tipOn(s, { delay: 0 });
    await hover(s);
    picture(s.root);

    s.root.setProp('width', 30);
    const lines = picture(s.root);
    expect(lines[4]?.trimEnd().endsWith('| Writes it |')).toBe(true);
    // ends where the anchor ends, at 29, rather than starting where it starts
    expect(tip.element?.box).toMatchObject({ width: 13, x: 16, y: 3 });
  });

  it('should wrap at maxWidth', async () => {
    const s = scene();
    tipOn(s, { delay: 0, maxWidth: 12, text: 'Writes the file' });
    await hover(s);

    const lines = picture(s.root);
    expect(lines[4]?.slice(2)).toBe('| Writes   |');
    expect(lines[5]?.slice(2)).toBe('| the file |');
  });

  it('should place a fresh bubble after a resize', async () => {
    const s = scene();
    const tip = tipOn(s, { delay: 0 });
    await hover(s);
    picture(s.root);
    const before = tip.element;

    s.term.resize(WIDTH, HEIGHT);
    expect(tip.shown).toBe(true);
    expect(tip.element).not.toBe(before);
  });

  describe('an anchor that moves while it is shown', () => {
    /**
     * Ten rows in a five-row scroll box, the anchor one of them, over a router with
     * no mouse: the focus shows the bubble, so nothing about the pointer is stale
     * when the rows move under it. `tall` makes the anchor three rows high.
     */
    function scrolled(opts: { tall?: boolean } = {}) {
      const term = createTestTerminal({ columns: WIDTH, rows: HEIGHT });
      const anchor = text(opts.tall ? 'one\ntwo\nthree' : 'Anchor', {
        focusable: true,
        id: 'anchor',
      });
      const rows = Array.from({ length: 10 }, (_, i) =>
        i === 3 ? anchor : text(`row ${i}`, { id: `r${i}` })
      );
      const list = ScrollBox({
        children: () => box({ 'flex-direction': 'column' }, ...rows),
        props: { height: 5 },
      });
      const root = box({ 'flex-direction': 'column', height: HEIGHT, width: WIDTH }, list);
      const input = createInput({ root, terminal: term.terminal });
      routers.push(input);
      picture(root);
      const viewport = scrollControl(list)?.viewport as Element;
      return { anchor, input, list, root, rows, viewport };
    }

    /** The row a line of the picture holding `words` is on, or -1. */
    const rowOf = (lines: string[], words: string) =>
      lines.findIndex((line) => line.includes(words));

    it('should follow an anchor that scrolls, in the layout that moved it', () => {
      const s = scrolled();
      const tip = attachTooltip(s.anchor, { ascii: true, delay: 0, input: s.input, text: 'Says' });
      handles.push(tip);
      s.input.focus.focus(s.anchor);
      flush();

      let lines = picture(s.root);
      expect(rowOf(lines, 'Anchor')).toBe(3);
      expect(rowOf(lines, '| Says |')).toBe(5);

      // two rows up, by the one writer of the offset -- which is what a key, a
      // wheel notch and `scrollIntoView()` all reach
      s.viewport.scrollTo(0, 2);
      lines = picture(s.root);
      expect(rowOf(lines, 'Anchor')).toBe(1);
      expect(rowOf(lines, '| Says |'), 'the bubble stayed where the anchor was').toBe(3);
      expect(tip.side).toBe('bottom');
    });

    it('should follow an anchor that moves for a reason that is not a scroll', () => {
      // a row above it that wraps to two lines: no offset moved, so nothing but a
      // layout knows the anchor is a row further down
      const s = scrolled();
      const tip = attachTooltip(s.anchor, { ascii: true, delay: 0, input: s.input, text: 'Says' });
      handles.push(tip);
      s.input.focus.focus(s.anchor);
      flush();
      picture(s.root);

      s.rows[1]?.setText('row 1\nand more');
      const lines = picture(s.root);
      expect(rowOf(lines, 'Anchor')).toBe(4);
      expect(rowOf(lines, '| Says |')).toBe(6);
    });

    it('should hide while the anchor is scrolled out of view, and come back with it', () => {
      const s = scrolled();
      const tip = attachTooltip(s.anchor, { ascii: true, delay: 0, input: s.input, text: 'Says' });
      handles.push(tip);
      s.input.focus.focus(s.anchor);
      flush();
      picture(s.root);

      // the anchor is row 3, and a viewport scrolled to 4 starts below it
      s.viewport.scrollTo(0, 4);
      let lines = picture(s.root);
      expect(rowOf(lines, 'Anchor')).toBe(-1);
      expect(lines.join('\n'), 'drawn pointing at nothing').not.toContain('Says');
      expect(tip.side).toBe(undefined);
      // still shown, so the layout that brings the anchor back brings it too
      expect(tip.shown).toBe(true);

      s.viewport.scrollTo(0, 1);
      lines = picture(s.root);
      expect(rowOf(lines, 'Anchor')).toBe(2);
      expect(rowOf(lines, '| Says |')).toBe(4);
      expect(tip.side).toBe('bottom');
    });

    it('should point at the part of the anchor still in view', () => {
      // a three-row anchor with its first row scrolled off the top: above it is
      // above the viewport, so the bubble goes above the part that is left
      const s = scrolled({ tall: true });
      const tip = attachTooltip(s.anchor, {
        ascii: true,
        delay: 0,
        input: s.input,
        side: 'top',
        text: 'Says',
      });
      handles.push(tip);
      s.input.focus.focus(s.anchor);
      flush();
      picture(s.root);

      s.viewport.scrollTo(0, 4);
      const lines = picture(s.root);
      expect(rowOf(lines, 'two')).toBe(0);
      // the visible part starts on row 0, so there is no room above it and the
      // bubble flips below the part that is left, which ends on row 1
      expect(tip.side).toBe('bottom');
      expect(rowOf(lines, '| Says |')).toBe(3);
    });

    it('should hide for an anchor taken out of the tree while it is shown', () => {
      // what a windowed list does to a row it scrolled away from
      const s = scrolled();
      const tip = attachTooltip(s.anchor, { ascii: true, delay: 0, input: s.input, text: 'Says' });
      handles.push(tip);
      s.input.focus.focus(s.anchor);
      flush();
      picture(s.root);

      s.anchor.remove();
      expect(picture(s.root).join('\n')).not.toContain('Says');
      expect(tip.side).toBe(undefined);
    });

    it('should lay out once more for a bubble that moved, and not again', () => {
      // the cost guard: asked after every layout, so one that answered `true` with
      // nothing moved would spend every pass a frame allows on every frame
      const s = scrolled();
      const tip = attachTooltip(s.anchor, { ascii: true, delay: 0, input: s.input, text: 'Says' });
      handles.push(tip);
      s.input.focus.focus(s.anchor);
      flush();
      picture(s.root);

      const bubble = tip.element as Element;
      const handler = bubble.onLayout as NonNullable<Element['onLayout']>;
      const answers: boolean[] = [];
      bubble.onLayout = (it) => {
        const said = handler(it);
        answers.push(said);
        return said;
      };
      picture(s.root);
      expect(answers, 'nothing moved').toEqual([false]);
      answers.length = 0;
      s.viewport.scrollTo(0, 1);
      picture(s.root);
      expect(answers, 'moved, then laid out where it moved to').toEqual([true, false]);
    });
  });

  it('should refuse what it cannot use', () => {
    const s = scene();
    const ok = { input: s.input, text: 'x' };
    expect(() => attachTooltip({} as never, ok)).toThrow(TypeError);
    expect(() => attachTooltip(s.anchor, { ...ok, input: {} as never })).toThrow('router');
    expect(() => attachTooltip(s.anchor, { ...ok, text: 5 as never })).toThrow('text');
    expect(() => attachTooltip(s.anchor, { ...ok, side: 'up' as never })).toThrow('side');
    expect(() => attachTooltip(s.anchor, { ...ok, delay: -1 })).toThrow('delay');
    expect(() => attachTooltip(s.anchor, { ...ok, maxWidth: 2 })).toThrow('maxWidth');
    expect(() => attachTooltip(s.anchor, { ...ok, quiet: 'no' as never })).toThrow('quiet');
  });
});

describe('attachTooltip(), at a rectangle inside the anchor (SIG-500)', () => {
  /** An empty box 20 by 4 at (2, 2), which is hoverable as a box with no background is. */
  function field() {
    const term = createTestTerminal({ columns: WIDTH, rows: HEIGHT });
    const anchor = box({
      height: 4,
      id: 'field',
      left: 2,
      position: 'absolute',
      top: 2,
      width: 20,
    });
    const root = box({ height: HEIGHT, position: 'relative', width: WIDTH }, anchor);
    const input = createInput({
      mouse: { motion: true, surface: surface() },
      root,
      terminal: term.terminal,
    });
    routers.push(input);
    picture(root);
    return { anchor, input, root, term };
  }

  /** A tooltip on the field pointing at `part`, shown at once. */
  function tipAt(f: ReturnType<typeof field>, part: State<Box | undefined>) {
    const tip = attachTooltip(f.anchor, {
      area: () => part.get(),
      ascii: true,
      delay: 0,
      input: f.input,
      text: 'Here',
    });
    handles.push(tip);
    return tip;
  }

  it('should point at the rectangle, and follow it with nothing laid out', async () => {
    const f = field();
    // the field's second row, columns 10 to 12: on screen, row 3 from column 12
    const part = new State<Box | undefined>({ height: 1, width: 3, x: 10, y: 1 });
    const tip = tipAt(f, part);
    await f.term.press(move(4, 4));
    flush();
    let lines = picture(f.root);
    expect(tip.side).toBe('bottom');
    expect(lines[4]?.indexOf('+')).toBe(12);
    expect(lines[5]?.slice(12)).toBe('| Here |');

    // the field's last row from its first column: what moves a treemap's tile
    // under the pointer is a signal, and no layout follows it, so the effect is
    // what has to have moved the bubble before anything lays the tree out
    part.set({ height: 1, width: 3, x: 0, y: 3 });
    flush();
    const bubble = tip.element as Element;
    expect([bubble.props.left, bubble.props.top]).toStrictEqual([2, 6]);
    lines = picture(f.root);
    expect(lines[7]?.slice(2)).toBe('| Here |');
  });

  it('should cut a rectangle reaching past the anchor to the anchor', async () => {
    const f = field();
    // ten rows tall from the field's top: cut, it ends where the field does, on
    // row 5, and there is room below; whole, it would end past the screen
    const part = new State<Box | undefined>({ height: 10, width: 30, x: 15, y: 0 });
    const tip = tipAt(f, part);
    await f.term.press(move(4, 4));
    flush();
    const lines = picture(f.root);
    expect(tip.side).toBe('bottom');
    expect(lines[6]?.indexOf('+')).toBe(17);
  });

  it('should hide for a rectangle of nothing, and keep it while the pointer is on the bubble', async () => {
    const f = field();
    const part = new State<Box | undefined>({ height: 1, width: 3, x: 10, y: 1 });
    const tip = tipAt(f, part);
    await f.term.press(move(4, 4));
    flush();
    picture(f.root);

    // onto the bubble, which is over the field's last two rows: the app's own
    // hit test has nothing there, and the bubble stays where it was
    await f.term.press(move(14, 6));
    part.set(undefined);
    flush();
    expect(tip.element?.states).toContain('hover');
    let lines = picture(f.root);
    expect(tip.side).toBe('bottom');
    expect(lines[5]?.slice(12)).toBe('| Here |');

    // back onto the field, where there is still nothing to point at: hidden by
    // the report that left the bubble, since nothing lays that out
    await f.term.press(move(4, 4));
    expect((tip.element as Element).props.visibility).toBe('hidden');
    lines = picture(f.root);
    expect(tip.shown, 'kept, for the next rectangle').toBe(true);
    expect(tip.side).toBe(undefined);
    expect(lines.join('\n')).not.toContain('Here');

    part.set({ height: 1, width: 3, x: 0, y: 0 });
    flush();
    lines = picture(f.root);
    expect(tip.side).toBe('bottom');
    expect(lines[4]?.slice(2)).toBe('| Here |');

    // and off the field altogether
    await f.term.press(move(30, 10));
    expect(tip.shown).toBe(false);
  });

  it('should keep where it was, not a box the app went on to move', async () => {
    // one box object, reused: an app's own hit test writing into it in place
    const f = field();
    const reused = { height: 1, width: 3, x: 10, y: 1 };
    const over = new State(true);
    const tip = attachTooltip(f.anchor, {
      area: () => (over.get() ? reused : undefined),
      ascii: true,
      delay: 0,
      input: f.input,
      text: 'Here',
    });
    handles.push(tip);
    await f.term.press(move(4, 4));
    flush();
    picture(f.root);
    await f.term.press(move(14, 6));
    over.set(false);
    flush();
    reused.x = 0;
    reused.y = 3;
    // another report on the bubble, which asks the area again
    await f.term.press(move(15, 6));
    expect(picture(f.root)[5]?.slice(12)).toBe('| Here |');
  });

  it('should cut the rectangle to what clips the anchor', async () => {
    // the field in a box two rows tall that hides the rest: its last row is not
    // on screen, so a rectangle there has nothing to point at
    const term = createTestTerminal({ columns: WIDTH, rows: HEIGHT });
    const anchor = box({ 'flex-shrink': 0, height: 4, id: 'field', width: 20 });
    const root = box(
      { height: HEIGHT, position: 'relative', width: WIDTH },
      box({ height: 2, left: 2, overflow: 'hidden', position: 'absolute', top: 2 }, anchor)
    );
    const input = createInput({
      mouse: { motion: true, surface: surface() },
      root,
      terminal: term.terminal,
    });
    routers.push(input);
    picture(root);
    const part = new State<Box | undefined>({ height: 1, width: 3, x: 10, y: 3 });
    const tip = attachTooltip(anchor, {
      area: () => part.get(),
      ascii: true,
      delay: 0,
      input,
      text: 'Here',
    });
    handles.push(tip);
    await term.press(move(4, 3));
    flush();
    let lines = picture(root);
    expect(tip.shown).toBe(true);
    expect(tip.side).toBe(undefined);
    expect(lines.join('\n')).not.toContain('Here');

    // and the row that is on screen is pointed at as before
    part.set({ height: 1, width: 3, x: 10, y: 1 });
    flush();
    lines = picture(root);
    expect(tip.side).toBe('bottom');
    expect(lines[5]?.slice(12)).toBe('| Here |');
  });

  it('should stop following the rectangle once disposed', async () => {
    const f = field();
    let asked = 0;
    const part = new State<Box | undefined>({ height: 1, width: 3, x: 10, y: 1 });
    const tip = attachTooltip(f.anchor, {
      area: () => {
        asked++;
        return part.get();
      },
      ascii: true,
      delay: 0,
      input: f.input,
      text: 'Here',
    });
    await f.term.press(move(4, 4));
    flush();
    picture(f.root);
    tip.dispose();
    const before = asked;
    part.set({ height: 1, width: 3, x: 0, y: 0 });
    flush();
    expect(asked).toBe(before);
  });

  it('should leave nothing behind when the area throws as it is attached', async () => {
    // the focus is on the anchor and there is no delay, so a tooltip that had
    // subscribed to the focus before asking the area would already have a bubble
    const s = scene();
    s.input.focus.focus(s.anchor);
    flush();
    expect(() =>
      attachTooltip(s.anchor, {
        area: () => {
          throw new Error('no area');
        },
        ascii: true,
        delay: 0,
        input: s.input,
        text: 'Orphan',
      })
    ).toThrow('no area');
    flush();
    expect(picture(s.root).join('\n')).not.toContain('Orphan');
    // nor on the mouse: the focus away, and the pointer onto the anchor
    s.input.focus.focus(s.other);
    flush();
    await hover(s);
    flush();
    expect(picture(s.root).join('\n')).not.toContain('Orphan');
  });

  it('should refuse an area that is not a function', () => {
    const f = field();
    expect(() =>
      attachTooltip(f.anchor, { area: { x: 0 } as never, input: f.input, text: 'x' })
    ).toThrow('area');
  });
});

describe('a delay no timer can wait (SIG-1480)', () => {
  it('should refuse it, as it refuses every bad delay', () => {
    const s = scene();

    expect(() => tipOn(s, { delay: 2 ** 31 })).to.throw('Expected a tooltip delay in milliseconds');
    expect(() => tipOn(s, { delay: 2 ** 31 - 1 })).not.to.throw();
  });
});
