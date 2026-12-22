import { ScrollBox } from '../../src/components/scroll-box.js';
import { box, type Element, scrollIntoView, text } from '../../src/element/index.js';
import { takeReveal } from '../../src/element/scroll.js';
import { type App, runApp } from '../../src/renderer/app.js';
import { createTestTerminal, frame, type TestTerminal } from '../../src/testing/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `scrollIntoView()` reads where an element is from the last arrange, and a handler can
 * change the content and move the focus before the next one (SIG-1376).
 *
 * Driven through `runApp()` and a key, because the defect is a **frame** -- the offset a
 * focus move wrote was right for boxes that the same handler had already made stale, and
 * only the frame that follows lays the change out. The offset is read after that frame,
 * which is what a person looking at the screen reads.
 */

const apps: App[] = [];

beforeEach(() => {
  vi.stubEnv('NO_COLOR', '1');
  vi.stubEnv('FORCE_COLOR', undefined);
});

afterEach(async () => {
  for (const app of apps.splice(0)) {
    app.exit();
    await app.exited;
  }
  vi.unstubAllEnvs();
});

/** A four-row scroll box over a spacer and twenty focusable rows, with the first one focused. */
async function listing(): Promise<{
  app: App;
  list: Element;
  rows: Element[];
  spacer: Element;
  term: TestTerminal;
  viewport: Element;
}> {
  const term = createTestTerminal({ columns: 30, rows: 8 });
  const spacer = box({ id: 'spacer', 'flex-shrink': 0, height: 1 });
  const rows = Array.from({ length: 20 }, (_, i) =>
    text(`r${i}`, { focusable: true, id: `r${i}`, 'flex-shrink': 0 })
  );
  const list = box({ 'flex-direction': 'column' }, spacer, ...rows);
  let host: Element | undefined;
  const app = runApp(
    () => {
      host = ScrollBox({ children: () => list, props: { height: 4, width: 12 } });
      return host;
    },
    { detect: false, terminal: term.terminal }
  );
  apps.push(app);
  const viewport = find(host as Element, (e) => e.classes.includes('sigil-scroll-viewport'));
  if (!viewport) {
    throw new Error('no viewport');
  }
  app.input?.focus.focus(rows[0] as Element);
  await frame(app);
  return { app, list, rows, spacer, term, viewport };
}

function find(at: Element, want: (e: Element) => boolean): Element | undefined {
  if (want(at)) {
    return at;
  }
  for (const child of at.children) {
    const found = find(child, want);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Whether a row's box is inside what the viewport shows, as the last frame arranged it. */
function shown(row: Element, viewport: Element): boolean {
  const at = row.box;
  const view = viewport.content;
  return (
    at !== undefined &&
    view !== undefined &&
    at.y >= view.y &&
    at.y + at.height <= view.y + view.height
  );
}

describe('a focus move that crosses content the same handler changed', () => {
  it('should leave the row on screen when the handler grew the content above it', async () => {
    const { app, rows, spacer, term, viewport } = await listing();
    (rows[0] as Element).onKey = (event) => {
      if (event.key.name === 'x') {
        spacer.setProp('height', 10);
        app.input?.focus.focus(rows[15] as Element);
      }
    };

    await term.press('x');
    await frame(app);

    expect(shown(rows[15] as Element, viewport)).toBe(true);
    // the last row of a four-row view: row 15 is 10 + 15 = 25 cells down and ends at 26, so
    // the offset that brings it in is 22 -- not the 13 the old layout asked for
    expect(viewport.scroll?.y).toBe(22);
  });

  it('should reveal a row the same handler built, which had no box to read', async () => {
    const { app, list, rows, term, viewport } = await listing();
    const fresh = text('fresh', { focusable: true, id: 'fresh', 'flex-shrink': 0 });
    (rows[0] as Element).onKey = (event) => {
      if (event.key.name === 'x') {
        list.append(fresh);
        app.input?.focus.focus(fresh);
      }
    };

    await term.press('x');
    await frame(app);

    expect(shown(fresh, viewport)).toBe(true);
  });

  it('should leave a scroll the handler made after the move where it put it', async () => {
    const { app, rows, spacer, term, viewport } = await listing();
    (rows[0] as Element).onKey = (event) => {
      if (event.key.name === 'x') {
        spacer.setProp('height', 10);
        app.input?.focus.focus(rows[15] as Element);
        // the author's last word, which a request left for the layout must not outvote
        viewport.scrollTo(0, 5);
      }
    };

    await term.press('x');
    await frame(app);

    expect(viewport.scroll?.y).toBe(5);
  });

  it('should pay a request in the frame that follows it and in no later one', async () => {
    const { app, rows, spacer, term, viewport } = await listing();
    (rows[0] as Element).onKey = (event) => {
      if (event.key.name === 'x') {
        app.input?.focus.focus(rows[15] as Element);
      }
    };
    await term.press('x');
    await frame(app);
    const settled = viewport.scroll?.y;
    expect(shown(rows[15] as Element, viewport)).toBe(true);

    // the row is pushed off screen by a reflow nobody asked the focus about: laying that out
    // is not a reason to go back to it
    spacer.setProp('height', 30);
    await frame(app);

    expect(viewport.scroll?.y).toBe(settled);
    expect(shown(rows[15] as Element, viewport)).toBe(false);
  });

  it('should scroll once for a move the layout was already right about', async () => {
    const { app, rows, term, viewport } = await listing();
    const heard: number[] = [];
    viewport.onScroll = (at) => {
      heard.push(at.scroll?.y ?? 0);
    };
    (rows[0] as Element).onKey = (event) => {
      if (event.key.name === 'x') {
        app.input?.focus.focus(rows[10] as Element);
      }
    };

    await term.press('x');
    await frame(app);

    expect(heard).toEqual([8]);
    expect(shown(rows[10] as Element, viewport)).toBe(true);
  });

  it('should name the row an onScroll handler moved the focus to, and not the one it left', async () => {
    const { app, rows, spacer, term, viewport } = await listing();
    let once = false;
    viewport.onScroll = () => {
      if (!once) {
        once = true;
        app.input?.focus.focus(rows[2] as Element);
      }
    };
    (rows[0] as Element).onKey = (event) => {
      if (event.key.name === 'x') {
        spacer.setProp('height', 10);
        app.input?.focus.focus(rows[15] as Element);
      }
    };

    await term.press('x');
    await frame(app);

    // the handler's move is the later one: the view follows it and not the move it interrupted
    expect(app.input?.focus.current.get()).toBe(rows[2]);
    expect(shown(rows[2] as Element, viewport)).toBe(true);
  });

  it('should leave no request where the layout it read is current, so no frame is asked for', async () => {
    const { rows, spacer } = await listing();
    const tree = (rows[0] as Element).tree;
    if (!tree) {
      throw new Error('no tree');
    }
    // nothing pending and the row is on screen: the boxes the call read are the ones that
    // will be drawn, and a request would only be paid by whichever frame laid out next
    expect(scrollIntoView(rows[1] as Element)).toBe(false);
    expect(takeReveal(tree)).toBeUndefined();

    // a change that implies a layout is coming, which is the frame that pays it
    spacer.setProp('height', 10);
    scrollIntoView(rows[1] as Element);
    expect(takeReveal(tree)).toBeDefined();
  });
});
