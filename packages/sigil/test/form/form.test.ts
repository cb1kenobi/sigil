import { box, type Element } from '../../src/element/index.js';
import { createForm, touchOnLeave } from '../../src/form/index.js';
import { createFocusRing } from '../../src/input/focus-ring.js';
import { createRoot } from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { afterEach, describe, expect, it } from 'vitest';

describe('createForm', () => {
  const make = () =>
    createForm(
      { a: 'x', b: false },
      { a: (a, { b }) => (b && a === '' ? 'a is needed while b is on' : undefined) }
    );

  it('should be clean and valid as built', () => {
    const form = make();
    expect(form.dirty.get()).toBe(false);
    expect(form.valid.get()).toBe(true);
    expect(form.errors.get()).toStrictEqual([]);
  });

  it('should be dirty while a field differs from what was saved, and clean again when it is put back', () => {
    const form = make();
    form.fields.a.value.set('y');
    expect(form.fields.a.changed.get()).toBe(true);
    expect(form.fields.b.changed.get()).toBe(false);
    expect(form.dirty.get()).toBe(true);
    form.fields.a.value.set('x');
    expect(form.dirty.get()).toBe(false);
  });

  it('should re-run a check when another field it reads changes', () => {
    const form = make();
    form.fields.a.value.set('');
    expect(form.valid.get()).toBe(true);
    form.fields.b.value.set(true);
    expect(form.errors.get()).toStrictEqual(['a']);
    expect(form.fields.a.error.get()).toBe('a is needed while b is on');
  });

  it('should say nothing under a field until it is touched, and then follow the value', () => {
    const form = make();
    form.fields.b.value.set(true);
    form.fields.a.value.set('');
    expect(form.fields.a.message.get()).toBe('');
    form.touch('a');
    expect(form.fields.a.message.get()).toBe('a is needed while b is on');
    form.fields.a.value.set('z');
    expect(form.fields.a.message.get()).toBe('');
  });

  it('should touch every field when touched with no key, which is a refused submit', () => {
    const form = make();
    form.touch();
    expect(form.fields.a.touched.get()).toBe(true);
    expect(form.fields.b.touched.get()).toBe(true);
  });

  it('should save on commit and put the saved values back on revert', () => {
    const form = make();
    form.fields.a.value.set('y');
    form.touch();
    expect(form.commit()).toStrictEqual({ a: 'y', b: false });
    expect(form.dirty.get()).toBe(false);
    expect(form.fields.a.touched.get()).toBe(false);

    form.fields.a.value.set('w');
    form.fields.b.value.set(true);
    form.touch();
    form.revert();
    expect(form.values()).toStrictEqual({ a: 'y', b: false });
    expect(form.dirty.get()).toBe(false);
    expect(form.fields.a.touched.get(), 'a cancelled form says nothing about its fields').toBe(
      false
    );
  });

  it('should list the fields with something wrong in the order they were declared', () => {
    const form = createForm({ a: '', b: '', c: '' }, { a: () => 'a', b: () => 'b', c: () => 'c' });
    expect(form.errors.get()).toStrictEqual(['a', 'b', 'c']);
  });

  it('should touch only the field it was given a key for', () => {
    const form = make();
    form.touch('a');
    expect(form.fields.a.touched.get()).toBe(true);
    expect(form.fields.b.touched.get()).toBe(false);
  });

  it('should not read a NaN as a change from the NaN that was saved', () => {
    const form = createForm({ n: Number.NaN });
    expect(form.dirty.get()).toBe(false);
  });

  it('should not follow the object it was built from', () => {
    const initial = { a: 'x', b: false };
    const form = createForm(initial);
    initial.a = 'changed';
    form.fields.a.value.set('y');
    form.revert();
    expect(form.values().a).toBe('x');
  });
});

describe('touchOnLeave', () => {
  const make = () => {
    const form = createForm({ a: '', b: '' });
    const first = box();
    const second = box();
    const focus = new State<Element | undefined>(undefined);
    touchOnLeave(
      focus,
      form,
      new Map<Element, 'a' | 'b'>([
        [first, 'a'],
        [second, 'b'],
      ])
    );
    flush();
    return { first, focus, form, second };
  };

  it('should touch nothing while the focus arrives', () => {
    const { first, focus, form } = make();
    focus.set(first);
    flush();
    expect(form.fields.a.touched.get(), 'a field is touched on leaving, not on arriving').toBe(
      false
    );
  });

  it('should touch a field when the focus leaves it for another', () => {
    const { first, focus, form, second } = make();
    focus.set(first);
    flush();
    focus.set(second);
    flush();
    expect(form.fields.a.touched.get()).toBe(true);
    expect(form.fields.b.touched.get()).toBe(false);
  });

  it('should touch a field when the focus leaves it for nothing', () => {
    const { first, focus, form } = make();
    focus.set(first);
    flush();
    focus.set(undefined);
    flush();
    expect(form.fields.a.touched.get()).toBe(true);
  });

  it('should touch nothing for an element it was not told about', () => {
    const { focus, form, second } = make();
    focus.set(box());
    flush();
    focus.set(second);
    flush();
    expect(form.fields.a.touched.get()).toBe(false);
    expect(form.fields.b.touched.get()).toBe(false);
  });

  it('should stop watching when the owner it was called under is disposed', () => {
    const form = createForm({ a: '' });
    const only = box();
    const focus = new State<Element | undefined>(undefined);
    let dispose = (): void => {};
    createRoot((end) => {
      dispose = end;
      touchOnLeave(focus, form, new Map<Element, 'a'>([[only, 'a']]));
    });
    flush();
    focus.set(only);
    flush();
    dispose();
    focus.set(undefined);
    flush();
    expect(form.fields.a.touched.get()).toBe(false);
  });
});

/**
 * The same form over the router's own focus, which is what `input.focus.current` is, with no
 * frame between one move and the next -- a fast Tab-Tab, or keys buffered behind a slow frame.
 */
describe('touchOnLeave over the router focus (SIG-1371)', () => {
  const make = () => {
    const form = createForm({ a: '', b: '', c: '' });
    const first = box({ focusable: true });
    const second = box({ focusable: true });
    const third = box({ focusable: true });
    const root = box({}, first, second, third);
    const { focus } = createFocusRing({ clearSequence: () => {}, root });
    touchOnLeave(
      focus.current,
      form,
      new Map<Element, 'a' | 'b' | 'c'>([
        [first, 'a'],
        [second, 'b'],
        [third, 'c'],
      ])
    );
    flush();
    return { first, focus, form, second, third };
  };

  it('should touch the field the focus passed through when it went from A to C in one frame', () => {
    const { first, focus, form, second, third } = make();
    focus.focus(first);
    focus.focus(second);
    focus.focus(third);
    flush();
    expect(form.fields.a.touched.get()).toBe(true);
    expect(form.fields.b.touched.get(), 'the field in the middle was left too').toBe(true);
    expect(form.fields.c.touched.get(), 'the field it ends on has not been left').toBe(false);
  });

  it('should touch the field the focus left and came back to within one frame', () => {
    const { first, focus, form, second } = make();
    focus.focus(first);
    flush();
    focus.focus(second);
    focus.focus(first);
    flush();
    expect(form.fields.a.touched.get(), 'out and back is still a leave').toBe(true);
    expect(form.fields.b.touched.get()).toBe(true);
  });

  it('should touch what a Tab and a Shift-Tab walked past, with no frame between them', () => {
    const { first, focus, form } = make();
    focus.focus(first);
    focus.next();
    focus.next();
    focus.previous();
    expect(form.fields.a.touched.get()).toBe(true);
    expect(form.fields.b.touched.get()).toBe(true);
    expect(form.fields.c.touched.get()).toBe(true);
  });

  it('should touch nothing while the focus arrives', () => {
    const { first, focus, form } = make();
    focus.focus(first);
    flush();
    expect(form.fields.a.touched.get(), 'touched means left once').toBe(false);
  });

  it('should touch the field as the focus leaves it and not on the frame after', () => {
    const { first, focus, form, second } = make();
    focus.focus(first);
    focus.focus(second);
    // no flush: a frame has not run, which is the whole of the defect
    expect(form.fields.a.touched.get()).toBe(true);
  });

  it('should touch a field when the focus leaves it for nothing', () => {
    const { first, focus, form } = make();
    focus.focus(first);
    focus.focus(undefined);
    expect(form.fields.a.touched.get()).toBe(true);
  });

  it('should touch nothing for an element it was not told about', () => {
    const form = createForm({ a: '' });
    const known = box({ focusable: true });
    const stranger = box({ focusable: true });
    const { focus } = createFocusRing({ clearSequence: () => {}, root: box({}, known, stranger) });
    touchOnLeave(focus.current, form, new Map<Element, 'a'>([[known, 'a']]));
    focus.focus(stranger);
    focus.focus(known);
    expect(form.fields.a.touched.get()).toBe(false);
  });

  it('should stop listening when the owner it was called under is disposed', () => {
    const form = createForm({ a: '' });
    const only = box({ focusable: true });
    const { focus } = createFocusRing({ clearSequence: () => {}, root: box({}, only) });
    let dispose = (): void => {};
    createRoot((end) => {
      dispose = end;
      touchOnLeave(focus.current, form, new Map<Element, 'a'>([[only, 'a']]));
    });
    focus.focus(only);
    dispose();
    focus.focus(undefined);
    expect(form.fields.a.touched.get()).toBe(false);
  });

  it('should stop listening when the function it returned is called, with no owner (SIG-1375)', () => {
    const form = createForm({ a: '' });
    const only = box({ focusable: true });
    const { focus } = createFocusRing({ clearSequence: () => {}, root: box({}, only) });
    const stop = touchOnLeave(focus.current, form, new Map<Element, 'a'>([[only, 'a']]));
    focus.focus(only);
    stop();
    focus.focus(undefined);
    expect(form.fields.a.touched.get(), 'a stopped listener touches nothing').toBe(false);
  });

  it('should stop a source with only get() when the function it returned is called, with no owner (SIG-1375)', () => {
    const form = createForm({ a: '' });
    const only = box();
    const source = new State<Element | undefined>(undefined);
    const stop = touchOnLeave(source, form, new Map<Element, 'a'>([[only, 'a']]));
    flush();
    source.set(only);
    flush();
    stop();
    source.set(undefined);
    flush();
    expect(form.fields.a.touched.get()).toBe(false);
  });

  it('should stop a source with only get() when the owner and the caller both stop it (SIG-1375)', () => {
    const form = createForm({ a: '' });
    const only = box();
    const source = new State<Element | undefined>(undefined);
    let dispose = (): void => {};
    let stop = (): void => {};
    createRoot((end) => {
      dispose = end;
      stop = touchOnLeave(source, form, new Map<Element, 'a'>([[only, 'a']]));
    });
    flush();
    source.set(only);
    flush();
    dispose();
    stop();
    source.set(undefined);
    flush();
    expect(form.fields.a.touched.get()).toBe(false);
  });

  it('should stop once, and leave every other listener, when the owner and the caller both stop it (SIG-1375)', () => {
    const form = createForm({ a: '' });
    const only = box({ focusable: true });
    const { focus } = createFocusRing({ clearSequence: () => {}, root: box({}, only) });
    // subscribed first, so an unsubscribe that removed whichever listener it found when called
    // a second time would take this one rather than nothing
    const heard: (Element | undefined)[] = [];
    focus.current.onMove((previous) => {
      heard.push(previous);
    });
    let dispose = (): void => {};
    let stop = (): void => {};
    createRoot((end) => {
      dispose = end;
      stop = touchOnLeave(focus.current, form, new Map<Element, 'a'>([[only, 'a']]));
    });
    dispose();
    stop();
    focus.focus(only);
    focus.focus(undefined);
    expect(heard, 'the other listener heard both moves').toEqual([undefined, only]);
    expect(form.fields.a.touched.get(), 'a stopped listener touches nothing').toBe(false);
  });

  it('should unsubscribe from a source once, when its unsubscribe does not survive a second call (SIG-1375)', () => {
    const form = createForm({ a: '' });
    const only = box();
    type Move = (previous: Element | undefined, next: Element | undefined) => void;
    const listeners: Move[] = [];
    let focused: Element | undefined;
    // the hand-written unsubscribe a custom source is likely to have: called a second time,
    // `indexOf()` is -1 and `splice(-1, 1)` takes the last listener, whoever that is
    const source = {
      get: (): Element | undefined => focused,
      onMove(listener: Move): () => void {
        listeners.push(listener);
        return () => {
          listeners.splice(listeners.indexOf(listener), 1);
        };
      },
    };
    const move = (next: Element | undefined): void => {
      const previous = focused;
      focused = next;
      for (const listener of listeners.slice()) {
        listener(previous, next);
      }
    };
    const heard: (Element | undefined)[] = [];
    source.onMove((previous) => {
      heard.push(previous);
    });
    let dispose = (): void => {};
    let stop = (): void => {};
    createRoot((end) => {
      dispose = end;
      stop = touchOnLeave(source, form, new Map<Element, 'a'>([[only, 'a']]));
    });
    dispose();
    stop();
    move(only);
    move(undefined);
    expect(heard, 'the other listener heard both moves').toEqual([undefined, only]);
    expect(form.fields.a.touched.get(), 'a stopped listener touches nothing').toBe(false);
  });

  it('should leave a source with only get() read once per frame, which is a limit and not a promise', () => {
    const form = createForm({ a: '', b: '', c: '' });
    const [first, second, third] = [box(), box(), box()];
    const source = new State<Element | undefined>(undefined);
    touchOnLeave(
      source,
      form,
      new Map<Element, 'a' | 'b' | 'c'>([
        [first, 'a'],
        [second, 'b'],
        [third, 'c'],
      ])
    );
    flush();
    source.set(first);
    flush();
    source.set(second);
    source.set(third);
    flush();
    expect(form.fields.a.touched.get()).toBe(true);
    expect(form.fields.b.touched.get(), 'the frame never saw the focus on b').toBe(false);
  });
});

interface Asked {
  answer(message?: string): void;
  fail(reason?: unknown): void;
  readonly signal: AbortSignal;
  readonly value: string;
}

/** Lets the default microtask scheduler flush and a settled promise's callbacks run. */
async function settled(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

/** Types into the field and lets the effect that starts the load run, as a frame would. */
function edit(
  form: { fields: { name: { value: { set(value: string): void } } } },
  value: string
): void {
  form.fields.name.value.set(value);
  flush();
}

describe('createForm, with an asynchronous check', () => {
  // a form built outside an owner keeps its effect until it is disposed
  const built: { dispose(): void }[] = [];
  afterEach(() => {
    for (const form of built.splice(0)) {
      form.dispose();
    }
  });

  const names = (value: string) => (value.length < 3 ? 'At least 3 characters' : undefined);

  /** A form whose `name` check waits for the test to answer it, and records what it was asked. */
  const make = (saved = 'ada') => {
    const asked: Asked[] = [];
    const form = createForm(
      { name: saved, note: '' },
      { name: names },
      {
        asyncChecks: {
          name: (value, signal) =>
            new Promise<string | undefined>((resolve, reject) => {
              asked.push({
                answer: (message) => resolve(message),
                fail: (reason) => reject(reason),
                signal,
                value,
              });
            }),
        },
      }
    );
    built.push(form);
    return { asked, form };
  };

  it('should not ask about what was saved', async () => {
    const { asked, form } = make();
    await settled();
    expect(asked).toStrictEqual([]);
    expect(form.fields.name.pending.get()).toBe(false);
    expect(form.valid.get()).toBe(true);
  });

  it('should be pending, and not valid, from the edit until the answer lands', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    expect(asked.map((each) => each.value)).toStrictEqual(['grace']);
    expect(form.fields.name.pending.get()).toBe(true);
    expect(form.pending.get()).toBe(true);
    expect(form.fields.name.error.get(), 'nothing is wrong until something says so').toBe(
      undefined
    );
    expect(form.errors.get()).toStrictEqual([]);
    expect(form.valid.get(), 'a value nobody has checked is not a valid one').toBe(false);

    asked[0]!.answer();
    await settled();
    expect(form.fields.name.pending.get()).toBe(false);
    expect(form.pending.get()).toBe(false);
    expect(form.valid.get()).toBe(true);
  });

  it('should report what the check said, as the field error', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.answer('That name is taken');
    await settled();
    expect(form.fields.name.error.get()).toBe('That name is taken');
    expect(form.errors.get()).toStrictEqual(['name']);
    expect(form.valid.get()).toBe(false);
    expect(form.fields.name.message.get(), 'untouched, so nothing under the field').toBe('');
    form.touch('name');
    expect(form.fields.name.message.get()).toBe('That name is taken');
  });

  it('should say nothing under a touched field while it is being asked', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.answer('That name is taken');
    await settled();
    form.touch();
    edit(form, 'graces');
    expect(form.fields.name.message.get(), 'the old answer is for the old value').toBe('');
  });

  it('should not ask about a value its own check refused, and let that check speak first', async () => {
    const { asked, form } = make();
    edit(form, 'ab');
    await settled();
    expect(asked).toStrictEqual([]);
    expect(form.fields.name.pending.get()).toBe(false);
    expect(form.fields.name.error.get()).toBe('At least 3 characters');
  });

  it('should not read an answer for the value before as one for the value now', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.answer('That name is taken');
    await settled();
    // before the effect that starts the load for this value has run
    form.fields.name.value.set('graces');
    expect(form.fields.name.pending.get()).toBe(true);
    expect(form.fields.name.error.get()).toBe(undefined);
    expect(form.valid.get()).toBe(false);
  });

  it('should abort a check the value has moved past and drop its answer', async () => {
    const { asked, form } = make();
    edit(form, 'gra');
    await settled();
    edit(form, 'grac');
    await settled();
    expect(asked.map((each) => each.value)).toStrictEqual(['gra', 'grac']);
    expect(asked[0]!.signal.aborted).toBe(true);
    expect(asked[1]!.signal.aborted).toBe(false);

    asked[0]!.answer('That name is taken');
    await settled();
    expect(form.fields.name.error.get(), 'an answer for "gra" says nothing about "grac"').toBe(
      undefined
    );
    expect(form.fields.name.pending.get()).toBe(true);

    asked[1]!.answer();
    await settled();
    expect(form.fields.name.pending.get()).toBe(false);
    expect(form.valid.get()).toBe(true);
  });

  it('should treat a check that rejects as a failed one, in its own words', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.fail(new Error('The directory did not answer'));
    await settled();
    expect(form.fields.name.error.get()).toBe('The directory did not answer');
    expect(form.fields.name.pending.get()).toBe(false);
    expect(form.valid.get(), 'a refused connection is not a pass').toBe(false);

    edit(form, 'graces');
    asked[1]!.fail(undefined);
    await settled();
    expect(form.fields.name.error.get()).toBe('Could not check this value');
  });

  it('should ask again for a value it has seen before, rather than trust an old answer', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.answer('That name is taken');
    await settled();
    edit(form, 'ab');
    await settled();
    edit(form, 'grace');
    expect(form.fields.name.pending.get()).toBe(true);
    expect(form.fields.name.error.get(), 'the old answer is held back until the new one').toBe(
      undefined
    );
    await settled();
    expect(asked.map((each) => each.value)).toStrictEqual(['grace', 'grace']);
  });

  it('should not take the answer it still holds for a value it is asking about again', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.answer('That name is taken');
    await settled();
    // away and back before the answer for the other value lands: the resource still holds
    // the old answer for "grace", and a new load for it is in flight
    edit(form, 'graces');
    edit(form, 'grace');
    expect(asked.map((each) => each.value)).toStrictEqual(['grace', 'graces', 'grace']);
    expect(form.fields.name.pending.get()).toBe(true);
    expect(form.fields.name.error.get()).toBe(undefined);
    asked[2]!.answer();
    await settled();
    expect(form.valid.get(), 'what it is told now, not what it was told once').toBe(true);
  });

  it('should stop asking when the value goes back to what was saved', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    await settled();
    form.revert();
    await settled();
    expect(asked[0]!.signal.aborted).toBe(true);
    expect(form.fields.name.pending.get()).toBe(false);
    expect(form.valid.get()).toBe(true);
  });

  it('should leave what a commit saved alone: nothing is asked about it and nothing is wrong', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    asked[0]!.answer('That name is taken');
    await settled();
    form.commit();
    await settled();
    expect(asked).toHaveLength(1);
    expect(form.fields.name.error.get()).toBe(undefined);
    expect(form.valid.get()).toBe(true);
  });

  it('should commit what it is asked to even while a check is pending, and leave the asking to valid', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    expect(form.valid.get()).toBe(false);
    expect(form.commit()).toStrictEqual({ name: 'grace', note: '' });
    flush();
    expect(asked[0]!.signal.aborted, 'saved, so there is nothing left to ask').toBe(true);
  });

  it('should not ask about a field with no asynchronous check', async () => {
    const { asked, form } = make();
    form.fields.note.value.set('hello');
    await settled();
    expect(asked).toStrictEqual([]);
    expect(form.fields.note.pending.get()).toBe(false);
  });

  it('should abort what is in flight when it is disposed', async () => {
    const { asked, form } = make();
    edit(form, 'grace');
    expect(asked[0]!.signal.aborted).toBe(false);
    form.dispose();
    expect(asked[0]!.signal.aborted).toBe(true);
    edit(form, 'graces');
    await settled();
    expect(asked, 'a disposed form starts nothing').toHaveLength(1);
  });

  it('should abort what is in flight when the owner it was built under goes', async () => {
    const asked: AbortSignal[] = [];
    let dispose = (): void => {};
    const form = createRoot((end) => {
      dispose = end;
      return createForm(
        { name: 'ada' },
        {},
        {
          asyncChecks: {
            name: (_value, signal) => {
              asked.push(signal);
              return new Promise<undefined>(() => {});
            },
          },
        }
      );
    });
    edit(form, 'grace');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.aborted).toBe(false);
    dispose();
    expect(asked[0]!.aborted).toBe(true);
  });

  it('should take a check that answers at once', async () => {
    const form = createForm(
      { name: 'ada' },
      {},
      { asyncChecks: { name: (value) => (value === 'ada' ? undefined : 'Not ada') } }
    );
    edit(form, 'grace');
    await settled();
    expect(form.fields.name.error.get()).toBe('Not ada');
  });
});
