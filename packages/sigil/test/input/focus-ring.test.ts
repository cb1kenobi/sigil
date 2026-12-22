import {
  arrange,
  box,
  createTree,
  type Element,
  resolveStyles,
  text,
} from '../../src/element/index.js';
import { createFocusRing, type FocusState } from '../../src/input/focus-ring.js';
import { describe, expect, it } from 'vitest';

/**
 * The focus on its own: the ring, the move, and the repair for a focus that has gone.
 *
 * No router and no stream -- an element tree and a function that records whether
 * the pending sequence was thrown away (SIG-787). The router half, where a Tab or a
 * click or a paste meets the focus in a real read, stays in `input.test.ts`, which
 * was not edited in the move and is the proof it changed nothing.
 */

interface Built {
  cleared: number;
  focus: FocusState['focus'];
  reconcile: () => boolean;
}

/** A focus over a root, with a counter standing in for the sequence matcher. */
function build(root: Element | undefined, hiddenBySheet?: (element: Element) => boolean): Built {
  const built = { cleared: 0 } as Built;
  const state = createFocusRing({
    clearSequence: () => {
      built.cleared++;
    },
    hiddenBySheet,
    root,
  });
  built.focus = state.focus;
  built.reconcile = state.reconcile;
  return built;
}

/** Three focusable boxes in a container. */
function tree(): { first: Element; root: Element; second: Element; third: Element } {
  const first = box({ focusable: true }, text('one'));
  const second = box({ focusable: true }, text('two'));
  const third = box({ focusable: true }, text('three'));
  const root = box({}, first, second, third);
  return { first, root, second, third };
}

/**
 * Asserts a list of elements by identity.
 *
 * `toEqual()` compares an element by what it enumerates, which leaves out its private
 * fields and so says two different boxes are one.
 */
function same(actual: readonly Element[], expected: readonly Element[]): void {
  expect(actual.length).toBe(expected.length);
  for (const [index, element] of expected.entries()) {
    expect(actual[index]).toBe(element);
  }
}

describe('the ring', () => {
  it('should be empty with no root and with nothing focusable in it', () => {
    same(build(undefined).focus.ring(), []);
    same(build(box({}, text('plain'))).focus.ring(), []);
  });

  it('should walk in document order, and follow the tree rather than a list it kept', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    same(focus.ring(), [first, second, third]);

    const added = box({ focusable: true });
    root.insertBefore(added, second);
    same(focus.ring(), [first, added, second, third]);
  });

  it('should honour a tabindex over document order, and leave a negative one out', () => {
    const last = box({ focusable: true, tabindex: 2 });
    const early = box({ focusable: true, tabindex: 1 });
    const handle = box({ tabindex: -1 });
    const root = box({}, last, handle, early);
    const { focus } = build(root);

    same(focus.ring(), [early, last]);
    // and it can still be focused, which is what a click does
    focus.focus(handle);
    expect(focus.current.get()).toBe(handle);
  });

  it('should skip a subtree whose resolved style says display: none', () => {
    const hidden = box({ display: 'none' }, box({ focusable: true }));
    const shown = box({ focusable: true });
    const root = box({}, hidden, shown);
    resolveStyles(root);

    same(build(root).focus.ring(), [shown]);
  });

  it('should read an inline display of flex as shown until a sheet that is important says not', () => {
    const inner = box({ focusable: true });
    const section = box({ display: 'none' }, inner);
    const root = box({}, section);
    resolveStyles(root);
    section.setProp('display', 'flex');

    same(build(root).focus.ring(), [inner]);
    same(build(root, (element) => element === section).focus.ring(), []);
  });
});

describe('moving it', () => {
  it('should focus an element, and the state is what `:focus` matches', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);

    focus.focus(first);
    expect(focus.current.get()).toBe(first);
    expect(first.states).toContain('focus');

    focus.focus(second);
    expect(focus.current.get()).toBe(second);
    expect(first.states).not.toContain('focus');
    expect(second.states).toContain('focus');

    focus.focus(undefined);
    expect(focus.current.get()).toBeUndefined();
    expect(second.states).not.toContain('focus');
  });

  it('should wrap both ways, and start the ring over from nothing', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);

    focus.next();
    expect(focus.current.get(), 'Tab from nothing is the first').toBe(first);
    focus.next();
    focus.next();
    expect(focus.current.get()).toBe(third);
    focus.next();
    expect(focus.current.get(), 'wrapped').toBe(first);
    focus.previous();
    expect(focus.current.get(), 'wrapped back').toBe(third);
    focus.previous();
    expect(focus.current.get()).toBe(second);
  });

  it('should start Shift-Tab from nothing at the last', () => {
    const { root, third } = tree();
    const { focus } = build(root);

    focus.previous();
    expect(focus.current.get()).toBe(third);
  });

  it('should clear the pending sequence on a move, and not on a move to where it already is', () => {
    const { first, root } = tree();
    const built = build(root);

    built.focus.focus(first);
    expect(built.cleared).toBe(1);
    built.focus.focus(first);
    expect(built.cleared, 'nothing moved').toBe(1);
  });

  it('should carry on from where a click put the focus when it is not a Tab stop', () => {
    const { first, root, second } = tree();
    const handle = box({ tabindex: -1 });
    root.insertBefore(handle, second);
    const { focus } = build(root);

    focus.focus(handle);
    focus.next();
    expect(focus.current.get(), 'the next stop after it').toBe(second);

    focus.focus(handle);
    focus.previous();
    expect(focus.current.get(), 'and the one before it').toBe(first);
  });

  it('should start the ring over for a focused element that is no longer in the tree', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    focus.focus(second);
    second.remove();

    focus.next();
    expect(focus.current.get(), 'not on from where it sat').toBe(first);
  });

  it('should leave nothing focused where the ring is empty', () => {
    const only = box({ focusable: true });
    const root = box({}, only);
    const { focus } = build(root);
    focus.focus(only);
    only.setProp('focusable', false);

    focus.next();
    expect(focus.current.get()).toBeUndefined();
  });

  it('should tell onFocusChange once, after `current` names the new element', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    const told: string[] = [];
    const name = (element: Element | undefined): string =>
      element === first ? 'first' : element === second ? 'second' : 'nothing';
    first.onFocusChange = (_, focused) =>
      void told.push(`${focused ? 'gained' : 'lost'} with ${name(focus.current.get())} current`);
    second.onFocusChange = first.onFocusChange;

    focus.focus(first);
    expect(told).toEqual(['gained with first current']);
    focus.focus(second);

    expect(told.slice(1)).toEqual(['lost with second current', 'gained with second current']);
  });

  for (const [at, name] of [
    [1, 'losing'],
    [2, 'gaining'],
  ] as const) {
    it(`should leave one element focused when the mark callback moves the focus while the ${name} end is written`, () => {
      const { first, root, second, third } = tree();
      const { focus } = build(root);
      let marks = -1;
      createTree(root, () => {
        if (marks >= 0 && ++marks === at) {
          focus.focus(third);
        }
      });

      focus.focus(first);
      marks = 0;
      focus.focus(second);

      expect(focus.current.get()).toBe(third);
      same(
        [first, second, third].filter((el) => el.states.includes('focus')),
        [third]
      );
    });
  }

  it('should not finish a move twice when a handler moves the focus itself', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    first.onFocusChange = (_, focused) => {
      if (!focused) {
        focus.focus(third);
      }
    };

    focus.focus(first);
    focus.focus(second);

    expect(focus.current.get()).toBe(third);
    expect(first.states).not.toContain('focus');
    expect(second.states).not.toContain('focus');
    expect(third.states).toContain('focus');
  });
});

describe('the repair', () => {
  it('should do nothing where nothing is focused', () => {
    const { root } = tree();
    const { focus, reconcile } = build(root);

    expect(reconcile()).toBe(false);
    expect(focus.current.get()).toBeUndefined();
  });

  it('should do nothing where the focused element is drawn and attached', () => {
    const { root, second } = tree();
    const { focus, reconcile } = build(root);
    focus.focus(second);

    expect(reconcile()).toBe(false);
    expect(focus.current.get()).toBe(second);
  });

  it('should hand the focus to the element now at the position an unmounted one held', () => {
    const { first, root, second, third } = tree();
    const { focus, reconcile } = build(root);
    focus.focus(second);
    second.remove();

    expect(reconcile()).toBe(true);
    expect(focus.current.get(), 'the neighbour, not the top of the ring').toBe(third);
    expect(first.states).not.toContain('focus');
  });

  it('should clamp to the end of the ring when the last element goes', () => {
    const { root, second, third } = tree();
    const { focus, reconcile } = build(root);
    focus.focus(third);
    third.remove();

    expect(reconcile()).toBe(true);
    expect(focus.current.get()).toBe(second);
  });

  it('should repair a focus hidden by an ancestor as it does an unmounted one', () => {
    const inside = box({ focusable: true });
    const section = box({}, inside);
    const before = box({ focusable: true });
    const after = box({ focusable: true });
    const root = box({}, before, section, after);
    const { focus, reconcile } = build(root);
    focus.focus(inside);
    section.setProp('display', 'none');
    resolveStyles(root);

    expect(reconcile()).toBe(true);
    expect(focus.current.get()).toBe(after);
  });

  it('should leave a drawn element outside the ring where it is', () => {
    const { root } = tree();
    const handle = box({ tabindex: -1 });
    root.append(handle);
    resolveStyles(root);
    const { focus, reconcile } = build(root);
    focus.focus(handle);

    expect(reconcile()).toBe(false);
    expect(focus.current.get()).toBe(handle);
  });

  it('should drop the focus when nothing is left to take it', () => {
    const only = box({ focusable: true });
    const root = box({}, only);
    const { focus, reconcile } = build(root);
    focus.focus(only);
    only.remove();

    expect(reconcile()).toBe(true);
    expect(focus.current.get()).toBeUndefined();
  });
});

describe('the cascade question', () => {
  it('should be asked of the context at each use, so an answer that changes is read', () => {
    const inner = box({ focusable: true });
    const section = box({ display: 'none' }, inner);
    const root = box({}, section);
    resolveStyles(root);
    section.setProp('display', 'flex');
    let important = false;
    const { focus } = ((): FocusState => {
      return createFocusRing({
        clearSequence: () => {},
        get hiddenBySheet() {
          return important ? () => true : undefined;
        },
        root,
      });
    })();

    same(focus.ring(), [inner]);
    important = true;
    same(focus.ring(), []);
  });
});

describe('a tree deeper than the stack', () => {
  /** A chain `depth` deep with `leaf` at the bottom, and a Tab stop beside the top of it. */
  function chain(depth: number, leaf: Element): { root: Element; stop: Element } {
    let at = leaf;
    for (let level = 0; level < depth; level++) {
      at = box({}, at);
    }
    const stop = box({ focusable: true });
    return { root: box({}, at, stop), stop };
  }

  it('should build the ring over a chain a recursive walk would overflow on', () => {
    // about 5,000 levels cold and 8,900 warm gave out (SIG-863)
    const leaf = box({ focusable: true });
    const { root, stop } = chain(100_000, leaf);

    same(build(root).focus.ring(), [leaf, stop]);
  });

  it('should find the place of a focus that is not a Tab stop in a chain that deep', () => {
    // layout never enters a `display: none` subtree, so no frame refuses one, and
    // `documentOrder()` has no hidden subtree to stop at either
    const edge = box({ tabindex: -1 });
    const { root, stop } = chain(100_000, edge);
    const { focus } = build(root);

    focus.focus(edge);
    focus.next();

    expect(focus.current.get()).toBe(stop);
  });
});

describe('onMove', () => {
  /** Every move a listener was told of, as the elements' text. */
  function record(focus: FocusState['focus']): string[] {
    const name = (element: Element | undefined): string =>
      element === undefined ? 'nothing' : (element.children[0]?.text ?? '?');
    const moves: string[] = [];
    focus.current.onMove((previous, next) => {
      moves.push(`${name(previous)}>${name(next)}`);
    });
    return moves;
  }

  it('should be called once per move, with the element that had the focus and the one that has it', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    const moves = record(focus);
    focus.focus(first);
    focus.focus(second);
    focus.focus(third);
    focus.focus(undefined);
    expect(moves).toStrictEqual(['nothing>one', 'one>two', 'two>three', 'three>nothing']);
  });

  it('should see every move a Tab makes, with no frame between them', () => {
    const { root } = tree();
    const { focus } = build(root);
    const moves = record(focus);
    focus.next();
    focus.next();
    focus.previous();
    expect(moves).toStrictEqual(['nothing>one', 'one>two', 'two>one']);
  });

  it('should say nothing for a focus that did not move', () => {
    const { first, root } = tree();
    const { focus } = build(root);
    const moves = record(focus);
    focus.focus(first);
    focus.focus(first);
    expect(moves).toStrictEqual(['nothing>one']);
  });

  it('should already read the new focus, and be told before an onFocusChange handler', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    const order: string[] = [];
    focus.current.onMove((_, next) => {
      order.push(`move ${focus.current.get() === next}`);
    });
    second.onFocusChange = (_, focused) => {
      order.push(`change ${focused}`);
    };
    focus.focus(first);
    focus.focus(second);
    expect(order).toStrictEqual(['move true', 'move true', 'change true']);
  });

  it('should be told every move of a handler that moves the focus itself, in order', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    const moves = record(focus);
    first.onFocusChange = (_, focused) => {
      if (focused) {
        focus.focus(second);
      }
    };
    second.onFocusChange = (_, focused) => {
      if (focused) {
        focus.focus(third);
      }
    };
    focus.focus(first);
    expect(moves).toStrictEqual(['nothing>one', 'one>two', 'two>three']);
  });

  it('should tell every listener the moves in the order they committed, the move a listener made included', () => {
    // the first listener moves the focus on from one to two. The second is registered after
    // it and used to hear one>two before nothing>one, which is the move it was moved out of
    const { first, root, second } = tree();
    const { focus } = build(root);
    focus.current.onMove((_, next) => {
      if (next === first) {
        focus.focus(second);
      }
    });
    const moves = record(focus);
    focus.focus(first);
    expect(moves).toStrictEqual(['nothing>one', 'one>two']);
    expect(focus.current.get()).toBe(second);
  });

  it('should tell every listener each move of a chain in order, the listener that made it first', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    const heard: string[] = [];
    const name = (element: Element | undefined): string => element?.children[0]?.text ?? 'nothing';
    focus.current.onMove((previous, next) => {
      heard.push(`a ${name(previous)}>${name(next)}`);
      if (next === first) {
        focus.focus(second);
      } else if (next === second) {
        focus.focus(third);
      }
    });
    focus.current.onMove((previous, next) => {
      heard.push(`b ${name(previous)}>${name(next)}`);
    });
    focus.focus(first);
    expect(heard).toStrictEqual([
      'a nothing>one',
      'b nothing>one',
      'a one>two',
      'b one>two',
      'a two>three',
      'b two>three',
    ]);
  });

  it('should stop listeners that move the focus round a cycle, with a coded error and not a stack overflow', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    let calls = 0;
    focus.current.onMove((_, next) => {
      calls++;
      if (next === first) {
        focus.focus(second);
      }
    });
    focus.current.onMove((_, next) => {
      calls++;
      if (next === second) {
        focus.focus(first);
      }
    });
    let caught: unknown;
    try {
      focus.focus(first);
    } catch (err) {
      caught = err;
    }
    expect((caught as { code?: string }).code).toBe('SIGIL_FOCUS_MOVES_UNSETTLED');
    // each element is announced a hundred times and no more, to both listeners
    expect(calls).toBe(400);
  });

  it('should announce moves again after a cycle was stopped, and drop the ones that were waiting', () => {
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    let cycling = true;
    let started = false;
    focus.current.onMove((_, next) => {
      if (cycling && next === second && !started) {
        // the first announcement is to `second`, which puts it one ahead of `first` in the
        // count, so it is the one that reaches the bound and `first` is still waiting behind it
        started = true;
        focus.focus(first);
      } else if (cycling && next === first) {
        focus.focus(second);
        focus.focus(first);
      }
    });
    expect(() => focus.focus(second)).toThrow('Focus moves did not settle');
    cycling = false;
    const stoppedOn = focus.current.get()?.children[0]?.text;
    const moves = record(focus);
    focus.focus(third);
    expect(moves, 'the queue was left empty and unlatched').toStrictEqual([`${stoppedOn}>three`]);
  });

  it('should raise what listeners threw in the moves they made, with the move that made them', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    focus.current.onMove((_, next) => {
      if (next === first) {
        focus.focus(second);
        throw new Error('outer');
      }
      if (next === second) {
        throw new Error('nested');
      }
    });
    let caught: unknown;
    try {
      focus.focus(first);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AggregateError);
    expect((caught as AggregateError).errors.map((err: Error) => err.message)).toStrictEqual([
      'outer',
      'nested',
    ]);
    expect(focus.current.get()).toBe(second);
  });

  it('should stop being called once its unsubscribe has run', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    const seen: number[] = [];
    const stop = focus.current.onMove(() => seen.push(1));
    focus.focus(first);
    stop();
    stop();
    focus.focus(second);
    expect(seen).toStrictEqual([1]);
  });

  it('should call every listener though one throws, and raise what it threw after the move', () => {
    const { first, root } = tree();
    const { focus } = build(root);
    const seen: string[] = [];
    focus.current.onMove(() => {
      throw new Error('first');
    });
    focus.current.onMove(() => seen.push('second'));
    expect(() => focus.focus(first)).toThrow('first');
    expect(seen).toStrictEqual(['second']);
    expect(focus.current.get(), 'the move itself was committed').toBe(first);
  });

  it('should name the element that really had the focus when a move was superseded', () => {
    // one -> two is begun, and the mark callback moves the focus to three while it is written:
    // two never held the focus, so what happened is one -> three
    const { first, root, second, third } = tree();
    const { focus } = build(root);
    let marks = -1;
    createTree(root, () => {
      if (marks >= 0 && ++marks === 1) {
        focus.focus(third);
      }
    });
    focus.focus(first);
    const moves = record(focus);
    marks = 0;
    focus.focus(second);
    expect(moves).toStrictEqual(['one>three']);
  });

  it('should say nothing for a superseded move that ends where the focus already was', () => {
    const { first, root, second } = tree();
    const { focus } = build(root);
    let marks = -1;
    createTree(root, () => {
      if (marks >= 0 && ++marks === 1) {
        focus.focus(first);
      }
    });
    focus.focus(first);
    const moves = record(focus);
    marks = 0;
    focus.focus(second);
    expect(focus.current.get()).toBe(first);
    expect(moves, 'one never left').toStrictEqual([]);
  });

  it('should leave the ring on what a listener moved the focus to', () => {
    const { first, root, second, third } = tree();
    const { focus, reconcile } = build(root);
    focus.current.onMove((_, next) => {
      if (next === first) {
        focus.focus(third);
      }
    });
    focus.focus(second);
    focus.focus(first);
    expect(focus.current.get()).toBe(third);
    third.remove();
    expect(reconcile()).toBe(true);
    // the last place in the ring, clamped, which is where third sat -- and not first's
    expect(focus.current.get()).toBe(second);
  });

  it('should announce an onScroll move after the move it was scrolled for, with current agreeing', () => {
    // the scroll into view runs the app's `onScroll` in the middle of the commit, and
    // `focus()` is the sanctioned way to move the focus from there
    const rows = Array.from({ length: 12 }, (_, i) => text(`r${i}`, { focusable: true }));
    const content = box({ 'flex-direction': 'column', 'flex-shrink': 0 }, ...rows);
    const view = box(
      { 'flex-direction': 'column', height: 4, overflow: 'hidden', width: 10 },
      content
    );
    const root = box({}, view);
    resolveStyles(root);
    arrange(root, { height: 4, width: 10 });
    const { focus } = build(root);
    focus.focus(rows[1]!);
    const heard: string[] = [];
    focus.current.onMove((previous, next) => {
      heard.push(`r${rows.indexOf(previous!)}>r${rows.indexOf(next!)}`);
    });
    let once = true;
    view.onScroll = () => {
      if (once) {
        once = false;
        focus.focus(rows[2]!);
      }
    };
    focus.focus(rows[7]!);
    expect(heard, 'in the order the moves were made').toStrictEqual(['r1>r7', 'r7>r2']);
    expect(focus.current.get()).toBe(rows[2]);
  });

  it('should raise what a listener threw together with what the scroll threw', () => {
    const rows = Array.from({ length: 12 }, (_, i) => text(`r${i}`, { focusable: true }));
    const view = box(
      { 'flex-direction': 'column', height: 4, overflow: 'hidden', width: 10 },
      box({ 'flex-direction': 'column', 'flex-shrink': 0 }, ...rows)
    );
    const root = box({}, view);
    resolveStyles(root);
    arrange(root, { height: 4, width: 10 });
    const { focus } = build(root);
    view.onScroll = () => {
      throw new Error('scroll');
    };
    focus.current.onMove(() => {
      throw new Error('listener');
    });
    let caught: unknown;
    try {
      focus.focus(rows[7]!);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AggregateError);
    expect((caught as AggregateError).errors.map((err: Error) => err.message)).toStrictEqual([
      'listener',
      'scroll',
    ]);
    expect(focus.current.get(), 'the move itself was committed').toBe(rows[7]);
  });

  it('should be told of a repair that hands the focus on', () => {
    const { first, root } = tree();
    const { focus, reconcile } = build(root);
    focus.focus(first);
    const moves = record(focus);
    first.remove();
    expect(reconcile()).toBe(true);
    expect(moves).toStrictEqual(['one>two']);
  });
});
