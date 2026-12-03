import { box, type Element } from '../../src/element/index.js';
import { createForm, touchOnLeave } from '../../src/form/index.js';
import { createRoot } from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { describe, expect, it } from 'vitest';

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
