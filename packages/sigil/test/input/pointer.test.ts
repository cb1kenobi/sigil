import { arrange, box, type Element, resolveStyles } from '../../src/element/index.js';
import {
  createPointer,
  type PointerContext,
  type MouseEvent,
  type Pointer,
} from '../../src/input/pointer.js';
import { describe, expect, it } from 'vitest';

/**
 * The mouse on its own: where a report lands, what a button held captures, and
 * `:hover`.
 *
 * No router and no stream -- a canvas that is a plain object, a function that
 * records what it was asked to focus, and reports handed to `take()` as the
 * strings a terminal would send (SIG-787). The router half, where a report arrives
 * on the stream beside the keys and the tracking mode is switched on and off,
 * stays in `mouse-router.test.ts`, which was not edited in the move and is the
 * proof it changed nothing.
 */

const ESC = String.fromCharCode(0x1b);

/** `CSI < Cb ; Cx ; Cy M`, in the terminal's own one-based screen coordinates. */
const sgr = (cb: number, column: number, row: number, final = 'M') =>
  `${ESC}[<${cb};${column};${row}${final}`;
const press = (column: number, row: number) => sgr(0, column, row);
const release = (column: number, row: number) => sgr(0, column, row, 'm');
const drag = (column: number, row: number) => sgr(32, column, row);
const move = (column: number, row: number) => sgr(35, column, row);
const wheelUp = (column: number, row: number) => sgr(64, column, row);

interface Built {
  asked: number;
  focused: (Element | undefined)[];
  mouse: Pointer;
  origin: { x: number; y: number } | undefined;
  seen: string[];
  stopped: boolean;
}

/** A ten-by-six canvas holding `outer`, which holds the two-by-two `left` and `right`. */
function tree(): { left: Element; outer: Element; right: Element; root: Element } {
  const left = box({ focusable: true, height: 2, id: 'left', width: 2 });
  const right = box({ height: 2, id: 'right', width: 2 });
  const outer = box({ height: 4, id: 'outer', width: 6 }, left, right);
  const root = box({ height: 6, id: 'root', width: 10 }, outer);

  resolveStyles(root);
  arrange(root, { height: 6, width: 10 });

  return { left, outer, right, root };
}

/** What each element heard, as `<id>:<kind>`, in the order it heard it. */
function listen(built: Built, elements: readonly Element[]): void {
  for (const element of elements) {
    element.onMouse = (event: MouseEvent) => void built.seen.push(`${element.id}:${event.kind}`);
  }
}

/** A mouse over a tree, with the canvas where the test says it is. */
function build(
  root: Element | undefined,
  opts: { motion?: boolean; tracking?: boolean } & Partial<PointerContext> = {}
): Built {
  const built = {
    asked: 0,
    focused: [] as (Element | undefined)[],
    origin: { x: 0, y: 0 },
    seen: [] as string[],
    stopped: false,
  } as Built;
  const { motion, tracking = true, ...rest } = opts;
  built.mouse = createPointer({
    cursor: async () => {
      built.asked++;
      return { column: 1, row: 1 };
    },
    focus: (element) => {
      built.focused.push(element);
    },
    mouse: tracking
      ? {
          motion,
          surface: {
            height: 6,
            async locate(probe) {
              const found = await probe();
              if (found) {
                built.origin = { x: 0, y: 0 };
              }
              return found !== undefined;
            },
            get origin() {
              return built.origin;
            },
            toCanvas: (column, row) =>
              built.origin
                ? { x: column - 1 - built.origin.x, y: row - 1 - built.origin.y }
                : undefined,
            width: 10,
          },
        }
      : undefined,
    root,
    stopped: () => built.stopped,
    ...rest,
  });
  return built;
}

describe('what a report is', () => {
  it('should leave a key alone', () => {
    const { mouse } = build(tree().root);

    expect(mouse.take('a')).toBe(false);
    expect(mouse.take(`${ESC}[A`)).toBe(false);
  });

  it('should claim a report whether or not anybody asked for tracking', () => {
    const { mouse, seen } = build(tree().root, { tracking: false });
    mouse.onMouse((event) => void seen.push(event.kind));

    expect(mouse.take(press(1, 1))).toBe(true);
    expect(seen, 'and route nothing').toEqual([]);
  });
});

describe('routing a report', () => {
  it('should bubble from the element under it up through its ancestors', () => {
    const { left, outer, root } = tree();
    const built = build(root);
    listen(built, [left, outer, root]);

    built.mouse.take(press(1, 1));

    expect(built.seen).toEqual(['left:mousedown', 'outer:mousedown', 'root:mousedown']);
  });

  it('should stop where something stopped it, and not reach the router after the tree', () => {
    const { left, outer, root } = tree();
    const built = build(root);
    listen(built, [outer, root]);
    left.onMouse = (event) => {
      built.seen.push('left');
      event.stop();
    };
    built.mouse.onMouse(() => void built.seen.push('router'));

    built.mouse.take(press(1, 1));

    expect(built.seen).toEqual(['left']);
  });

  it('should reach the router handlers after the tree where nothing stopped it', () => {
    const { left, outer, root } = tree();
    const built = build(root);
    listen(built, [left, outer, root]);
    built.mouse.onMouse(() => void built.seen.push('router'));

    built.mouse.take(press(1, 1));

    expect(built.seen).toEqual(['left:mousedown', 'outer:mousedown', 'root:mousedown', 'router']);
  });

  it('should read the canvas origin rather than the screen', () => {
    const { left, root } = tree();
    const built = build(root);
    built.origin = { x: 4, y: 2 };
    listen(built, [left]);

    built.mouse.take(press(5, 3));

    expect(built.seen).toEqual(['left:mousedown']);
  });

  it('should drop a press that landed off the canvas', () => {
    const { root } = tree();
    const built = build(root);
    built.mouse.onMouse((event) => void built.seen.push(event.kind));

    built.mouse.take(press(11, 1));
    built.mouse.take(press(1, 7));

    expect(built.seen).toEqual([]);
  });

  it('should reach the router with no target where it landed on no element', () => {
    const { root } = tree();
    const built = build(root);
    const targets: (Element | undefined)[] = [];
    built.mouse.onMouse((event) => void targets.push(event.target));

    built.mouse.take(press(10, 6));

    expect(targets[0]).toBeDefined();
    expect(targets[0]).toBe(root);
    const none = build(undefined);
    none.mouse.onMouse((event) => void targets.push(event.target));
    none.mouse.take(press(1, 1));
    expect(targets[1], 'no tree, no target').toBeUndefined();
  });

  it('should say where the event is, in canvas cells', () => {
    const { root } = tree();
    const built = build(root);
    const at: string[] = [];
    built.mouse.onMouse((event) => void at.push(`${event.x},${event.y}`));

    built.mouse.take(press(3, 2));

    expect(at).toEqual(['2,1']);
  });

  it('should turn the wheel over what is under it, with no motion tracked', () => {
    const { left, root } = tree();
    const built = build(root);
    listen(built, [left]);
    const ways: unknown[] = [];
    built.mouse.onMouse((event) => void ways.push(event.wheel));

    built.mouse.take(wheelUp(1, 1));

    expect(built.seen).toEqual(['left:wheel']);
    expect(ways).toEqual(['up']);
  });

  it('should not hand a handler added mid-dispatch the event that added it', () => {
    const { root } = tree();
    const built = build(root);
    built.mouse.onMouse(() => {
      built.seen.push('first');
      built.mouse.onMouse(() => void built.seen.push('late'));
    });

    built.mouse.take(press(1, 1));

    expect(built.seen).toEqual(['first']);
  });

  it('should not run a handler that unsubscribed during the dispatch', () => {
    const { root } = tree();
    const built = build(root);
    let off: (() => void) | undefined;
    built.mouse.onMouse(() => {
      built.seen.push('first');
      off?.();
    });
    off = built.mouse.onMouse(() => void built.seen.push('second'));

    built.mouse.take(press(1, 1));

    expect(built.seen).toEqual(['first']);
  });
});

describe('a click', () => {
  it('should follow a press and a release on the same element', () => {
    const { left, root } = tree();
    const built = build(root);
    listen(built, [left]);

    built.mouse.take(press(1, 1));
    built.mouse.take(release(1, 1));

    expect(built.seen).toEqual(['left:mousedown', 'left:mouseup', 'left:click']);
  });

  it('should land on the nearest box containing both ends', () => {
    const { left, outer, right, root } = tree();
    const built = build(root);
    listen(built, [left, right, outer]);

    built.mouse.take(press(1, 1));
    built.mouse.take(release(3, 1));

    expect(built.seen.filter((it) => it.endsWith(':click'))).toEqual(['outer:click']);
  });

  it('should not follow a release of a press it never saw', () => {
    const { left, root } = tree();
    const built = build(root);
    listen(built, [left]);

    built.mouse.take(release(1, 1));

    expect(built.seen).toEqual(['left:mouseup']);
  });
});

describe('the capture', () => {
  it('should send a drag to whatever the press landed on, wherever it went', () => {
    const { left, right, root } = tree();
    const built = build(root);
    listen(built, [left, right]);

    built.mouse.take(press(1, 1));
    built.mouse.take(drag(3, 1));
    built.mouse.take(release(3, 1));

    expect(built.seen).toContain('left:mousemove');
    expect(built.seen).not.toContain('right:mousemove');
    expect(built.seen).toContain('left:mouseup');
  });

  it('should report a captured position even off the canvas', () => {
    const { root } = tree();
    const built = build(root);
    const at: string[] = [];
    built.mouse.onMouse((event) => void at.push(`${event.kind}:${event.x},${event.y}`));

    built.mouse.take(press(1, 1));
    built.mouse.take(drag(15, 9));

    expect(at).toContain('mousemove:14,8');
  });

  it('should drop a motion off the canvas with nothing held', () => {
    const { root } = tree();
    const built = build(root, { motion: true });
    built.mouse.onMouse((event) => void built.seen.push(event.kind));

    built.mouse.take(move(15, 9));

    expect(built.seen).toEqual([]);
  });

  it('should forget every held button on forget(), so the next release is nobody’s', () => {
    const { left, root } = tree();
    const built = build(root);
    listen(built, [left]);

    built.mouse.take(press(1, 1));
    built.mouse.forget();
    built.seen.length = 0;
    built.mouse.take(release(15, 9));

    expect(built.seen, 'a release off the canvas with no press held').toEqual([]);
  });
});

describe('hover', () => {
  it('should be nothing at all without motion tracking', () => {
    const { left, root } = tree();
    const built = build(root);

    built.mouse.take(move(1, 1));

    expect(built.mouse.hovered).toBeUndefined();
    expect(left.states).not.toContain('hover');
  });

  it('should set the state on the whole chain, innermost first in `hovered`', () => {
    const { left, outer, root } = tree();
    const built = build(root, { motion: true });

    built.mouse.take(move(1, 1));

    expect(built.mouse.hovered).toBe(left);
    for (const element of [left, outer, root]) {
      expect(element.states).toContain('hover');
    }
  });

  it('should enter outermost first and leave innermost first, and not leave a parent it never left', () => {
    const { left, outer, right, root } = tree();
    const built = build(root, { motion: true });
    const order: string[] = [];
    for (const element of [left, right, outer, root]) {
      element.onMouse = (event) => {
        if (event.kind === 'mouseenter' || event.kind === 'mouseleave') {
          order.push(`${event.kind}:${element.id}`);
        }
      };
    }

    built.mouse.take(move(1, 1));
    expect(order).toEqual(['mouseenter:root', 'mouseenter:outer', 'mouseenter:left']);

    order.length = 0;
    built.mouse.take(move(3, 1));
    expect(order).toEqual(['mouseleave:left', 'mouseenter:right']);
  });

  it('should clear the chain on a report from outside the canvas', () => {
    const { left, root } = tree();
    const built = build(root, { motion: true });
    built.mouse.take(move(1, 1));

    built.mouse.take(move(15, 9));

    expect(built.mouse.hovered).toBeUndefined();
    expect(left.states).not.toContain('hover');
  });

  it('should hand back who was hovered on forget(), and say nothing to them', () => {
    const { left, outer, root } = tree();
    const built = build(root, { motion: true });
    built.mouse.take(move(1, 1));
    listen(built, [left]);

    const leaving = built.mouse.forget();

    expect(leaving).toEqual([left, outer, root]);
    expect(built.mouse.hovered).toBeUndefined();
    expect(built.seen, 'no leave is dispatched').toEqual([]);
  });
});

describe('click-to-focus', () => {
  it('should focus the nearest focusable ancestor of what was pressed', () => {
    const { left, root } = tree();
    const built = build(root);

    built.mouse.take(press(1, 1));

    expect(built.focused).toEqual([left]);
  });

  it('should be suppressed by stopping the press', () => {
    const { left, root } = tree();
    const built = build(root);
    left.onMouse = (event) => event.stop();

    built.mouse.take(press(1, 1));

    expect(built.focused).toEqual([]);
  });

  it('should leave the focus alone where nothing under the pointer is focusable', () => {
    const { root } = tree();
    const built = build(root);

    built.mouse.take(press(3, 1));

    expect(built.focused).toEqual([]);
  });
});

describe('learning where the canvas is', () => {
  it('should ask the context for the cursor when a report cannot be placed, once for a burst', async () => {
    const { root } = tree();
    const built = build(root);
    built.origin = undefined;

    built.mouse.take(press(1, 1));
    built.mouse.take(press(1, 1));
    built.mouse.take(press(1, 1));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(built.asked).toBe(1);
  });

  it('should ask on locate(), and ask nothing of a router that stopped', async () => {
    const { root } = tree();
    const built = build(root);
    built.stopped = true;

    await built.mouse.locate();
    expect(built.asked).toBe(0);

    built.stopped = false;
    await built.mouse.locate();
    expect(built.asked).toBe(1);
  });

  it('should ask nothing where nobody asked for the mouse', async () => {
    const built = build(tree().root, { tracking: false });

    await built.mouse.locate();

    expect(built.asked).toBe(0);
  });

  it('should leave the origin unknown, and stay quiet, over a probe that throws', async () => {
    const { root } = tree();
    const built = build(root, {
      cursor: async () => {
        throw new Error('a stream gone');
      },
    });
    built.origin = undefined;

    await expect(built.mouse.locate()).resolves.toBeUndefined();
  });
});

describe('a second press, a stopped release, a wheel off the canvas', () => {
  it('should send a second press of a held button to what is under the pointer now', () => {
    const { left, right, root } = tree();
    const built = build(root);
    listen(built, [left, right]);

    built.mouse.take(press(1, 1));
    built.mouse.take(press(3, 1));

    expect(built.seen).toEqual(['left:mousedown', 'right:mousedown']);
  });

  it('should still follow a release something stopped with a click, because they are two events', () => {
    const { left, root } = tree();
    const built = build(root);
    left.onMouse = (event) => {
      built.seen.push(`left:${event.kind}`);
      if (event.kind === 'mouseup') {
        event.stop();
      }
    };

    built.mouse.take(press(1, 1));
    built.mouse.take(release(1, 1));

    expect(built.seen).toEqual(['left:mousedown', 'left:mouseup', 'left:click']);
  });

  it('should drop a wheel turn off the canvas', () => {
    const { root } = tree();
    const built = build(root);
    built.mouse.onMouse((event) => void built.seen.push(event.kind));

    built.mouse.take(wheelUp(15, 9));

    expect(built.seen).toEqual([]);
  });

  it('should ask again for a canvas it has lost after it has found it once', async () => {
    const { root } = tree();
    const built = build(root);
    built.origin = undefined;
    built.mouse.take(press(1, 1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(built.asked).toBe(1);

    built.origin = undefined;
    built.mouse.take(press(1, 1));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(built.asked, 'the first probe is over, so the next report may start another').toBe(2);
  });

  it('should hand a drag to an element under it that hears drags, after the holder', () => {
    const { left, right, root } = tree();
    const built = build(root, { motion: true });
    listen(built, [left, right]);
    right.hearsDrags = true;

    built.mouse.take(press(1, 1));
    built.seen.length = 0;
    built.mouse.take(drag(3, 1));

    expect(built.seen.filter((it) => it.endsWith(':mousemove'))).toEqual([
      'left:mousemove',
      'right:mousemove',
    ]);
  });
});
