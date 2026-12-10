import {
  isExactVersion,
  isRange,
  maxSatisfying,
  satisfies,
} from '../../../src/extensions/install/range.js';
import { describe, expect, it } from 'vitest';

const ALL = [
  '0.0.3',
  '0.1.0',
  '0.2.3',
  '0.2.9',
  '0.3.0',
  '1.0.0',
  '1.2.0',
  '1.2.3',
  '1.2.4',
  '1.3.0',
  '1.9.9',
  '2.0.0-beta.1',
  '2.0.0',
  '2.1.0',
  '3.0.0-rc.1',
];

describe('maxSatisfying()', () => {
  it.each([
    ['*', '2.1.0'],
    ['', '2.1.0'],
    ['x', '2.1.0'],
    ['1', '1.9.9'],
    ['1.x', '1.9.9'],
    ['1.2', '1.2.4'],
    ['1.2.x', '1.2.4'],
    ['1.2.3', '1.2.3'],
    ['=1.2.3', '1.2.3'],
    ['^1', '1.9.9'],
    ['^1.2.3', '1.9.9'],
    ['^1.2.4', '1.9.9'],
    ['^1.3', '1.9.9'],
    ['^0.2.3', '0.2.9'],
    ['^0.2', '0.2.9'],
    ['^0.0.3', '0.0.3'],
    ['^0', '0.3.0'],
    ['~1.2.3', '1.2.4'],
    ['~1.2', '1.2.4'],
    ['~1', '1.9.9'],
    ['~0.2.3', '0.2.9'],
    ['>=1.2.3', '2.1.0'],
    ['>1.2.3', '2.1.0'],
    ['>1.2', '2.1.0'],
    ['>1', '2.1.0'],
    ['>=1 <2', '1.9.9'],
    ['>1.2.3 <=1.3.0', '1.3.0'],
    ['<1.2.3', '1.2.0'],
    ['<1.2', '1.0.0'],
    ['<=1.2', '1.2.4'],
    ['<=1.2.3', '1.2.3'],
    ['1.2 - 1.3', '1.3.0'],
    ['1.0.0 - 1.2.3', '1.2.3'],
    ['^1.0.0 || ^2.0.0', '2.1.0'],
    ['0.0.3 || 1.2.3', '1.2.3'],
    ['~>1.2.3', '1.2.4'],
    ['v1.2.3', '1.2.3'],
    ['=v1.2.3', '1.2.3'],
    ['^v1.2.3', '1.9.9'],
    ['>=v1.2 <v2', '1.9.9'],
  ])('should pick for %j the version %s', (range, expected) => {
    expect(maxSatisfying(ALL, range), range).toBe(expected);
  });

  it.each([
    ['vv1', '1.9.9'],
    ['v=1', '1.9.9'],
    ['=v=1', '1.9.9'],
    ['==1', '1.9.9'],
    ['vvv1.2', '1.2.4'],
    ['=vv1.2.x', '1.2.4'],
    ['>=vv1', '2.1.0'],
    ['<v=1.2', '1.0.0'],
    ['<=vv1.2.3', '1.2.3'],
    ['<=vv1.2', '1.2.4'],
    ['^vv1.2.3', '1.9.9'],
    ['^v=1.2.3', '1.9.9'],
    ['~vv1.2.3', '1.2.4'],
    ['~>vv1', '1.9.9'],
    ['vv1.2.3', '1.2.3'],
    ['=v=1.2.3', '1.2.3'],
    ['>=v=1.2.3 <vv1.3', '1.2.4'],
    ['vv1 - 1.2.3', '1.2.3'],
    ['1.2.3 - vv2', '2.1.0'],
    ['vv*', '2.1.0'],
    ['1.2.x-beta', '1.2.4'],
    ['vv1.2.x-beta', '1.2.4'],
  ])('should read the loose %j, as `npm install` does', (range, expected) => {
    expect(isRange(range), range).toBe(true);
    expect(maxSatisfying(ALL, range), range).toBe(expected);
  });

  it('should hold each side of a loose bound and of a loose alternative', () => {
    // a `>` that was ignored would match 1.2.4, and a lost first alternative 0.1.0
    expect(maxSatisfying(['0.1.0'], '>=vv1')).toBeUndefined();
    expect(maxSatisfying(['3.0.0'], '1.2.3 - vv2')).toBeUndefined();
    expect(maxSatisfying(['1.2.4'], '>v=1.2')).toBeUndefined();
    expect(maxSatisfying(['1.2.4', '1.3.0'], '>v=1.2')).toBe('1.3.0');
    expect(maxSatisfying(['0.1.0', '1.9.0'], 'v=0.x || vv2')).toBe('0.1.0');
    expect(maxSatisfying(['0.1.0', '2.5.0'], 'v=0.x || vv2')).toBe('2.5.0');
    expect(maxSatisfying(['0.1.0', '1.9.0'], 'v=1.x || vv2')).toBe('1.9.0');
  });

  it.each([
    'V1',
    'v',
    'v=',
    'vv1-beta',
    '1.2-beta',
    'vv1.x-beta',
    '=v=1.2-beta.1',
    'vv2.0.0+build..one',
    '1.2.3+.b',
  ])('should refuse %j, which `npm install` reads as a tag or not at all', (range) => {
    expect(isRange(range), range).toBe(false);
    expect(maxSatisfying(ALL, range), range).toBeUndefined();
  });

  it.each(['>*', '> *', '<*', '>x', '<x', '>*.*.*', '>*  || <*'])(
    'should match nothing for %j, which is a bound past everything',
    (range) => {
      expect(isRange(range), range).toBe(true);
      expect(maxSatisfying(ALL, range), range).toBeUndefined();
    }
  );

  it.each(['>=*', '<=*', '^*', '~*', '=*'])('should match anything for %j', (range) => {
    expect(maxSatisfying(ALL, range), range).toBe('2.1.0');
  });

  it('should keep a 0.0.0 pre-release out of a bound that matches nothing, even beside one that wrote it', () => {
    const zeros = ['0.0.0-0', '0.0.0-alpha', '0.0.0'];

    expect(maxSatisfying(zeros, '>* 0.0.0-alpha')).toBeUndefined();
    expect(maxSatisfying(zeros, '<* 0.0.0-0')).toBeUndefined();
  });

  it('should let a bound that matches nothing sit beside one that does', () => {
    expect(maxSatisfying(ALL, '>* || 1.2.3')).toBe('1.2.3');
  });

  it('should leave a pre-release alone unless the range wrote one on the same version', () => {
    // `^2` must not install an unfinished 2.0.0-beta.1 over nothing newer than 1.x...
    expect(maxSatisfying(['1.9.9', '2.0.0-beta.1'], '^1')).toBe('1.9.9');
    expect(maxSatisfying(['2.0.0-beta.1'], '^2')).toBeUndefined();
    expect(maxSatisfying(['2.0.0-beta.1', '2.0.0-beta.3'], '^2.0.0-beta.1')).toBe('2.0.0-beta.3');
    // ...and a pre-release of a different version is not let in by naming one
    expect(maxSatisfying(['2.1.0-beta.1'], '^2.0.0-beta.1')).toBeUndefined();
  });

  it('should order a pre-release below its release', () => {
    expect(maxSatisfying(['2.0.0-beta.1', '2.0.0'], '>=2.0.0-beta.1')).toBe('2.0.0');
  });

  it('should say nothing for a range that matches nothing, or that is not one', () => {
    expect(maxSatisfying(ALL, '^9')).toBeUndefined();
    expect(maxSatisfying(ALL, 'latest')).toBeUndefined();
    expect(maxSatisfying(ALL, '>=1 <foo')).toBeUndefined();
  });

  it('should ignore a listed version that is not semver', () => {
    expect(maxSatisfying(['1.0.0', 'banana', '1.0'], '*')).toBe('1.0.0');
  });

  it('should compare numbers as numbers', () => {
    expect(maxSatisfying(['1.9.0', '1.10.0'], '^1')).toBe('1.10.0');
  });
});

describe('isRange() and isExactVersion()', () => {
  it('should tell a range from a tag', () => {
    expect(isRange('^1.2')).toBe(true);
    expect(isRange('>=1 <2 || 3')).toBe(true);
    expect(isRange('>= 1.2.3')).toBe(true);
    expect(isRange('next')).toBe(false);
    expect(isRange('latest')).toBe(false);
  });

  it('should take only a complete version as exact', () => {
    expect(isExactVersion('1.2.3')).toBe(true);
    expect(isExactVersion('1.2.3-beta.1')).toBe(true);
    expect(isExactVersion('1.2')).toBe(false);
    expect(isExactVersion('^1.2.3')).toBe(false);
  });
});

describe('satisfies()', () => {
  it('should answer for one version what maxSatisfying() does for a list of one', () => {
    expect(satisfies('1.2.3', '^1.2.0')).toBe(true);
    expect(satisfies('2.0.0', '^1.2.0')).toBe(false);
    expect(satisfies('0.3.1', '^0.3.0')).toBe(true);
    // a 0.x minor is a mismatch, which is what a scaffolded `^<version>` relies on
    expect(satisfies('0.4.0', '^0.3.0')).toBe(false);
    expect(satisfies('1.5.0', '>=1 <2 || 4')).toBe(true);
  });

  it('should allow a pre-release only where the range wrote one', () => {
    expect(satisfies('1.3.0-beta.1', '^1.2.0')).toBe(false);
    expect(satisfies('1.2.3-beta.4', '^1.2.3-beta.2')).toBe(true);
  });

  it('should refuse a version that is not semver, and a range it does not read', () => {
    expect(satisfies('banana', '*')).toBe(false);
    expect(satisfies('1.2', '*')).toBe(false);
    expect(satisfies('1.2.3', 'latest')).toBe(false);
  });
});
