/**
 * Which published version a spec names: an exact version, a tag, or a range.
 *
 * npm's rules, in the subset a person types at an install: `1.2.3`, `^1.2`,
 * `~1.2.3`, `1.x`, `*`, the comparators `>= > <= < =`, a space between them for
 * "and", `||` for "or", and a hyphen range `1.2 - 1.4`. A leading `v` is read
 * (`v1.2.3` is `1.2.3`), as npm reads one, and so is the looser run npm reads in
 * front of a partial (`vv1`, `=v=1`). What is **not** read -- a build tag as a
 * range -- is refused as a range rather than guessed at, and says so.
 *
 * Ordering is `isNewer()`'s, the update check's: one definition of what semver
 * puts first.
 */

import { isNewer } from '../../updates/checker.js';

/** A version with its parts read out, which is what a range compares. */
interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly pre: boolean;
  readonly text: string;
}

const VERSION =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Reads a complete version.
 *
 * @param text - What a registry lists.
 * @returns The parts, or `undefined` when it is not semver.
 */
export function readVersion(text: string): Version | undefined {
  const match = VERSION.exec(text);

  return match
    ? {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
        pre: match[4] !== undefined,
        text,
      }
    : undefined;
}

/** Whether a string is a complete semver version, which is what an exact request is. */
export function isExactVersion(text: string): boolean {
  return readVersion(text) !== undefined;
}

/** One comparison: `version op bound`. */
interface Comparator {
  readonly bound: string;
  readonly op: '<' | '<=' | '>' | '>=';
}

/** What a partial version such as `1.2` or `1.x` says. */
interface Partial {
  readonly major?: number;
  readonly minor?: number;
  readonly patch?: number;
  readonly pre?: string;
}

const PARTIAL =
  /^(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Reads the version a term applies to.
 *
 * Any run of `v` and `=` in front is npm's to read -- `vv1` and `=v=1` are `1`
 * -- but only where npm reads it: a complete version takes one `v` and no more,
 * except after a `^` or a `~`, which npm parses with a pattern that takes the
 * whole run. So `vv1.2` and `~vv1.2.3` are ranges, and `vv1.2.3` and
 * `>=v=1.2.3` are not.
 *
 * @param text - A term with its operator taken off.
 * @param operator - That operator, which decides how loosely a complete version is read.
 * @returns What it says, or `undefined` when it is not a version.
 */
function readPartial(text: string, operator: string): Partial | undefined {
  const prefix = /^[v=]*/.exec(text)![0];
  const match = PARTIAL.exec(text.slice(prefix.length));

  if (!match) {
    return undefined;
  }

  const complete = [match[1], match[2], match[3]].every(
    (one) => one !== undefined && /^\d+$/.test(one)
  );

  if (complete && prefix !== '' && prefix !== 'v' && operator !== '^' && operator !== '~') {
    return undefined;
  }

  const part = (value: string | undefined): number | undefined =>
    value === undefined || /^[xX*]$/.test(value) ? undefined : Number(value);

  const major = part(match[1]);
  // a wildcard hides everything after it: `1.x.3` is `1.x`
  const minor = major === undefined ? undefined : part(match[2]);
  const patch = minor === undefined ? undefined : part(match[3]);

  return {
    ...(major !== undefined && { major }),
    ...(minor !== undefined && { minor }),
    ...(patch !== undefined && { patch }),
    ...(patch !== undefined && match[4] !== undefined && { pre: match[4] }),
  };
}

/** A partial filled out with zeros, as the lower bound it names. */
function floor(partial: Partial): string {
  const base = `${partial.major ?? 0}.${partial.minor ?? 0}.${partial.patch ?? 0}`;

  return partial.pre ? `${base}-${partial.pre}` : base;
}

/** The first version past everything a partial names: `1.2` is `1.3.0`, `1` is `2.0.0`. */
function ceiling(partial: Partial): string {
  if (partial.minor === undefined) {
    return `${(partial.major ?? 0) + 1}.0.0`;
  }

  if (partial.patch === undefined) {
    return `${partial.major}.${partial.minor + 1}.0`;
  }

  return `${partial.major}.${partial.minor}.${partial.patch + 1}`;
}

/**
 * The comparators one term stands for.
 *
 * @param operator - `^`, `~`, a comparison operator, or none.
 * @param partial - The version it applies to.
 * @returns What a version must satisfy, all of it; empty when anything does.
 */
function expandTerm(operator: string, partial: Partial): Comparator[] {
  const { major, minor, patch } = partial;

  // `*`, `x`, an empty term: anything -- except past or before it, which is
  // nothing at all: `>*` and `<*` are `<0.0.0-0` in npm, and here, and `>*` matching
  // everything is the opposite of what it says
  if (major === undefined) {
    return operator === '<' || operator === '>' ? [{ bound: '0.0.0-0', op: '<' }] : [];
  }

  switch (operator) {
    case '':
    case '=':
      return patch !== undefined
        ? [
            { bound: floor(partial), op: '>=' },
            { bound: floor(partial), op: '<=' },
          ]
        : [
            { bound: floor(partial), op: '>=' },
            { bound: ceiling(partial), op: '<' },
          ];

    case '^': {
      // the leftmost part that is not zero is the one that may not change, and
      // a part that was not written is not a zero: `^0` is `<1.0.0`
      const caret =
        major > 0 || minor === undefined
          ? `${major + 1}.0.0`
          : minor > 0 || patch === undefined
            ? `0.${minor + 1}.0`
            : `0.0.${patch + 1}`;

      return [
        { bound: floor(partial), op: '>=' },
        { bound: caret, op: '<' },
      ];
    }

    case '~':
      return [
        { bound: floor(partial), op: '>=' },
        { bound: ceiling({ major, ...(minor !== undefined && { minor }) }), op: '<' },
      ];

    case '>=':
      return [{ bound: floor(partial), op: '>=' }];

    case '>':
      return patch === undefined
        ? [{ bound: ceiling(partial), op: '>=' }]
        : [{ bound: floor(partial), op: '>' }];

    case '<':
      return [{ bound: floor(partial), op: '<' }];

    case '<=':
      return patch === undefined
        ? [{ bound: ceiling(partial), op: '<' }]
        : [{ bound: floor(partial), op: '<=' }];

    default:
      return [];
  }
}

/** A set of comparators that must all hold: one side of a `||`. */
interface ComparatorSet {
  readonly comparators: Comparator[];
  /** The `major.minor.patch` triples a pre-release may be matched at: the ones the range wrote a pre-release on. */
  readonly pre: Set<string>;
}

/**
 * Reads one side of a `||`.
 *
 * @param text - Terms separated by whitespace.
 * @returns What it means, or `undefined` when a term is not one.
 */
function readSet(text: string): ComparatorSet | undefined {
  // a hyphen range is two terms and a dash, which is the only place a bare `-`
  // stands alone, so it is rewritten before the terms are split
  const joined = text
    .trim()
    // `>= 1.2.3` is one term with a space in it
    .replace(/(^|\s)(\^|~>?|>=|<=|>|<|=)\s+(?=\S)/g, '$1$2')
    .replace(/^(\S+)\s+-\s+(\S+)$/, (_all, from: string, to: string) => `>=${from} <=${to}`);
  const comparators: Comparator[] = [];
  const pre = new Set<string>();

  for (const term of joined.split(/\s+/).filter(Boolean)) {
    const match = /^(\^|~>?|>=|<=|>|<|=)?(.*)$/.exec(term)!;
    const operator = match[1] === '~>' ? '~' : (match[1] ?? '');
    const partial = readPartial(match[2]!, operator);

    if (!partial) {
      return undefined;
    }

    if (partial.pre !== undefined) {
      pre.add(`${partial.major}.${partial.minor}.${partial.patch}`);
    }

    comparators.push(...expandTerm(operator, partial));
  }

  return { comparators, pre };
}

/** Whether a version holds against one comparator. */
function holds(version: string, comparator: Comparator): boolean {
  const { bound, op } = comparator;

  switch (op) {
    case '>':
      return isNewer(version, bound);
    case '>=':
      return !isNewer(bound, version);
    case '<':
      return isNewer(bound, version);
    case '<=':
      return !isNewer(version, bound);
  }
}

/**
 * Whether a range is one this reads.
 *
 * @param range - What was typed after the package's `@`.
 * @returns Whether `satisfying()` can say anything about it.
 */
export function isRange(range: string): boolean {
  return range.split('||').every((one) => readSet(one) !== undefined);
}

/**
 * The newest of some versions that a range allows.
 *
 * A pre-release is allowed only where the range itself wrote a pre-release on
 * the same `major.minor.patch` -- `^1.2.3-beta.2` allows `1.2.3-beta.4` and not
 * `1.3.0-beta.1` -- which is npm's rule, and what stops `^1` from installing an
 * unfinished 2.0.
 *
 * @param versions - What a registry lists, in any order. Anything that is not
 *   a version is not a candidate.
 * @param range - A range this reads, per {@link isRange}.
 * @returns The newest that fits, or `undefined`.
 */
export function maxSatisfying(versions: readonly string[], range: string): string | undefined {
  const sets = range.split('||').map(readSet);

  if (sets.some((one) => one === undefined)) {
    return undefined;
  }

  let best: string | undefined;

  for (const text of versions) {
    const version = readVersion(text);

    if (!version) {
      continue;
    }

    const fits = (sets as ComparatorSet[]).some(
      (set) =>
        (!version.pre || set.pre.has(`${version.major}.${version.minor}.${version.patch}`)) &&
        set.comparators.every((comparator) => holds(text, comparator))
    );

    if (fits && (best === undefined || isNewer(text, best))) {
      best = text;
    }
  }

  return best;
}
