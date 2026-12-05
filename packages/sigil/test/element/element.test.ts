import { createCanvas } from '../../src/canvas/index.js';
import {
  arrange,
  box,
  createTree,
  Element,
  paint,
  raw,
  renderToString,
  resolveStyles,
  text,
} from '../../src/element/index.js';
import { Cascade, parseStylesheet, Restyler } from '../../src/style/index.js';
import { describe, expect, it, vi } from 'vitest';

/**
 * The element tree, and the two passes that put one on screen.
 *
 * Read as pictures wherever a picture says it, for the reason the layout tests
 * give: a failing assertion that prints two grids says what went wrong, and one
 * that prints a box does not.
 */

/**
 * Resolves, lays out, paints, and reads the cells back as rows of text.
 *
 * The whole pipeline in four lines, which is the point: the tree is what the
 * cascade resolves over, what layout measures, and what paint walks.
 */
function picture(root: Element, width: number, height: number, restyler?: Restyler): string {
  const canvas = createCanvas({ height, width });
  resolveStyles(root, restyler);
  arrange(root, { height, width });
  canvas.paint((painter) => paint(root, painter));
  return canvas.toString();
}

describe('an element', () => {
  it('should carry what a selector matches and what layout measures', () => {
    const el = box({ class: 'panel wide', id: 'main', padding: '1' });

    // `StyleNode`'s half
    expect(el.type).toBe('box');
    expect(el.classes).toEqual(['panel', 'wide']);
    expect(el.id).toBe('main');
    expect(el.props).toEqual({ padding: '1' });

    // `LayoutNode`'s half: a resolved style from the start, so a tree can be
    // laid out before a stylesheet has ever been resolved over it
    expect(el.style.display).toBe('flex');
    expect(el.measure).toBeUndefined();
  });

  it('should measure a text and cache it until the text or the style changes', () => {
    const el = text('one two three');
    let calls = 0;
    const measure = el.measure;
    expect(measure).toBeDefined();

    const at = (width: number) => {
      calls++;
      return measure?.(width);
    };

    expect(at(5)).toMatchObject({ height: 3, minWidth: 5, width: 5 });
    // the same width twice is one measurement, which is the single most
    // repeated expensive thing in the stack
    expect(at(5)).toBe(at(5));

    el.setText('four');
    expect(at(5)).toMatchObject({ height: 1, width: 4 });
    expect(calls).toBeGreaterThan(0);
  });

  it('should throw the measurement away when the resolved style changes', () => {
    // keyed on the style *object* rather than on a list of properties: the
    // cascade hands back a new one when anything changed and the same one when
    // nothing did, so identity answers exactly the question being asked
    const el = text('one two three');
    const before = el.measure?.(20);
    expect(before).toMatchObject({ height: 1 });

    el.style = { ...el.style, whiteSpace: 'nowrap' };
    el.setProp('color', 'red');
    expect(el.measure?.(5)).toMatchObject({ height: 1, minWidth: 13 });
  });

  it('should apply text-transform where the measurement can see it', () => {
    // `textTransform` is a layout property because it changes how wide a text
    // measures, so the transform has to happen before the measure rather than
    // at paint time
    const el = text('ab cd', { 'text-transform': 'uppercase' });

    expect(picture(el, 5, 1)).toBe('AB CD');
    expect(el.displayText).toBe('AB CD');
  });

  it('should refuse to have children where children make no sense', () => {
    expect(() => text('hi').append(box())).toThrow(/cannot have children/);
    expect(() => box().setText('hi')).toThrow(/has no text/);
  });

  it('should refuse to contain itself', () => {
    const outer = box();
    const inner = box();
    outer.append(inner);

    expect(() => inner.append(outer)).toThrow(/cannot contain itself/);
    expect(() => outer.append(outer)).toThrow(/cannot contain itself/);
  });

  it('should not walk the ancestors to append a childless element', () => {
    // building one level at a time was quadratic: every append asked whether the
    // child contained its new parent, which is a walk from the parent to the root,
    // and a childless element contains nothing -- so appending to the previous
    // leaf walked a chain as long as the tree. Counted rather than timed, since a
    // walk of this length is invisible to a clock until the tree is thousands deep
    const walks = vi.spyOn(Element.prototype, 'contains');
    try {
      for (const attached of [false, true]) {
        walks.mockClear();
        const root = box();
        if (attached) {
          createTree(root);
        }
        let leaf = root;
        for (let level = 0; level < 300; level++) {
          const next = box();
          leaf.append(next);
          leaf = next;
        }
        expect(walks).toHaveBeenCalledTimes(0);
      }

      // and the walk is still made where it can find something: an element with
      // children can be an ancestor of the one it is being added to
      walks.mockClear();
      const outer = box({}, box());
      const inner = box();
      outer.append(inner);
      expect(() => inner.append(outer)).toThrow(/cannot contain itself/);
      expect(walks).toHaveBeenCalledTimes(1);
    } finally {
      walks.mockRestore();
    }
  });

  it('should move a child rather than duplicate it', () => {
    const from = box();
    const to = box();
    const child = text('x');
    from.append(child);
    to.append(child);

    expect(from.children).toEqual([]);
    expect(to.children).toEqual([child]);
    expect(child.parent).toBe(to);
  });

  it('should move a child before a sibling that comes after it', () => {
    // the index of `before` is read after the child is taken out, since taking
    // it out shifts everything behind it along by one
    const parent = box();
    const a = text('a');
    const b = text('b');
    const c = text('c');
    parent.append(a, b, c);

    parent.insertBefore(a, c);
    expect(parent.children).toEqual([b, a, c]);
  });
});

describe('a refused insertBefore', () => {
  it('should not lose the child when inserting it before itself', () => {
    // SIG-346: the child was detached before `before` was checked, and once
    // detached it was no longer a child for `before` to be found among -- so
    // the call threw and the child was gone from the tree
    // three children rather than two: with two, a detached `a` spliced at -1
    // lands back in front of `b` by luck, so the order could not fail
    const parent = box();
    const a = text('a');
    const b = text('b');
    const c = text('c');
    parent.append(a, b, c);
    const tree = createTree(parent);
    tree.take();

    expect(() => parent.insertBefore(a, a)).not.toThrow();
    expect(parent.children).toEqual([a, b, c]);
    expect(a.parent).toBe(parent);
    expect(a.tree).toBe(tree);

    // already where it was asked to go, so nothing was recorded either
    const marks = tree.take();
    expect(marks.children.size).toBe(0);
    expect(marks.removed.size).toBe(0);
  });

  it('should not detach the child when before is not a child of the target', () => {
    const from = box();
    const to = box();
    const stray = box();
    const child = text('x');
    from.append(child);
    const tree = createTree(from);
    tree.take();

    expect(() => to.insertBefore(child, stray)).toThrow(/not a child of this element/);
    expect(from.children).toEqual([child]);
    expect(child.parent).toBe(from);
    expect(child.tree).toBe(tree);

    const marks = tree.take();
    expect(marks.children.size).toBe(0);
    expect(marks.removed.size).toBe(0);
  });

  it('should refuse a child of another element as before, leaving both parents alone', () => {
    const one = box();
    const two = box();
    const child = text('x');
    const elsewhere = text('y');
    one.append(child);
    two.append(elsewhere);

    expect(() => one.insertBefore(child, elsewhere)).toThrow(/not a child of this element/);
    expect(one.children).toEqual([child]);
    expect(two.children).toEqual([elsewhere]);
  });

  it("should refuse to move a tree's root into another tree, leaving both trees alone", () => {
    // the move told only the gaining tree, so the old one went on naming a root
    // that was now another tree's, and was never told it had lost it
    const lost = box();
    const kept = text('x');
    lost.append(kept);
    const oldTree = createTree(lost);
    const into = box();
    const newTree = createTree(into);
    oldTree.take();
    newTree.take();

    expect(() => into.append(lost)).toThrow(/root element cannot be moved/);
    expect(() => into.insertBefore(lost, undefined)).toThrow(/root element cannot be moved/);

    expect(oldTree.root).toBe(lost);
    expect(lost.tree).toBe(oldTree);
    expect(lost.parent).toBeUndefined();
    expect(kept.tree).toBe(oldTree);
    expect(into.children).toEqual([]);
    expect(oldTree.take().children.size).toBe(0);
    expect(newTree.take().children.size).toBe(0);
  });

  it("should still move an element that is not a tree's root between trees", () => {
    const from = box();
    const to = box();
    const child = text('x');
    from.append(child);
    const fromTree = createTree(from);
    const toTree = createTree(to);

    to.append(child);

    expect(child.tree).toBe(toTree);
    expect(fromTree.root.children).toEqual([]);
  });

  it('should refuse a before that is not an element with the same message', () => {
    // a brand check rather than reading `#parent` off it, which threw a raw
    // TypeError naming a private member the caller has never heard of
    const from = box();
    const to = box();
    const child = text('x');
    from.append(child);

    for (const before of [null, {}, 'x']) {
      expect(() => to.insertBefore(child, before as unknown as Element)).toThrow(
        'The element to insert before is not a child of this element'
      );
    }
    expect(from.children).toEqual([child]);
    expect(child.parent).toBe(from);
  });

  it('should refuse a containing insert before anything is detached', () => {
    // already ordered this way before SIG-346, pinned so it stays that way
    const parent = box();
    const outer = box();
    const inner = box();
    parent.append(outer);
    outer.append(inner);

    expect(() => inner.insertBefore(outer, undefined)).toThrow(/cannot contain itself/);
    expect(parent.children).toEqual([outer]);
    expect(outer.parent).toBe(parent);
  });
});

describe('mutation marks', () => {
  it('should mark children when the tree changes shape, and nothing else', () => {
    const root = box();
    const tree = createTree(root);
    const child = text('hi');

    root.append(child);
    expect(tree.marks.children).toEqual(new Set([root]));
    expect(tree.marks.classes.size).toBe(0);
    expect(tree.marks.props.size).toBe(0);
  });

  it('should mark props for a style prop and classes for a class', () => {
    const root = box();
    const tree = createTree(root);

    root.setProp('color', 'red');
    expect(tree.marks.props).toEqual(new Set([root]));

    root.addClass('active');
    expect(tree.marks.classes).toEqual(new Set([root]));
  });

  it('should mark layout when a text changes, because everything after it moves', () => {
    const root = box();
    const child = text('hi');
    root.append(child);
    const tree = createTree(root);
    tree.take();

    child.setText('hello');
    expect(tree.marks.layout).toEqual(new Set([child]));
    expect(tree.marks.paint.size).toBe(0);
  });

  it('should record nothing for a write that changed nothing', () => {
    const root = box({ color: 'red', class: 'a' });
    const tree = createTree(root);

    root.setProp('color', 'red');
    root.addClass('a');
    root.setState('focus', false);

    expect(tree.marks.props.size).toBe(0);
    expect(tree.marks.classes.size).toBe(0);
  });

  it('should tell an element its focus changed when the state flips, and only then', () => {
    // the hook and `:focus` are keyed on one state, so they cannot disagree --
    // which is also why a write that changed nothing tells nobody anything
    const field = box();
    const heard: boolean[] = [];
    field.onFocusChange = (element, focused) => {
      expect(element).toBe(field);
      expect(field.states.includes('focus')).toBe(focused);
      heard.push(focused);
    };

    field.setState('focus');
    field.setState('focus');
    field.setState('hover');
    field.setState('focus', false);
    field.setState('focus', false);
    expect(heard).toEqual([true, false]);
  });

  it('should go on telling elements their focus after a handler threw', () => {
    // the queue latches while it drains, so a throw that left the latch set would
    // leave every later focus change untold for the life of the process
    const field = box();
    const heard: boolean[] = [];
    field.onFocusChange = (_, focused) => {
      heard.push(focused);
      if (focused) {
        throw new Error('boom');
      }
    };

    expect(() => field.setState('focus')).toThrow('boom');
    expect(field.states).toContain('focus');
    field.setState('focus', false);
    expect(heard).toEqual([true, false]);
  });

  it('should refuse a setState of the focus while the focus is being announced', () => {
    // taken, the write turned `:focus` on for an element nothing had moved the
    // focus to, after the announcement it should have been part of -- so its
    // handler painted the role on a second control. The router's `focus()` is
    // the spelling that works from a handler
    const a = box();
    const b = box();
    const heard: string[] = [];
    a.onFocusChange = (_, focused) => {
      heard.push(`a ${focused}`);
      b.setState('focus');
    };
    b.onFocusChange = (_, focused) => heard.push(`b ${focused}`);

    expect(() => a.setState('focus')).toThrow(/focus\.focus\(\)/);
    expect(a.states).toContain('focus');
    expect(b.states).not.toContain('focus');
    expect(heard).toEqual(['a true']);
    // and outside an announcement a direct write is still taken and told
    a.onFocusChange = undefined;
    b.setState('focus');
    expect(heard).toEqual(['a true', 'b true']);
  });

  it('should go on telling elements their focus after reading one threw', () => {
    // the drain latches while it walks, and the state is read outside the
    // handler's own `try` -- a throw there used to leave the latch set, and every
    // later focus change in the process committed and told nobody
    const a = box();
    const b = box();
    const heard: string[] = [];
    a.onFocusChange = (_, focused) => heard.push(`a ${focused}`);
    b.onFocusChange = (_, focused) => heard.push(`b ${focused}`);
    Object.defineProperty(a, 'states', {
      configurable: true,
      get() {
        throw new Error('unreadable');
      },
    });

    expect(() => a.setState('focus')).toThrow('unreadable');
    delete (a as { states?: unknown }).states;
    b.setState('focus');
    expect(heard).toEqual(['b true']);
    // and the element whose state could not be read is told at its next change,
    // rather than skipped as though it had heard the one it missed
    a.setState('focus', false);
    expect(heard).toEqual(['b true', 'a false']);
  });

  it('should keep both errors when the mark callback and the focus handler throw outside a move', () => {
    // the handler is told from a `finally` around the mark, and a `finally` that
    // throws replaces what the `try` was carrying -- so the mark's error was lost
    const root = box();
    const a = box();
    root.append(a);
    createTree(root, () => {
      throw new Error('mark');
    });
    a.onFocusChange = () => {
      throw new Error('handler');
    };

    let caught: unknown;
    try {
      a.setState('focus');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AggregateError);
    expect((caught as AggregateError).errors.map((error: Error) => error.message)).toEqual([
      'mark',
      'handler',
    ]);
    expect(a.states).toContain('focus');
  });

  it('should record nothing at all for a subtree not in a tree yet', () => {
    // a page being built before it is attached has nothing on screen to
    // invalidate, and marking every `append()` would hand the first frame a set
    // naming every element in it
    const detached = box(undefined, text('a'), text('b'));
    const root = box();
    const tree = createTree(root);

    detached.append(text('c'));
    expect(tree.marks.children.size).toBe(0);

    // and joining a tree carries membership down the whole subtree
    root.append(detached);
    tree.take();
    detached.children[0].setText('changed');
    expect(tree.marks.layout.size).toBe(1);
  });

  it('should drain on take() so a mutation during a frame lands in the next set', () => {
    const root = box();
    const tree = createTree(root);
    root.setProp('color', 'red');

    const taken = tree.take();
    expect(taken.props).toEqual(new Set([root]));
    expect(tree.marks.props.size).toBe(0);

    root.setProp('color', 'blue');
    expect(taken.props).toEqual(new Set([root]));
    expect(tree.marks.props).toEqual(new Set([root]));
  });
});

describe('focus-within', () => {
  /** root > [left > [list > [row]], right > [field]] */
  function panes() {
    const row = text('row');
    const list = box({}, row);
    const left = box({}, list);
    const field = box();
    const right = box({}, field);
    const root = box({}, left, right);
    return { field, left, list, right, root, row };
  }

  const within = (element: Element): boolean => element.states.includes('focus-within');

  it('should be on the focused element and every ancestor of it, and nowhere else', () => {
    // CSS's rule: the element that has the focus matches `:focus-within` too
    const { field, left, list, right, root, row } = panes();
    list.setState('focus');
    expect([root, left, list].every(within)).toBe(true);
    expect([row, right, field].some(within)).toBe(false);
  });

  it('should move with the focus, leaving the ancestors the two ends share lit', () => {
    const { field, left, list, right, root } = panes();
    const tree = createTree(root);
    list.setState('focus');
    tree.take();

    list.setState('focus', false);
    field.setState('focus');
    expect([root, right, field].every(within)).toBe(true);
    expect([left, list].some(within)).toBe(false);
    // the two chains below the ancestor they share, each end's own flip being
    // its `classes` mark -- the root went off and on again, and is marked both
    // times, which is the one redundancy a move through nothing pays
    expect(tree.marks.within).toEqual(new Set([left, root, right]));
    expect(tree.marks.classes).toEqual(new Set([list, field]));
  });

  it('should mark only the ancestors a move turned on or off', () => {
    const { field, left, list, right, root } = panes();
    const tree = createTree(root);
    list.setState('focus');
    field.setState('focus');
    tree.take();

    // two focused is a direct write's doing; taking one away leaves the root lit
    list.setState('focus', false);
    expect(tree.marks.within).toEqual(new Set([left]));
    expect([root, right].every(within)).toBe(true);
  });

  it('should go out on the old ancestors when a focused subtree is removed', () => {
    // the subtree keeps its focus, and with it its own `focus-within`; the
    // parents it left no longer contain the focus
    const { left, list, right, root, row } = panes();
    const tree = createTree(root);
    row.setState('focus');
    tree.take();

    left.removeChild(list);
    expect([root, left].some(within)).toBe(false);
    expect([list, row].every(within)).toBe(true);
    expect(tree.marks.within).toEqual(new Set([left, root]));

    // and come on in the new ones when it is put back somewhere else
    tree.take();
    right.append(list);
    expect([root, right].every(within)).toBe(true);
    expect(tree.marks.within).toEqual(new Set([right, root]));
  });

  it('should follow a focused subtree moved from one parent to another in one call', () => {
    const { left, list, right, root } = panes();
    list.setState('focus');
    right.insertBefore(list, undefined);
    expect(within(left)).toBe(false);
    expect([root, right, list].every(within)).toBe(true);
  });

  it('should refuse a setState of focus-within, which is reported rather than set', () => {
    const { list } = panes();
    expect(() => list.setState('focus-within' as 'focus')).toThrow(/move the focus instead/);
    expect(within(list)).toBe(false);
  });

  it('should have carried every count before the mark callback runs', () => {
    // the callback runs inside `setState()`, so one that reads an ancestor's
    // state must find the move already finished up the whole chain
    const { left, list, root } = panes();
    const seen: boolean[] = [];
    createTree(root, () => seen.push(within(root) && within(left)));
    list.setState('focus');
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });
});

describe('a mark callback that mutates the tree', () => {
  /** Every element reachable from `root`, with repeats, so a child held twice shows. */
  function walk(root: Element): Element[] {
    return [root, ...root.children.flatMap(walk)];
  }

  /** How many times `child` sits in some parent's children across the whole tree. */
  function held(root: Element, child: Element): number {
    return walk(root).filter((at) => at === child).length;
  }

  it('should leave a child in the tree once when a callback re-inserts it mid-move', () => {
    // SIG-450: the move took the child out, the removal's own callback put it
    // back into the same parent, and the insert then spliced it in a second time
    const kid = box();
    const sibling = box();
    const from = box({}, kid);
    const to = box({}, sibling);
    const root = box({}, from, to);
    let armed = true;
    createTree(root, () => {
      if (armed) {
        armed = false;
        to.insertBefore(kid, sibling);
      }
    });

    to.insertBefore(kid, undefined);

    expect(held(root, kid)).toBe(1);
    expect(to.children.filter((child) => child === kid)).toHaveLength(1);
    expect(from.children).toEqual([]);
    expect(kid.parent).toBe(to);
  });

  it('should leave a child in the tree once when a callback moves it elsewhere', () => {
    // the other half of the same defect: two parents each holding the child,
    // with `parent` naming only one of them
    const kid = box();
    const from = box({}, kid);
    const first = box();
    const second = box();
    const root = box({}, from, first, second);
    let armed = true;
    createTree(root, () => {
      if (armed) {
        armed = false;
        second.insertBefore(kid, undefined);
      }
    });

    first.insertBefore(kid, undefined);

    expect(held(root, kid)).toBe(1);
    expect(kid.parent).toBe(second);
    expect(first.children).toEqual([]);
  });

  it('should see a tree that agrees with itself from every callback a move makes', () => {
    const kid = box();
    const from = box({}, kid);
    const to = box();
    const root = box({}, from, to);
    const seen: number[] = [];
    createTree(root, () => seen.push(held(root, kid)));

    to.insertBefore(kid, undefined);

    expect(seen).toHaveLength(1);
    expect(seen.every((count) => count === 1)).toBe(true);
  });

  it('should take out the child asked for when a callback removes it first', () => {
    // the removal read an index, ran the callback, and spliced the index: a
    // callback that removed the same child left that index on its next sibling
    const first = box();
    const second = box();
    const third = box();
    const root = box({}, first, second, third);
    let armed = true;
    createTree(root, () => {
      if (armed) {
        armed = false;
        root.removeChild(second);
      }
    });

    root.removeChild(second);

    expect(root.children).toEqual([first, third]);
  });

  it('should call both trees back when a child moves from one to the other', () => {
    const kid = box();
    const from = box({}, kid);
    const to = box();
    const heard: string[] = [];
    createTree(from, () => heard.push('from'));
    createTree(to, () => heard.push('to'));

    to.insertBefore(kid, undefined);

    expect(heard.sort()).toEqual(['from', 'to']);
    expect(from.children).toEqual([]);
    expect(to.children).toEqual([kid]);
  });

  it('should keep the focus-within counts right when a callback re-inserts the focused child', () => {
    const field = box();
    const left = box({}, field);
    const right = box();
    const other = box();
    const root = box({}, left, right, other);
    field.setState('focus');
    const within = (element: Element): boolean => element.states.includes('focus-within');
    let armed = true;
    createTree(root, () => {
      if (armed) {
        armed = false;
        other.insertBefore(field, undefined);
      }
    });

    right.insertBefore(field, undefined);

    expect(field.parent).toBe(other);
    expect(held(root, field)).toBe(1);
    expect([within(left), within(right), within(other), within(root)]).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('should call the losing tree back even when the gaining tree callback throws', () => {
    const kid = box();
    const from = box({}, kid);
    const to = box();
    const heard: string[] = [];
    createTree(from, () => heard.push('from'));
    createTree(to, () => {
      throw new Error('to');
    });

    expect(() => to.insertBefore(kid, undefined)).toThrow('to');

    expect(heard).toEqual(['from']);
    expect(to.children).toEqual([kid]);
  });

  it('should raise several throwing tree callbacks as one aggregate', () => {
    const kid = box();
    const from = box({}, kid);
    const to = box();
    createTree(from, () => {
      throw new Error('from');
    });
    createTree(to, () => {
      throw new Error('to');
    });

    let raised: unknown;
    try {
      to.insertBefore(kid, undefined);
    } catch (error) {
      raised = error;
    }

    expect(raised).toBeInstanceOf(AggregateError);
    expect((raised as AggregateError).message).toBe('More than one tree callback threw');
    // the gaining tree's callback first, then the losing tree's, as they are called
    expect((raised as AggregateError).errors.map((e: Error) => e.message)).toEqual(['to', 'from']);
  });

  it('should call a tree back once when a callback takes the parent out of it', () => {
    const kid = box();
    const from = box({}, kid);
    const to = box();
    const root = box({}, from, to);
    let calls = 0;
    createTree(root, () => {
      calls++;
      if (calls === 1) {
        root.removeChild(to);
      }
    });

    to.insertBefore(kid, undefined);

    // the insert's own, and the nested removal's -- and not a third for the
    // tree the insert started in
    expect(calls).toBe(2);
  });
});

describe('arrange and paint', () => {
  it('should write every box back onto the element that earned it', () => {
    const first = text('aa');
    const second = text('bb');
    const root = box({ 'flex-direction': 'column' }, first, second);

    resolveStyles(root);
    arrange(root, { height: 2, width: 4 });

    expect(root.box).toEqual({ height: 2, width: 4, x: 0, y: 0 });
    expect(first.box).toMatchObject({ y: 0 });
    expect(second.box).toMatchObject({ y: 1 });
  });

  it('should draw a border around the border box', () => {
    const root = box({ border: 'single', height: '3', width: '6' }, text('hi'));

    expect(picture(root, 6, 3)).toBe(['┌────┐', '│hi  │', '└────┘'].join('\n'));
  });

  it('should draw each border style with its own characters', () => {
    const of = (style: string) =>
      picture(box({ border: style, height: '2', width: '2' }), 2, 2).split('\n')[0];

    expect(of('single')).toBe('┌┐');
    expect(of('round')).toBe('╭╮');
    expect(of('double')).toBe('╔╗');
    expect(of('bold')).toBe('┏┓');
    expect(of('ascii')).toBe('++');
  });

  it('should paint later siblings over earlier ones', () => {
    // document order is paint order. `z-index` parses and is not read here,
    // which is SIG-64's along with clipping
    const root = box({ 'flex-direction': 'column', height: '2', width: '4' });
    const under = text('aaaa');
    const over = text('bb', { position: 'relative', top: '-1' });
    root.append(under, over);

    expect(picture(root, 4, 2)).toBe(['bbaa', ''].join('\n'));
  });

  it('should honour text-align inside the box the layout gave it', () => {
    const root = box({ 'flex-direction': 'column', width: '6' });
    root.append(text('ab', { 'text-align': 'right' }), text('cd', { 'text-align': 'center' }));

    expect(picture(root, 6, 2)).toBe(['    ab', '  cd'].join('\n'));
  });

  it('should skip a hidden element without skipping a descendant that is not', () => {
    // `visibility` inherits, so a descendant is hidden because it inherited the
    // value rather than because this one was -- and one that sets `visible` is
    // drawn, which is CSS and is why this is a skip rather than a return
    const inner = text('in', { visibility: 'visible' });
    const root = box({ 'flex-direction': 'column', visibility: 'hidden', width: '4' });
    root.append(text('out'), inner);

    expect(picture(root, 4, 2)).toBe(['', 'in'].join('\n'));
  });

  it('should give a display: none element no box and paint nothing', () => {
    const gone = text('gone', { display: 'none' });
    const root = box({ 'flex-direction': 'column', width: '4' }, gone, text('here'));

    expect(picture(root, 4, 2)).toBe(['here', ''].join('\n'));
  });

  it('should let a raw element paint its own cells', () => {
    // the trapdoor: a sparkline, an image, anything the layout engine cannot
    // express. It is measured and placed like a text, and what goes inside the
    // box it got is its own business
    const spark = raw(
      {
        measure: () => ({ height: 1, minWidth: 4, width: 4 }),
        paint: (painter, area) => {
          for (let i = 0; i < area.width; i++) {
            painter.text(area.x + i, area.y, '▁▃▅▇'[i % 4]);
          }
        },
      },
      { 'margin-left': '1' }
    );

    expect(picture(box({ width: '5' }, spark), 5, 1)).toBe(' ▁▃▅▇');
  });
});

describe('the tree against the cascade', () => {
  it('should resolve a stylesheet over the tree it satisfies', () => {
    // the whole point of an element satisfying `StyleTarget`: the cascade
    // written for literals in tests resolves this with nothing added
    const sheet = parseStylesheet(`
      box { padding: 1 }
      .loud { color: red }
    `);
    const label = text('hi', { class: 'loud' });
    const root = box({ class: 'panel' }, label);
    const restyler = new Restyler(new Cascade([sheet]));

    // the resolved styles reach layout, which is the other half of it: the
    // padding is the sheet's, and the text sits inside it
    expect(picture(root, 6, 3, restyler)).toBe(['', ' hi', ''].join('\n'));
    expect(root.style.paddingTop).toBe(1);
    expect(label.style.color).not.toBe(root.style.color);
  });
});

describe('a tree too deep to recurse over', () => {
  // far past where a call per level gives out -- about 5,000 levels for the walk that
  // carries a tree's membership down a subtree in a fresh process, about 12,000 once
  // warm, and a worker has a larger stack than a process does -- so each test fails with a `RangeError` if its walk recurses (SIG-776)
  const DEPTH = 300_000;

  /** A chain built bottom-up, which has no recursion of its own to run out of. */
  function chain(depth = DEPTH): { leaf: Element; top: Element } {
    const leaf = box();
    let top = leaf;
    for (let level = 1; level < depth; level++) {
      top = box({}, top);
    }
    return { leaf, top };
  }

  it('should put every level of a subtree into a tree and take it out again', () => {
    const { leaf, top } = chain();
    const root = box();
    const tree = createTree(root);

    root.append(top);
    expect(leaf.tree).toBe(tree);

    top.remove();
    expect(leaf.tree).toBeUndefined();
  });

  it('should say what is wrong rather than overflow when the tree cannot be laid out', () => {
    // the style walk used to give out first, at about 3,900 levels, with the
    // engine's own message -- before layout, which says what it is, was reached
    const { top } = chain(100_000);

    expect(() => renderToString(top, { width: 10 })).toThrow(/nested too deeply to lay out/);
  });
});

describe('the scrolled mark', () => {
  const fresh = () => {
    const parent = box();
    const child = box();
    parent.append(child);
    const tree = createTree(parent);
    tree.take();
    return { child, tree };
  };

  it('should be recorded by moved() with a paint and no layout, and without an offset', () => {
    const { child, tree } = fresh();

    child.moved();

    const marks = tree.take();
    expect([...marks.scrolled]).toEqual([child]);
    expect([...marks.paint]).toEqual([child]);
    expect(marks.layout.size).toBe(0);
    expect(child.scroll).toBeUndefined();
  });

  it('should be recorded by scrollTo(), with the layout a scroll asks for', () => {
    const { child, tree } = fresh();

    child.scrollTo(0, 3);

    const marks = tree.take();
    expect([...marks.scrolled]).toEqual([child]);
    expect([...marks.layout]).toEqual([child]);
  });

  it('should be left out of a scrollTo() that says the content was carried with the offset', () => {
    const { child, tree } = fresh();
    let heard = 0;
    child.onScroll = () => heard++;

    child.scrollTo(0, 3, { carried: true });

    const marks = tree.take();
    expect(marks.scrolled.size).toBe(0);
    // still an offset, still laid out and still announced: only the claim about the text is dropped
    expect(child.scroll).toEqual({ x: 0, y: 3 });
    expect([...marks.layout]).toEqual([child]);
    expect(heard).toBe(1);
  });

  it('should still be recorded where a carried scroll shares its frame with a plain one', () => {
    const { child, tree } = fresh();

    child.scrollTo(0, 1);
    child.scrollTo(0, 3, { carried: true });

    expect([...tree.take().scrolled]).toEqual([child]);
  });

  it('should not run onScroll for moved(), because nothing scrolled', () => {
    const { child } = fresh();
    let heard = 0;
    child.onScroll = () => heard++;

    child.moved();

    expect(heard).toBe(0);
  });
});
