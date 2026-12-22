import {
  Cascade,
  parseStylesheet,
  type StyleNode,
  type Stylesheet,
} from '../../src/style/index.js';
import { describe, expect, it } from 'vitest';

/**
 * SIG-1381: every cascade built its own bucket index and its own answers to the
 * restyler's four questions over the same sheets, and a prompt, a spinner and a bar
 * each build a cascade -- about a tenth of a text prompt's first frame was reading
 * the framework sheet again. The facts about a list of sheets are shared by every
 * cascade over that list. What invalidates them is a different list, and a sheet
 * that is not frozen is not shared at all.
 */

const sheet = (source: string): Stylesheet => parseStylesheet(source);
const target: StyleNode = { classes: ['a'], type: 'box' };

/** The rule `.a` matched, which is one frozen object per index. */
const matchedBy = (cascade: Cascade): unknown => cascade.match(target)[0];

describe('the facts about a list of sheets', () => {
  it('should be shared by two cascades over the same sheets, in the same order', () => {
    const base = sheet('.a { color: red }');
    const theme = sheet('.a { color: blue }');
    expect(matchedBy(new Cascade([base, theme]))).toBe(matchedBy(new Cascade([base, theme])));
  });

  it('should not be shared by cascades over the same sheets in another order', () => {
    const base = sheet('.a { color: red }');
    const theme = sheet('.a { color: blue }');
    // a rule's order is its place across every sheet, which is what a tie is broken on
    const orderOf = (cascade: Cascade, of: Stylesheet): number | undefined =>
      cascade.match(target).find((matched) => matched.rule === of.rules[0])?.order;
    const first = new Cascade([base, theme]);
    const second = new Cascade([theme, base]);
    expect(orderOf(first, theme)).toBe(1);
    expect(orderOf(second, theme)).toBe(0);
  });

  it('should not be shared by a cascade over a prefix of the list, or an extension of it', () => {
    const base = sheet('.a { color: red }');
    const theme = sheet('.a { color: blue }');
    const one = new Cascade([base]);
    const two = new Cascade([base, theme]);
    expect(one.match(target)).toHaveLength(1);
    expect(two.match(target)).toHaveLength(2);
    expect(new Cascade([base]).match(target)).toHaveLength(1);
  });

  it('should leave another cascade as it was when one adds a sheet', () => {
    const base = sheet('.a { color: red }');
    const added = sheet('.a { color: blue }');
    const mine = new Cascade([base]);
    const theirs = new Cascade([base]);
    expect(matchedBy(mine)).toBe(matchedBy(theirs));
    mine.add(added);
    expect(mine.match(target)).toHaveLength(2);
    expect(theirs.match(target)).toHaveLength(1);
    expect(mine.resolve(target).color).not.toStrictEqual(theirs.resolve(target).color);
  });

  it('should leave another cascade as it was when one removes or replaces a sheet', () => {
    const base = sheet('.a { color: red }');
    const theme = sheet('.a { color: blue }');
    const other = sheet('.a { color: green }');
    const mine = new Cascade([base, theme]);
    const theirs = new Cascade([base, theme]);
    const kept = theirs.resolve(target).color;
    expect(mine.remove(theme)).toBe(true);
    expect(mine.match(target)).toHaveLength(1);
    mine.add(theme);
    mine.replace(theme, other);
    expect(mine.resolve(target).color).not.toStrictEqual(kept);
    expect(theirs.resolve(target).color).toStrictEqual(kept);
    expect(theirs.match(target)).toHaveLength(2);
  });

  it('should answer what a sheet declares to every cascade that holds it', () => {
    const quiet = sheet('.a { color: red }');
    const loud = sheet(
      '.a { color: red !important } .b + .c { color: blue } .d:focus-within .e { color: red }'
    );
    const first = new Cascade([quiet, loud]);
    const second = new Cascade([quiet, loud]);
    // asked of the first alone, so the second is answered from what the first left
    expect(first.important(target, 'color')).toBeDefined();
    expect(first.readsSiblings()).toBe(true);
    expect(first.reaches('focus-within')).toBe(true);
    expect(second.important(target, 'color')).toStrictEqual(first.important(target, 'color'));
    expect(second.readsSiblings()).toBe(true);
    expect(second.reaches('focus-within')).toBe(true);
    // and a list without that sheet still answers for itself
    const plain = new Cascade([quiet]);
    expect(plain.important(target, 'color')).toBeUndefined();
    expect(plain.readsSiblings()).toBe(false);
    expect(plain.reaches('focus-within')).toBe(false);
  });

  it('should not be shared where a sheet is not frozen, because it may be written to', () => {
    const rules = [...sheet('.a { color: red }').rules];
    const mutable: Stylesheet = { keyframes: new Map(), origin: 'app', rules };
    const first = new Cascade([mutable]);
    const second = new Cascade([mutable]);
    expect(first.match(target)).toHaveLength(1);
    // a cascade keeps the index it built, as it always has: the write is seen by a
    // cascade that builds its index after it and by none that built one before
    rules.push(...sheet('.a { color: blue }').rules);
    expect(first.match(target)).toHaveLength(1);
    expect(second.match(target)).toHaveLength(2);
  });
});
