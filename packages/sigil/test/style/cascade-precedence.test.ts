import { palette } from '../../src/canvas/index.js';
import { resolveKeyword } from '../../src/style/declaration.js';
import {
  Cascade,
  type Matched,
  type Origin,
  parseStylesheet,
  type PropertyName,
  type Rule,
  type Style,
  type StyleNode,
  type Stylesheet,
} from '../../src/style/index.js';
import { inheritFrom, initialStyle } from '../../src/style/properties.js';
import { compareSpecificity, matches } from '../../src/style/selector.js';
import { keysFor } from '../../src/style/selector.js';
import { LAYERS, matchesMedia, ORIGINS } from '../../src/style/stylesheet.js';
import { describe, expect, it } from 'vitest';

/**
 * Who wins a property, held to the algorithm the cascade is documented as.
 *
 * `resolveSheets()` compares two declarations off their matched rules and keeps
 * the winners in a table it reuses across calls (SIG-381). Before that it built a
 * precedence object for every declaration and a fresh map of winners per call,
 * which is the algorithm written out below -- so this file is the evidence that
 * the rewrite moved no answer, and the place an answer that moves is caught.
 *
 * `match()` is held the same way (SIG-455). It used to build every bucket key as
 * a string, a map of the rules found and an object per matched rule, on every
 * call; it now looks buckets up by name, deduplicates in a reused table and hands
 * back objects built with the index. `matchedTheOldWay()` is the old one.
 */

const node = (spec: Partial<StyleNode> & { type: string }): StyleNode => spec;

/** The precedence tuple, as a fresh object per declaration: the old shape. */
function precedence(matched: Matched, important: boolean): number[] {
  const layer = LAYERS.indexOf(matched.rule.layer);
  const origin = ORIGINS.indexOf(matched.origin);
  return important
    ? [2, ORIGINS.length - 1 - origin, LAYERS.length - 1 - layer, matched.order]
    : [0, origin, layer, matched.order];
}

function compare(a: Matched, aImportant: boolean, b: Matched, bImportant: boolean): number {
  const [aBand, aOrigin, aLayer, aOrder] = precedence(a, aImportant) as [
    number,
    number,
    number,
    number,
  ];
  const [bBand, bOrigin, bLayer, bOrder] = precedence(b, bImportant) as [
    number,
    number,
    number,
    number,
  ];
  return (
    aBand - bBand ||
    aOrigin - bOrigin ||
    aLayer - bLayer ||
    compareSpecificity(a.specificity, b.specificity) ||
    aOrder - bOrder
  );
}

/**
 * What `match()` reported before SIG-455: every bucket `keysFor()` names, a map
 * keyed by source order so a rule with several selectors is reported once, at
 * the most specific of them, and a fresh object per rule.
 *
 * The bucket index is rebuilt here from the sheets, in the order the cascade
 * numbers rules: sheets as added, rules as written.
 */
function matchedTheOldWay(cascade: Cascade, target: StyleNode): Matched[] {
  const buckets = new Map<
    string,
    { order: number; origin: Origin; rule: Rule; selector: Rule['selectors'][number] }[]
  >();
  let order = 0;
  for (const sheet of cascade.sheets) {
    for (const rule of sheet.rules) {
      const at = order++;
      for (const selector of rule.selectors) {
        const bucket = buckets.get(selector.key) ?? [];
        bucket.push({ order: at, origin: sheet.origin, rule, selector });
        buckets.set(selector.key, bucket);
      }
    }
  }

  const best = new Map<number, Matched>();
  for (const key of keysFor(target)) {
    for (const candidate of buckets.get(key) ?? []) {
      const found = best.get(candidate.order);
      if (found && compareSpecificity(found.specificity, candidate.selector.specificity) >= 0) {
        continue;
      }
      if (!matchesMedia(candidate.rule.media, cascade.media)) {
        continue;
      }
      if (!matches(candidate.selector, target)) {
        continue;
      }
      best.set(candidate.order, {
        order: candidate.order,
        origin: candidate.origin,
        rule: candidate.rule,
        specificity: candidate.selector.specificity,
      });
    }
  }
  return [...best.values()];
}

/** The cascade's answer worked out the long way, from what `match()` reports. */
function reference(
  cascade: Cascade,
  target: StyleNode,
  parent?: Style
): { locked: PropertyName[]; style: Style } {
  const style = (parent ? inheritFrom(parent) : initialStyle()) as Record<PropertyName, unknown>;
  const winners = new Map<PropertyName, { important: boolean; matched: Matched }>();
  const locked = new Set<PropertyName>();
  for (const matched of cascade.match(target)) {
    for (const declaration of matched.rule.declarations) {
      const held = winners.get(declaration.property);
      if (held && compare(matched, declaration.important, held.matched, held.important) < 0) {
        continue;
      }
      winners.set(declaration.property, { important: declaration.important, matched });
      style[declaration.property] = declaration.keyword
        ? resolveKeyword(declaration.keyword, declaration.property, parent)
        : declaration.value;
      if (declaration.important) {
        locked.add(declaration.property);
      }
    }
  }
  return { locked: [...locked].sort(), style: style as Style };
}

/** A small seeded generator, so a failure names a case that can be run again. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(next: () => number, from: readonly T[]): T =>
  from[Math.floor(next() * from.length)] as T;

const SELECTORS = [
  '*',
  'box',
  'text',
  '.a',
  '.b',
  '.a.b',
  'box.a',
  '#x',
  '#x.a',
  '#x, .b',
  // a list whose selectors land in two of one element's buckets, and one whose
  // selectors share a bucket, so that a rule found twice is reported once
  '.a, .b',
  'box, #x.b',
  'box, root > box',
  ':not(.a)',
  'box:not(#x, .b)',
  'root box',
  'root > .a',
  'box:first-child',
];

const DECLARATIONS = [
  'color: red',
  'color: blue',
  'color: inherit',
  'color: initial',
  'background-color: green',
  'padding: 1',
  'padding: 2 3',
  'padding-left: 4',
  'width: 5',
  'width: 6',
  'width: unset',
  'font-weight: bold',
  'bold: false',
  'margin: 1',
];

/** A sheet of a few rules, some layered and some important. */
function randomSheet(next: () => number, origin: Origin): Stylesheet {
  const rules: string[] = [];
  const count = 1 + Math.floor(next() * 6);
  for (let i = 0; i < count; i++) {
    const body: string[] = [];
    const declarations = 1 + Math.floor(next() * 3);
    for (let j = 0; j < declarations; j++) {
      body.push(`${pick(next, DECLARATIONS)}${next() < 0.25 ? ' !important' : ''}`);
    }
    const selected = `${pick(next, SELECTORS)} { ${body.join('; ')} }`;
    // a media query on some, one that holds and one that does not
    const media = next();
    const rule =
      media < 0.1
        ? `@media (min-width: 1) { ${selected} }`
        : media < 0.2
          ? `@media (max-width: 1) { ${selected} }`
          : selected;
    const layer = next();
    rules.push(
      layer < 0.2 ? `@layer base { ${rule} }` : layer < 0.4 ? `@layer utilities { ${rule} }` : rule
    );
  }
  return parseStylesheet(rules.join('\n'), { origin });
}

/** A root and its children, each a mix of the classes and the id above. */
function randomTree(next: () => number): StyleNode[] {
  // the same array, filled in below: a child's `parent` is the root, so the
  // root has to exist before its children do
  const children: StyleNode[] = [];
  const root = node({ children, type: 'root' });
  for (let i = 0; i < 4; i++) {
    // a class may be listed twice, which reads its bucket twice
    const classes = ['a', 'b', 'a'].filter(() => next() < 0.5);
    const child = node({
      classes,
      id: next() < 0.3 ? 'x' : undefined,
      parent: root,
      type: next() < 0.7 ? 'box' : 'text',
    });
    children.push(child);
  }
  return [root, ...children];
}

describe('precedence, against the algorithm written out', () => {
  it('should pick every winner and lock every property the reference does', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const next = random(seed);
      const sheets = Array.from({ length: 1 + Math.floor(next() * 3) }, () =>
        randomSheet(next, pick(next, ORIGINS))
      );
      const cascade = new Cascade(sheets);
      const [root, ...children] = randomTree(next) as [StyleNode, ...StyleNode[]];
      const parent = cascade.resolveSheets(root).style;

      // one cascade resolving several elements in a row, which is what reusing
      // the winners across calls has to survive
      for (const target of [root, ...children]) {
        expect(cascade.match(target), `seed ${seed}`).toEqual(matchedTheOldWay(cascade, target));
        const asParent = target === root ? undefined : parent;
        const expected = reference(cascade, target, asParent);
        const actual = cascade.resolveSheets(target, asParent);
        expect(actual.style, `seed ${seed}`).toEqual(expected.style);
        expect([...actual.locked].sort(), `seed ${seed}`).toEqual(expected.locked);
      }
    }
  });
});

describe('what a resolve leaves behind for the next one', () => {
  const box = node({ classes: ['a'], id: 'x', type: 'box' });
  const plain = node({ classes: ['a'], type: 'box' });

  it('should not carry one element’s winner over to the next', () => {
    // `#x` wins colour for the first element, and the second does not match it at
    // all -- so if its winner were still standing, `.a` would lose to a rule the
    // second element never matched
    const cascade = new Cascade([parseStylesheet('#x { color: red } .a { color: blue }')]);
    expect(cascade.resolveSheets(box).style.color).toEqual(palette(1));
    expect(cascade.resolveSheets(plain).style.color).toEqual(palette(4));
  });

  it('should not carry a winner over between two cascades either', () => {
    const first = new Cascade([parseStylesheet('#x { color: red !important }')]);
    const second = new Cascade([parseStylesheet('.a { color: blue }')]);
    expect(first.resolveSheets(box).style.color).toEqual(palette(1));
    expect(second.resolveSheets(box).style.color).toEqual(palette(4));
  });

  it('should lock nothing for an element that matched no important declaration', () => {
    const cascade = new Cascade([parseStylesheet('#x { width: 4 !important } .a { color: blue }')]);
    expect([...cascade.resolveSheets(box).locked]).toEqual(['width']);
    expect([...cascade.resolveSheets(plain).locked]).toEqual([]);
    // and the element after it still locks what it should
    expect([...cascade.resolveSheets(box).locked]).toEqual(['width']);
  });

  it('should keep a property locked when a more important declaration takes it', () => {
    // both are important, and the second wins on specificity -- the property was
    // locked by the first and stays locked by the second
    const cascade = new Cascade([
      parseStylesheet('.a { width: 4 !important } #x { width: 5 !important }'),
    ]);
    const result = cascade.resolveSheets(box);
    expect([...result.locked]).toEqual(['width']);
    expect(result.style.width).toEqual({ type: 'cells', value: 5 });
  });

  it('should let the later of two declarations in one rule win, unless the earlier is important', () => {
    const later = new Cascade([parseStylesheet('.a { color: red; color: blue }')]);
    expect(later.resolveSheets(plain).style.color).toEqual(palette(4));

    const important = new Cascade([parseStylesheet('.a { color: red !important; color: blue }')]);
    expect(important.resolveSheets(plain).style.color).toEqual(palette(1));
    expect([...important.resolveSheets(plain).locked]).toEqual(['color']);
  });
});

describe('a property the table has no slot for', () => {
  // only a hand-built sheet can carry one, since the parser refuses a name it
  // does not know -- and two of them were once a single expando on the table, so
  // one name could lose to another's important declaration
  const box = node({ type: 'box' });

  /** A sheet of the rules given, each declaration renamed by its value. */
  function strays(source: string, rename: Record<string, string>): Stylesheet {
    const parsed = parseStylesheet(source);
    return {
      ...parsed,
      rules: parsed.rules.map((rule) => ({
        ...rule,
        declarations: rule.declarations.map((declaration) => ({
          ...declaration,
          property: (rename[String(declaration.important)] ?? declaration.property) as PropertyName,
        })),
      })),
    };
  }

  it('should never let two different names compete', () => {
    const cascade = new Cascade([
      strays('box { width: 4 !important } box { width: 5 }', { false: 'bar', true: 'foo' }),
    ]);
    const result = cascade.resolveSheets(box);
    const style = result.style as unknown as Record<string, unknown>;

    expect(style.foo).toEqual({ type: 'cells', value: 4 });
    expect(style.bar).toEqual({ type: 'cells', value: 5 });
    expect([...result.locked]).toEqual(['foo']);
  });

  it('should still rank two declarations of the same name', () => {
    const cascade = new Cascade([
      strays('box { width: 4 !important } #x, box { width: 5 }', { false: 'foo', true: 'foo' }),
    ]);
    const style = cascade.resolveSheets(box).style as unknown as Record<string, unknown>;

    expect(style.foo).toEqual({ type: 'cells', value: 4 });
  });
});

describe('a resolve started inside another one', () => {
  it('should give the interrupted resolve the answer it would have had', () => {
    const outer = node({ id: 'x', type: 'box' });
    const inner = node({ classes: ['b'], type: 'text' });
    const cascade = new Cascade();

    // the type bucket is read before the id bucket, so `box` wins colour first and
    // `#x` then has to lose to it -- which it can only do while `box` is still on
    // record as the winner. Reading the winning value starts a resolve of another
    // element that sets colour too. Written by hand, because a getter on a
    // declaration is the one way into a resolve from inside one: a `Stylesheet` is
    // a plain object an app can build
    const parsed = parseStylesheet(
      'box { color: red !important } #x { color: blue } .b { color: green }'
    );
    let reentered = 0;
    const rules: Rule[] = parsed.rules.map((rule, at) =>
      at === 0
        ? {
            ...rule,
            declarations: rule.declarations.map((declaration) => ({
              ...declaration,
              get value() {
                reentered++;
                expect(cascade.resolveSheets(inner).style.color).toEqual(palette(2));
                return declaration.value;
              },
            })),
          }
        : rule
    );
    cascade.add({ ...parsed, rules });

    const result = cascade.resolveSheets(outer);
    expect(reentered).toBe(1);
    expect(result.style.color).toEqual(palette(1));
    expect([...result.locked]).toEqual(['color']);
    expect(cascade.resolveSheets(inner).style.color).toEqual(palette(2));
  });
});

describe('a match started inside another one', () => {
  // matching calls into the `StyleNode`, which an app may implement with
  // getters -- so a getter can start a match, or a whole resolve, on the same
  // cascade while one is half done. Testing `root > box` reads `parent`, which is
  // where the getter starts the other one: after `box` has been found, and before
  // `.b` finds the rule `root > box` belongs to a second time -- so the
  // interrupted match needs both what it wrote and its record of what it found
  const sheet = (): Stylesheet =>
    parseStylesheet(
      'box { padding: 1 } .b, root > box { color: red } text { width: 4 } .c { color: blue }'
    );
  const root = node({ type: 'root' });
  const plain = node({ classes: ['b'], parent: root, type: 'box' });
  const other = node({ classes: ['c'], type: 'text' });

  /** A box under `root` whose first read of `parent` runs `interrupt`. */
  function interrupting(interrupt: () => void): StyleNode {
    let interrupted = false;
    return {
      classes: ['b'],
      get parent() {
        if (!interrupted) {
          interrupted = true;
          interrupt();
        }
        return root;
      },
      type: 'box',
    };
  }

  it('should report each rule once, and the answer an uninterrupted match gives', () => {
    const cascade = new Cascade([sheet()]);
    // a match first, so that the table the interrupted one borrows is a kept one
    const expected = cascade.match(plain);
    let inner: Matched[] = [];
    const target = interrupting(() => {
      inner = cascade.match(other);
    });

    expect(cascade.match(target)).toEqual(expected);
    expect(expected.map((matched) => matched.rule.order)).toEqual([0, 1]);
    expect(inner.map((matched) => matched.rule.order)).toEqual([2, 3]);
  });

  it('should give an interrupted resolve the rules it matched, not the ones the other did', () => {
    const cascade = new Cascade([sheet()]);
    const expected = cascade.resolveSheets(plain).style;
    let inner: Style | undefined;
    const target = interrupting(() => {
      inner = cascade.resolveSheets(other).style;
    });

    const result = cascade.resolveSheets(target);
    expect(result.style).toEqual(expected);
    expect(result.style.color).toEqual(palette(1));
    expect(result.style.paddingTop).toEqual(1);
    expect(inner).toEqual(cascade.resolveSheets(other).style);
  });

  it('should answer for the sheets it started with when one is added under it', () => {
    const cascade = new Cascade([sheet()]);
    const expected = cascade.match(plain);
    // filed under `.b`, which the interrupted match reads after the interruption
    const added = parseStylesheet('.b { width: 9 }');
    const target = interrupting(() => {
      cascade.add(added);
    });

    expect(cascade.match(target)).toEqual(expected);
    expect(cascade.match(plain).map((matched) => matched.rule)).toContain(added.rules[0]);
  });
});

describe('a result the cascade handed back', () => {
  it('should stay what it was when the next resolve is of another element', () => {
    // `Restyler` keeps one result per element, a thousand at once on the stress
    // workload, and answers a prop write from the element's own later. So a result
    // is the caller's for good, and a resolve that reused one object would hand
    // every element the last element's style and locked set (SIG-513)
    const cascade = new Cascade([
      parseStylesheet('box { color: red !important } text { color: green }'),
    ]);

    const first = cascade.resolveSheets(node({ type: 'box' }));
    const second = cascade.resolveSheets(node({ type: 'text' }));
    const firstAgain = cascade.resolveSheets(node({ type: 'box' }));

    expect(second).not.toBe(first);
    expect(firstAgain).not.toBe(first);
    expect(first.style.color).toEqual(palette(1));
    expect([...first.locked]).toEqual(['color']);
    expect(second.style.color).toEqual(palette(2));
    expect([...second.locked]).toEqual([]);
  });
});
