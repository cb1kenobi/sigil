import { palette } from '../../src/canvas/index.js';
import {
  clearSettingsCache,
  readSettings,
  SETTINGS_CACHE_LIMIT,
  settingsCacheSize,
  settingsFor,
} from '../../src/style/declaration.js';
import { applyProps, Cascade, parseStylesheet, StyleError } from '../../src/style/index.js';
import { cells } from '../../src/style/value.js';
import { beforeEach, describe, expect, it } from 'vitest';

/** One element's resolved sheet-only style, for `applyProps()` to put props over. */
const kept = () =>
  new Cascade([parseStylesheet('.row { color: red }')]).resolveSheets({
    classes: ['row'],
    type: 'box',
  });

const PAIRS: [string, boolean | number | string][] = [
  ['width', '50%'],
  ['width', 'auto'],
  ['flex-grow', 1],
  ['flexGrow', '1'],
  ['padding', '1 2'],
  ['padding', 'inherit'],
  ['margin', '0 auto'],
  ['color', '#ff8800'],
  ['border', 'round red'],
  ['transition', 'color 1s ease-in'],
  ['transition-property', 'padding, color'],
  ['animation-timing-function', 'steps(3, jump-start)'],
  ['bold', true],
  ['font-weight', 'bold'],
  ['BACKGROUND-COLOR', 'Blue'],
];

describe('settingsFor()', () => {
  beforeEach(clearSettingsCache);

  it.each(PAIRS)('should read %s: %j exactly as readSettings() does', (name, value) => {
    expect(settingsFor(name, value)).toEqual(readSettings(name, String(value)));
  });

  it('should answer the same pair with the same list, which is the point', () => {
    expect(settingsFor('width', '50%')).toBe(settingsFor('width', '50%'));
  });

  // the answer is shared by every element that writes the same prop, so what an
  // element can reach through it must not be changeable -- the list, each setting,
  // and each value inside, which is what the style layer already promises of a
  // Length, an easing and a transition-property list
  it('should hand back a result that cannot be changed through one of its holders', () => {
    const [setting] = settingsFor('width', '50%');
    const list = settingsFor('width', '50%');
    expect(() => (list as unknown[]).push({})).toThrow(TypeError);
    expect(() => ((list as unknown[])[0] = undefined)).toThrow(TypeError);
    expect(() => ((setting as { value: unknown }).value = 0)).toThrow(TypeError);
    expect(() => ((setting!.value as { value: number }).value = 90)).toThrow(TypeError);

    const [named] = settingsFor('animation-timing-function', 'ease');
    expect(() => ((named!.value as { points: number[] }).points[0] = 9)).toThrow(TypeError);
    const [easing] = settingsFor('animation-timing-function', 'steps(3, jump-start)');
    expect(() => ((easing!.value as { count: number }).count = 9)).toThrow(TypeError);
    const [watched] = settingsFor('transition-property', 'padding, color');
    expect(() => (watched!.value as string[]).push('width')).toThrow(TypeError);
  });

  it('should leave two elements with one prop unable to change each other', () => {
    const a = applyProps(kept(), { width: '7', 'flex-grow': 1 });
    const b = applyProps(kept(), { width: '7', 'flex-grow': 1 });
    // the one value is shared ...
    expect(a.width).toBe(b.width);
    // ... so it cannot be written through either, and a style is its own object
    expect(() => ((a.width as { value: number }).value = 99)).toThrow(TypeError);
    a.flexGrow = 5;
    expect(b.flexGrow).toBe(1);
    expect(b.width).toEqual(cells(7));
    expect(applyProps(kept(), { width: '7' }).width).toEqual(cells(7));
  });

  it('should parse a changed prop again rather than serving the old one', () => {
    const result = kept();
    expect(applyProps(result, { color: 'red' }).color).toBe(palette(1));
    expect(applyProps(result, { color: 'blue' }).color).toBe(palette(4));
    expect(applyProps(result, { color: 'red' }).color).toBe(palette(1));
    expect(applyProps(result, { width: 4 }).width).toEqual(cells(4));
    expect(applyProps(result, { width: 5 }).width).toEqual(cells(5));
    // an animation name is the one value that is read in its own case
    expect(applyProps(result, { 'animation-name': 'Spin' }).animationName).toBe('Spin');
    expect(applyProps(result, { 'animation-name': 'spin' }).animationName).toBe('spin');
    // the number and its spelling are two keys that agree
    expect(applyProps(result, { width: '5' }).width).toEqual(cells(5));
  });

  it('should read a value outside the type afresh, so a mutated one is not served as it was', () => {
    const result = kept();
    const width = [3];
    expect(applyProps(result, { width } as never).width).toEqual(cells(3));
    width[0] = 9;
    expect(applyProps(result, { width } as never).width).toEqual(cells(9));
  });

  it('should read a prop by name as well as by value', () => {
    const result = kept();
    expect(applyProps(result, { 'padding-top': 2 }).paddingBottom).toBe(0);
    expect(applyProps(result, { 'padding-bottom': 2 }).paddingBottom).toBe(2);
  });

  it('should not remember a prop that does not parse', () => {
    const result = kept();
    expect(() => applyProps(result, { width: 'wide' })).toThrow(StyleError);
    expect(() => applyProps(result, { width: 'wide' })).toThrow(/Invalid length "wide"/);
    expect(applyProps(result, { width: '3' }).width).toEqual(cells(3));
  });

  it('should keep answering right past the bound, and rebuild what it dropped', () => {
    const result = kept();
    expect(applyProps(result, { 'flex-grow': 1 }).flexGrow).toBe(1);
    // a prop that carries data is a stream of distinct values, one per frame
    for (let i = 0; i < SETTINGS_CACHE_LIMIT * 2 + 7; i++) {
      expect(applyProps(result, { width: i }).width).toEqual(cells(i));
      expect(applyProps(result, { 'flex-grow': 1 }).flexGrow).toBe(1);
      expect(settingsCacheSize()).toBeLessThanOrEqual(SETTINGS_CACHE_LIMIT);
    }
    expect(applyProps(result, { width: 0 }).width).toEqual(cells(0));
  });
});

describe('readSettings()', () => {
  it('should still hand back an array of its own, which a caller may change', () => {
    const first = readSettings('width', '4');
    expect(Object.isFrozen(first)).toBe(false);
    first.push({ property: 'order', value: 9 });
    expect(readSettings('width', '4')).toHaveLength(1);
  });
});
