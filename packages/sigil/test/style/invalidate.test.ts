import { box, createTree, text } from '../../src/element/index.js';
import { declare } from '../../src/style/declare.js';
import { Cascade, parseStylesheet, Restyler, type StyleTarget } from '../../src/style/index.js';
import { difference } from '../../src/style/invalidate.js';
import { DIRTY_ORDER } from '../../src/style/invalidate.js';
import { LAYOUT_PROPERTIES } from '../../src/style/properties.js';
import { growthOf } from '../growth.js';
import { describe, expect, it } from 'vitest';

/** A mutable element, since invalidation is about things changing. */
interface Node {
  children: Node[];
  classes: string[];
  id?: string;
  parent?: Node;
  props?: Record<string, string>;
  states: string[];
  type: string;
}

function el(spec: string, children: Node[] = []): Node {
  const node: Node = { children, classes: [], states: [], type: 'box' };
  for (const [, sigil, name] of spec.matchAll(/([#.:]?)([-\w]+)/g)) {
    if (sigil === '#') {
      node.id = name;
    } else if (sigil === '.') {
      node.classes.push(name);
    } else if (sigil === ':') {
      node.states.push(name);
    } else {
      node.type = name;
    }
  }
  for (const child of children) {
    child.parent = node;
  }
  return node;
}

const as = (node: Node): StyleTarget => node as unknown as StyleTarget;

/** Every node `update()` re-resolved, read off the cascade it asked. */
function spy(cascade: Cascade): Set<Node> {
  const seen = new Set<Node>();
  const resolve = cascade.resolveSheets.bind(cascade);
  cascade.resolveSheets = (node, parent) => {
    seen.add(node as unknown as Node);
    return resolve(node, parent);
  };
  return seen;
}

describe('the dirty bits', () => {
  it('should be ordered the way a frame settles them', () => {
    expect(DIRTY_ORDER).toEqual(['style', 'layout', 'paint']);
  });

  it('should classify the ones people get wrong', () => {
    expect(LAYOUT_PROPERTIES.has('width')).toBe(true);
    expect(LAYOUT_PROPERTIES.has('color')).toBe(false);
    // a border takes a cell on each edge; its colour does not
    expect(LAYOUT_PROPERTIES.has('borderStyle')).toBe(true);
    expect(LAYOUT_PROPERTIES.has('borderColor')).toBe(false);
    // both change how wide a text measures
    expect(LAYOUT_PROPERTIES.has('textTransform')).toBe(true);
    expect(LAYOUT_PROPERTIES.has('whiteSpace')).toBe(true);
    // hidden content still takes its space, which is the layout engine's own
    // recorded decision rather than a shortcut taken here
    expect(LAYOUT_PROPERTIES.has('visibility')).toBe(false);
  });
});

describe('comparing two styles', () => {
  it('should compare a length by value rather than by identity', () => {
    // two resolutions of `width: 4` are two equal objects; comparing by
    // identity would report every property as changed on every restyle and
    // make the dirty bits mean nothing
    expect(difference(declare({ width: '4' }), declare({ width: '4' }))).toEqual([]);
    expect(difference(declare({ width: '4' }), declare({ width: '5' }))).toEqual(['width']);
    expect(difference(declare({ width: '4' }), declare({ width: 'auto' }))).toEqual(['width']);
    expect(difference(declare({ width: '50%' }), declare({ width: '50%' }))).toEqual([]);
  });

  it('should report every property that differs and nothing else', () => {
    expect(difference(declare({ color: 'red' }), declare({ color: 'blue' }))).toEqual(['color']);
    expect(difference(declare({}), declare({ padding: '1' })).sort()).toEqual([
      'paddingBottom',
      'paddingLeft',
      'paddingRight',
      'paddingTop',
    ]);
  });
});

describe('what a change implies', () => {
  const sheet = parseStylesheet(`
    .panel { color: red }
    .panel.wide { width: 40 }
    .form.invalid .hint { color: red }
    text { color: blue }
  `);

  const build = () => {
    const hint = el('text.hint');
    const label = el('text.label');
    const panel = el('box.panel', [label, hint]);
    const form = el('box.form', [panel]);
    return { form, hint, label, panel };
  };

  it('should resolve the whole tree the first time', () => {
    const { form } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    const update = restyler.update(as(form));
    expect(update.restyled).toBe(4);
    expect(update.paint.size).toBeGreaterThan(0);
  });

  it('should do nothing when nothing changed', () => {
    const { form } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));
    const update = restyler.update(as(form));
    expect(update.restyled).toBe(0);
    expect(update.paint.size).toBe(0);
    expect(update.layout.size).toBe(0);
  });

  it('should paint one element and restyle nothing when a prop is written', () => {
    // the common case for a component updating itself, and it costs nothing:
    // props override the sheet per property and there are no attribute
    // selectors, so a prop write cannot change any other element's style
    const { form, hint } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));

    hint.props = { color: 'green' };
    restyler.touchProps(as(hint));
    const update = restyler.update(as(form));

    expect(update.restyled).toBe(0);
    expect([...update.paint]).toEqual([as(hint)]);
    expect(restyler.styleOf(as(hint))?.color).toBe(2);
  });

  it('should carry an inherited prop down to descendants', () => {
    // the claim that broke: props cannot change what another element *matches*,
    // which is not the same as cannot change another element. `color` inherits,
    // so a prop on the parent is a different resolved style on every child
    const { form, hint, label, panel } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));
    expect(restyler.styleOf(as(label))?.color).toBe(4);

    panel.props = { color: 'magenta' };
    restyler.touchProps(as(panel));
    const update = restyler.update(as(form));

    expect(restyler.styleOf(as(panel))?.color).toBe(5);
    // text { color: blue } still wins over what it inherits, because a
    // matching rule beats inheritance -- but the hint has no rule of its own
    expect(restyler.styleOf(as(label))?.color).toBe(4);
    expect(update.paint.has(as(panel))).toBe(true);
    expect(update.restyled).toBeGreaterThan(0);
    expect(restyler.styleOf(as(hint))?.color).toBe(4);
  });

  it('should carry an inherited prop to a child with no rule of its own', () => {
    const bare = parseStylesheet('.panel { color: red }');
    const child = el('box');
    const panel = el('box.panel', [child]);
    const restyler = new Restyler(new Cascade([bare]));
    restyler.update(as(panel));
    expect(restyler.styleOf(as(child))?.color).toBe(1);

    panel.props = { color: 'cyan' };
    restyler.touchProps(as(panel));
    const update = restyler.update(as(panel));

    expect(restyler.styleOf(as(child))?.color).toBe(6);
    expect(update.paint.has(as(child))).toBe(true);
  });

  it('should mark layout when a prop sets a property that moves a box', () => {
    // a renderer that trusts Update.layout would paint the new style into the
    // old box
    const { form, panel } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));

    panel.props = { width: '40' };
    restyler.touchProps(as(panel));
    const update = restyler.update(as(form));

    expect(update.layout.has(as(panel))).toBe(true);
    expect(update.paint.has(as(panel))).toBe(true);
  });

  it('should not paint an element whose prop write changed nothing', () => {
    const { form, panel } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    panel.props = { color: 'red' };
    restyler.update(as(form));

    restyler.touchProps(as(panel));
    const update = restyler.update(as(form));
    expect(update.paint.has(as(panel))).toBe(false);
  });

  it('should settle a prop on a parent and a child in one update', () => {
    const bare = parseStylesheet('.panel { color: red }');
    const child = el('box');
    const panel = el('box.panel', [child]);
    const restyler = new Restyler(new Cascade([bare]));
    restyler.update(as(panel));

    panel.props = { color: 'cyan' };
    child.props = { bold: 'true' };
    restyler.touchProps(as(panel));
    restyler.touchProps(as(child));
    restyler.update(as(panel));

    // the child is restyled because its parent's inherited value changed, and
    // its own prop still applies on top
    expect(restyler.styleOf(as(child))?.color).toBe(6);
    expect(restyler.styleOf(as(child))?.bold).toBe(true);
  });

  it('should not paint an element that was restyled to the same answer', () => {
    const { form, panel } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));

    panel.classes.push('irrelevant');
    restyler.touchClasses(as(panel));
    const update = restyler.update(as(form));

    expect(update.restyled).toBeGreaterThan(0);
    expect(update.paint.has(as(panel))).toBe(false);
    expect(update.layout.size).toBe(0);
  });

  it('should put everything in layout on the first resolution', () => {
    const { form, panel } = build();
    const update = new Restyler(new Cascade([sheet])).update(as(form));
    expect(update.layout.has(as(form))).toBe(true);
    expect(update.layout.has(as(panel))).toBe(true);
  });

  it('should restyle for a state change the way it does for a class', () => {
    const focus = parseStylesheet('.panel:focus text { bold: true }');
    const { form, label, panel } = build();
    const restyler = new Restyler(new Cascade([focus]));
    restyler.update(as(form));
    expect(restyler.styleOf(as(label))?.bold).toBe(false);

    panel.states.push('focus');
    restyler.touchClasses(as(panel));
    restyler.update(as(form));

    expect(restyler.styleOf(as(label))?.bold).toBe(true);
  });

  it('should restyle a subtree when a class changes, and anything a selector relates to it', () => {
    // the price of keeping combinators: `.form.invalid .hint` means toggling a
    // class on an ancestor restyles a descendant that never changed
    const { form, hint } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));
    expect(restyler.styleOf(as(hint))?.color).toBe(4);

    form.classes.push('invalid');
    restyler.touchClasses(as(form));
    const update = restyler.update(as(form));

    expect(update.restyled).toBe(4);
    expect(update.paint.has(as(hint))).toBe(true);
    expect(restyler.styleOf(as(hint))?.color).toBe(1);
  });

  it('should mark layout only when a property that moves a box changed', () => {
    const { form, panel } = build();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(form));

    panel.classes.push('wide');
    restyler.touchClasses(as(panel));
    const update = restyler.update(as(form));

    expect(update.layout.has(as(panel))).toBe(true);
    expect(update.paint.has(as(panel))).toBe(true);
  });

  it('should mark paint but not layout for a colour change', () => {
    const colours = parseStylesheet('.panel { color: red } .panel.hot { color: blue }');
    const { form, panel } = build();
    const restyler = new Restyler(new Cascade([colours]));
    restyler.update(as(form));

    panel.classes.push('hot');
    restyler.touchClasses(as(panel));
    const update = restyler.update(as(form));

    expect(update.paint.has(as(panel))).toBe(true);
    expect(update.layout.has(as(panel))).toBe(false);
  });

  it('should carry an inherited change down to a child that did not change', () => {
    const inherit = parseStylesheet('.form { color: red } .form.cool { color: cyan }');
    const { form, label } = build();
    const restyler = new Restyler(new Cascade([inherit]));
    restyler.update(as(form));
    expect(restyler.styleOf(as(label))?.color).toBe(1);

    form.classes.push('cool');
    restyler.touchClasses(as(form));
    const update = restyler.update(as(form));

    expect(restyler.styleOf(as(label))?.color).toBe(6);
    expect(update.paint.has(as(label))).toBe(true);
  });
});

describe('sideways', () => {
  // the case that is easy to forget and visible immediately when wrong
  const sheet = parseStylesheet('text:first-child { bold: true } text:nth-child(2) { dim: true }');

  it('should restyle siblings when a child is added', () => {
    const first = el('text');
    const parent = el('box', [first]);
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(first))?.bold).toBe(true);

    const inserted = el('text');
    inserted.parent = parent;
    parent.children.unshift(inserted);
    restyler.touchChildren(as(parent));
    const update = restyler.update(as(parent));

    // the element that never changed in any way an element-level check would
    // see: it is no longer the first child
    expect(restyler.styleOf(as(first))?.bold).toBe(false);
    expect(restyler.styleOf(as(first))?.dim).toBe(true);
    expect(update.paint.has(as(first))).toBe(true);
  });

  it('should restyle who is left when a child is removed', () => {
    const a = el('text');
    const b = el('text');
    const parent = el('box', [a, b]);
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(b))?.dim).toBe(true);

    parent.children.shift();
    restyler.forget(as(a));
    restyler.touchChildren(as(parent));
    restyler.update(as(parent));

    expect(restyler.styleOf(as(b))?.bold).toBe(true);
    expect(restyler.styleOf(as(b))?.dim).toBe(false);
    // and the removed element is gone rather than held for the life of the
    // Restyler, which in a long-running TUI is a leak
    expect(restyler.styleOf(as(a))).toBeUndefined();
  });

  it('should resolve a reinserted element against where it is now', () => {
    // the "never resolved" branch is the safety net and it does not fire for
    // an element object that was detached and put back somewhere else
    const moving = el('text');
    const here = el('box.here', [moving]);
    const there = el('box.there');
    const root = el('box', [here, there]);
    const sheets = parseStylesheet('.here text { bold: true } .there text { dim: true }');
    const restyler = new Restyler(new Cascade([sheets]));
    restyler.update(as(root));
    expect(restyler.styleOf(as(moving))?.bold).toBe(true);

    here.children.pop();
    restyler.forget(as(moving));
    there.children.push(moving);
    moving.parent = there;
    restyler.touchChildren(as(here));
    restyler.touchChildren(as(there));
    restyler.update(as(root));

    expect(restyler.styleOf(as(moving))?.bold).toBe(false);
    expect(restyler.styleOf(as(moving))?.dim).toBe(true);
  });

  it('should restyle a later sibling for a ~ combinator', () => {
    const later = parseStylesheet('.on ~ text { bold: true }');
    const a = el('text');
    const b = el('text');
    const c = el('text');
    const parent = el('box', [a, b, c]);
    const restyler = new Restyler(new Cascade([later]));
    restyler.update(as(parent));

    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));

    expect(restyler.styleOf(as(b))?.bold).toBe(true);
    expect(restyler.styleOf(as(c))?.bold).toBe(true);
  });

  it('should restyle a descendant of a sibling', () => {
    const deep = parseStylesheet('.on + box text { bold: true }');
    const inner = el('text');
    const a = el('box');
    const b = el('box', [inner]);
    const parent = el('box', [a, b]);
    const restyler = new Restyler(new Cascade([deep]));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(inner))?.bold).toBe(false);

    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));

    expect(restyler.styleOf(as(inner))?.bold).toBe(true);
  });

  it('should restyle siblings when a class changes on one of them', () => {
    const sibling = parseStylesheet('.on + text { bold: true }');
    const a = el('text');
    const b = el('text');
    const parent = el('box', [a, b]);
    const restyler = new Restyler(new Cascade([sibling]));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(b))?.bold).toBe(false);

    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));

    expect(restyler.styleOf(as(b))?.bold).toBe(true);
  });
});

describe('a class change and the siblings (SIG-817)', () => {
  /** Three siblings, and every element `update()` re-resolved. */
  function row() {
    const a = el('text');
    const b = el('text');
    const c = el('text');
    const parent = el('box', [a, b, c]);
    return { a, b, c, parent };
  }

  it('should leave the siblings alone when no rule reads a sibling', () => {
    const { a, b, c, parent } = row();
    const cascade = new Cascade([
      parseStylesheet('.on { bold: true } text:nth-child(2) { dim: true }'),
    ]);
    const restyler = new Restyler(cascade);
    restyler.update(as(parent));

    const seen = spy(cascade);
    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));

    expect([...seen]).toEqual([a]);
    expect(restyler.styleOf(as(a))?.bold).toBe(true);
    // not read from a class, so there was nothing to get wrong
    expect(restyler.styleOf(as(b))?.dim).toBe(true);
    expect(restyler.styleOf(as(c))?.dim).toBe(false);
  });

  it('should read a structural pseudo-class as no reason to restyle a sibling', () => {
    // `:nth-child()` and `:first-child` read where an element sits, which a class
    // does not move -- an insertion does, and that goes through `touchChildren()`
    for (const css of [
      'text:first-child { bold: true }',
      'text:last-child { bold: true }',
      'text:nth-child(2n+1) { bold: true }',
      'text:not(:first-child) { bold: true }',
    ]) {
      expect(new Cascade([parseStylesheet(css)]).readsSiblings()).toBe(false);
    }
  });

  it('should find a sibling combinator wherever a rule keeps one', () => {
    for (const css of [
      '.a + .b { bold: true }',
      '.a ~ .b { bold: true }',
      '.a + .b .c { bold: true }',
      '.a > .b ~ .c { bold: true }',
      '.x, .a + .b { bold: true }',
      // a media query that does not apply still counts, so a resize cannot make it stale
      '@media (min-width: 999) { .a ~ .b { bold: true } }',
    ]) {
      expect(new Cascade([parseStylesheet(css)]).readsSiblings()).toBe(true);
    }
    expect(new Cascade([parseStylesheet('.a .b > .c { bold: true }')]).readsSiblings()).toBe(false);
    expect(new Cascade().readsSiblings()).toBe(false);
  });

  it('should restyle the siblings once a sheet that reads them is added after the first frame', () => {
    const { a, b, parent } = row();
    const cascade = new Cascade([parseStylesheet('.on { dim: true }')]);
    const restyler = new Restyler(cascade, { incremental: true });
    cascade.onChange(() => restyler.touchSheets());
    restyler.update(as(parent));

    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(b))?.bold).toBe(false);

    const sibling = parseStylesheet('.on + text { bold: true }');
    cascade.add(sibling);
    restyler.update(as(parent));
    expect(restyler.styleOf(as(b))?.bold).toBe(true);

    // and the flag is read again for the next change, not remembered from the first
    a.classes.pop();
    restyler.touchClasses(as(a));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(b))?.bold).toBe(false);

    // taking it out again puts the narrow answer back
    cascade.remove(sibling);
    restyler.update(as(parent));
    const seen = spy(cascade);
    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));
    expect([...seen]).toEqual([a]);
  });

  it('should read a replaced sheet again', () => {
    const { a, b, parent } = row();
    const plain = parseStylesheet('.on { dim: true }');
    const cascade = new Cascade([plain]);
    const restyler = new Restyler(cascade, { incremental: true });
    cascade.onChange(() => restyler.touchSheets());
    restyler.update(as(parent));
    expect(cascade.readsSiblings()).toBe(false);

    cascade.replace(plain, parseStylesheet('.on ~ text { bold: true }'));
    restyler.update(as(parent));
    expect(cascade.readsSiblings()).toBe(true);

    a.classes.push('on');
    restyler.touchClasses(as(a));
    restyler.update(as(parent));
    expect(restyler.styleOf(as(b))?.bold).toBe(true);
  });
});

describe('the terminal changing', () => {
  const sheet = parseStylesheet(
    '.panel { padding: 1 } @media (min-width: 100) { .panel { padding: 4 } }'
  );

  it('should restyle everything on a resize, media queries included', () => {
    const panel = el('box.panel', [el('text')]);
    const cascade = new Cascade([sheet]);
    cascade.media = {
      colorLevel: 3,
      colorScheme: 'dark',
      height: 24,
      reducedMotion: 'no-preference',
      width: 40,
    };
    const restyler = new Restyler(cascade);
    restyler.update(as(panel));
    expect(restyler.styleOf(as(panel))?.paddingTop).toBe(1);

    cascade.media = {
      colorLevel: 3,
      colorScheme: 'dark',
      height: 24,
      reducedMotion: 'no-preference',
      width: 120,
    };
    restyler.touchMedia();
    const update = restyler.update(as(panel));

    expect(update.restyled).toBe(2);
    expect(restyler.styleOf(as(panel))?.paddingTop).toBe(4);
    expect(update.layout.has(as(panel))).toBe(true);
  });

  it('should restyle everything when the sheets change', () => {
    const panel = el('box.panel');
    const cascade = new Cascade([sheet]);
    const restyler = new Restyler(cascade);
    restyler.update(as(panel));

    cascade.add(parseStylesheet('.panel { color: magenta }'));
    restyler.touchSheets();
    restyler.update(as(panel));

    expect(restyler.styleOf(as(panel))?.color).toBe(5);
  });
});

describe('the size of the naive answer', () => {
  /** A tree of about two hundred elements at forty rows, which is a large terminal UI. */
  function tree(count = 40): Node {
    const rows: Node[] = [];
    for (let i = 0; i < count; i++) {
      rows.push(
        el(`box.row${i % 7 === 0 ? '.odd' : ''}`, [
          el('text.label'),
          el('text.value'),
          el('box.cell', [el('text')]),
        ])
      );
    }
    return el('box#app.root', rows);
  }

  /** A hundred rules, which is a large stylesheet. */
  function rules(): string {
    const out: string[] = [];
    for (let i = 0; i < 50; i++) {
      out.push(`.c${i} { color: red } .row .c${i} text { padding: ${i % 8} }`);
    }
    out.push('.root .row:nth-child(2n) .label { bold: true }');
    out.push('.odd + .row .value { dim: true }');
    return out.join('\n');
  }

  /** A tree of `count` rows, a stylesheet over it, and the restyler that has seen it once. */
  function fixture(count: number): { restyler: Restyler; root: Node; size: number } {
    const root = tree(count);
    const restyler = new Restyler(new Cascade([parseStylesheet(rules())]));
    const size = (node: Node): number =>
      1 + node.children.reduce((total, child) => total + size(child), 0);
    restyler.update(as(root));
    return { restyler, root, size: size(root) };
  }

  // the ticket's central claim, measured rather than asserted. Browsers
  // build invalidation sets because they have two orders of magnitude more
  // elements and rules than this; what must not happen is an architecture
  // where that optimization could not be added if this measurement ever
  // surprises us.
  //
  // It was the median of twenty wall-clock passes against 50 ms, which is fifty
  // times the cost it guarded and sat on a clock a loaded runner moves
  // (SIG-657). Growth is what a re-match that had gone quadratic changes and
  // what a slow machine does not: eight times the rows must cost less than three
  // times eight, where linear is eight and a re-match that reads every element
  // for each one is sixty-four. `growthOf()` reads CPU time where it can, over a
  // span, and takes the best of seven.
  // What this no longer says is how long a re-match takes: a linear one a hundred
  // times slower than this passes. That claim is a clock's and the clock is what
  // moved, so it is left to the profile this architecture was chosen to be
  // measured against.
  it('should re-match the whole tree in time linear in its size', () => {
    const small = fixture(5);
    const large = fixture(40);
    expect(large.size).toBeGreaterThan(150);

    const rematch = (tree: ReturnType<typeof fixture>): void => {
      tree.restyler.touchSheets();
      expect(tree.restyler.update(as(tree.root)).restyled).toBe(tree.size);
    };

    expect(growthOf(rematch, small, large, 8, 'rematch', undefined, 24)).toBeLessThan(24);
  });
});

describe('the inherit keyword', () => {
  // `inherit` works on a property that does not inherit by default -- that is
  // the whole reason to write it -- so "force children when an INHERITED
  // property changed" is not the same question as "can a child read this"
  const sheet = parseStylesheet('.child { width: inherit }');

  it('should reach a child that inherits a property which does not inherit', () => {
    const child = el('box.child');
    const parent = el('box.parent', [child]);
    const restyler = new Restyler(new Cascade([sheet]));
    parent.props = { width: '10' };
    restyler.update(as(parent));
    expect(restyler.styleOf(as(child))?.width).toEqual({ type: 'cells', value: 10 });

    parent.props = { width: '20' };
    restyler.touchProps(as(parent));
    const update = restyler.update(as(parent));

    expect(restyler.styleOf(as(child))?.width).toEqual({ type: 'cells', value: 20 });
    expect(update.layout.has(as(child))).toBe(true);
  });

  it('should still cost nothing when a prop write changed nothing', () => {
    const child = el('box.child');
    const parent = el('box.parent', [child]);
    const restyler = new Restyler(new Cascade([sheet]));
    parent.props = { width: '10' };
    restyler.update(as(parent));

    restyler.touchProps(as(parent));
    const update = restyler.update(as(parent));
    expect(update.restyled).toBe(0);
    expect(update.paint.size).toBe(0);
  });

  it('should cost nothing on a leaf, which is where a prop write usually lands', () => {
    const leaf = el('text');
    const parent = el('box', [leaf]);
    const restyler = new Restyler(new Cascade([parseStylesheet('text { color: red }')]));
    restyler.update(as(parent));

    leaf.props = { color: 'blue' };
    restyler.touchProps(as(leaf));
    const update = restyler.update(as(parent));

    expect(update.restyled).toBe(0);
    expect([...update.paint]).toEqual([as(leaf)]);
  });
});

describe('the walk an update makes', () => {
  // SIG-392: the walk used to visit every element on every update, so a frame with
  // nothing dirty cost O(tree) before anything had been asked to change
  const sheet = parseStylesheet('text { color: red }');

  /** Three branches of fifty leaves, and how often each branch's child list is read. */
  const branches = () => {
    const reads = new Map<Node, number>();
    const groups = [0, 1, 2].map((n) => {
      const leaves = Array.from({ length: 50 }, () => el('text'));
      const group = el(`box#branch${n}`, leaves);
      const kids = group.children;
      reads.set(group, 0);
      Object.defineProperty(group, 'children', {
        get() {
          reads.set(group, (reads.get(group) ?? 0) + 1);
          return kids;
        },
      });
      return group;
    });
    const root = el('box', groups);
    return { groups, leaves: groups.map((g) => g.children), reads, root };
  };

  it('should read no child list on an update with nothing marked', () => {
    const { reads, root } = branches();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    for (const group of reads.keys()) {
      reads.set(group, 0);
    }

    const update = restyler.update(as(root));

    expect([...reads.values()]).toEqual([0, 0, 0]);
    expect(update.settled.size).toBe(0);
  });

  it('should visit only the path to what a prop write marked', () => {
    const { groups, leaves, reads, root } = branches();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    for (const group of reads.keys()) {
      reads.set(group, 0);
    }

    const leaf = leaves[1]?.[7] as Node;
    leaf.props = { color: 'green' };
    restyler.touchProps(as(leaf));
    const update = restyler.update(as(root));

    expect([...update.paint]).toEqual([as(leaf)]);
    expect([...update.settled]).toEqual([as(leaf)]);
    // not the branch it is in either: the walk went to the leaf by the route it
    // was marked along, and did not scan the fifty children to find it
    expect(groups.map((g) => reads.get(g))).toEqual([0, 0, 0]);
  });

  it('should settle what was re-resolved to the same answer, which paint leaves out', () => {
    const { leaves, root } = branches();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));

    const leaf = leaves[0]?.[0] as Node;
    leaf.classes.push('unmatched');
    restyler.touchClasses(as(leaf));
    const update = restyler.update(as(root));

    // the leaf alone: `text { color: red }` reads no sibling, so a class change
    // has nobody to restyle sideways (SIG-817)
    expect(update.restyled).toBe(1);
    expect(update.paint.size).toBe(0);
    expect(update.settled.size).toBe(1);
    expect(update.settled.has(as(leaf))).toBe(true);
  });

  it('should settle a leaf and its forty-nine siblings once a rule reads siblings', () => {
    const { leaves, root } = branches();
    const restyler = new Restyler(new Cascade([parseStylesheet('.on + text { color: red }')]), {
      incremental: true,
    });
    restyler.update(as(root));

    const leaf = leaves[0]?.[0] as Node;
    leaf.classes.push('on');
    restyler.touchClasses(as(leaf));
    const update = restyler.update(as(root));

    expect(update.restyled).toBe(50);
    expect(update.settled.size).toBe(50);
    expect(update.settled.has(as(leaf))).toBe(true);
  });

  it('should walk everything for a marked element it cannot find a parent for', () => {
    // a literal with children and no `parent` pointer -- or an element that is not
    // under this root at all -- gives the climb nowhere to go, and the answer to
    // that is the old one rather than a guess: the whole tree, so the mark is
    // still applied
    const { leaves, root } = branches();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));

    const leaf = leaves[2]?.[3] as Node;
    delete leaf.parent;
    leaf.props = { color: 'green' };
    restyler.touchProps(as(leaf));
    const update = restyler.update(as(root));

    expect([...update.paint]).toEqual([as(leaf)]);
  });

  it('should still resolve an element nobody reported, unless the restyler was promised the marks', () => {
    // the safety net the walk used to be: a restyler that is not incremental has
    // not been promised every change is reported, so an element appended without a
    // `touchChildren()` is resolved all the same. `demos/element/02-overlay.js`
    // keeps one and appends a menu this way
    const { groups, root } = branches();
    const late = el('text');
    const trusting = new Restyler(new Cascade([sheet]), { incremental: true });
    const plain = new Restyler(new Cascade([sheet]));
    trusting.update(as(root));
    plain.update(as(root));

    late.parent = groups[1];
    groups[1]?.children.push(late);
    trusting.update(as(root));
    plain.update(as(root));

    expect(plain.styleOf(as(late))).toBeDefined();
    expect(trusting.styleOf(as(late)), 'an incremental one trusts the marks').toBeUndefined();
  });
});

describe('an inherit chain', () => {
  // the fix that was one level too shallow: a node restyled because its parent
  // forced it decided about its own children with the narrow rule, so the
  // second link of the chain never moved
  const sheet = parseStylesheet('.mid { width: inherit } .leaf { width: inherit }');

  const chain = () => {
    const leaf = el('box.leaf');
    const mid = el('box.mid', [leaf]);
    const grand = el('box.grand', [mid]);
    return { grand, leaf, mid };
  };

  it('should reach every level of the chain', () => {
    const { grand, leaf, mid } = chain();
    const restyler = new Restyler(new Cascade([sheet]));
    grand.props = { width: '10' };
    restyler.update(as(grand));
    expect(restyler.styleOf(as(leaf))?.width).toEqual({ type: 'cells', value: 10 });

    grand.props = { width: '20' };
    restyler.touchProps(as(grand));
    restyler.update(as(grand));

    expect(restyler.styleOf(as(mid))?.width).toEqual({ type: 'cells', value: 20 });
    expect(restyler.styleOf(as(leaf))?.width).toEqual({ type: 'cells', value: 20 });
  });

  it('should agree with a Restyler that has never seen the tree', () => {
    // the property worth pinning rather than any particular rule: after any
    // sequence of marks, a cached style is what a fresh resolve would produce
    const { grand, leaf, mid } = chain();
    const cascade = new Cascade([sheet]);
    const restyler = new Restyler(cascade);

    grand.props = { width: '10' };
    restyler.update(as(grand));
    grand.props = { width: '20' };
    restyler.touchProps(as(grand));
    restyler.update(as(grand));
    mid.classes.push('extra');
    restyler.touchClasses(as(mid));
    restyler.update(as(grand));

    const fresh = new Restyler(cascade);
    fresh.update(as(grand));

    for (const node of [grand, mid, leaf]) {
      expect(restyler.styleOf(as(node)), node.classes.join('.')).toEqual(fresh.styleOf(as(node)));
    }
  });
});

describe('a focus-within change', () => {
  /**
   * Two panels and a footer of thirty rows, each panel a header over a body over
   * a list -- deep enough that the list and the title are not siblings, so a
   * restyle that reached the title got there through the panel and nothing else.
   */
  function screen() {
    const side = (name: string) => {
      const row = el(`text.${name}-row`);
      const list = el(`box.${name}-list`, [row]);
      const body = el(`box.${name}-body`, [list]);
      const title = el(`text.${name}-title`);
      const header = el(`box.${name}-header`, [title]);
      const panel = el(`box.panel.${name}`, [header, body]);
      return { body, header, list, panel, row, title };
    };
    const a = side('a');
    const b = side('b');
    const footer = el(
      'box.footer',
      Array.from({ length: 30 }, () => el('text.key'))
    );
    const root = el('box.root', [a.panel, b.panel, footer]);
    return { a, b, footer, root };
  }

  /** Moves the focus from one list to the other, as the element tree reports it. */
  function move(from: Node[], to: Node[]): void {
    for (const node of from) {
      node.states = node.states.filter((state) => state !== 'focus' && state !== 'focus-within');
    }
    for (const node of to) {
      node.states.push('focus-within');
    }
  }

  it('should restyle the two chains a focus move flips, not the tree', () => {
    // SIG-372: the root is an ancestor of everything, so `touchClasses()` on
    // every link of both chains would restyle the whole screen on every move
    const { a, b, footer, root } = screen();
    const cascade = new Cascade([
      parseStylesheet(`
        .panel { border-color: gray }
        .panel:focus-within { border-color: green }
      `),
    ]);
    const restyler = new Restyler(cascade);
    a.list.states.push('focus');
    for (const node of [root, a.panel, a.body, a.list]) {
      node.states.push('focus-within');
    }
    restyler.update(as(root));
    expect(restyler.styleOf(as(a.panel))?.borderColor).toBe(2);

    const seen = spy(cascade);
    move([a.panel, a.body, a.list], [b.panel, b.body, b.list]);
    b.list.states.push('focus');
    // what the renderer hands over: each end's own `focus` is a class change,
    // and every ancestor is a state change -- the root too, which stays lit but
    // passes through nought between the blur and the focus, the order the
    // router writes them in (`should move with the focus` in the element tests)
    restyler.touchClasses(as(a.list));
    restyler.touchClasses(as(b.list));
    for (const node of [root, a.panel, a.body, b.panel, b.body]) {
      restyler.touchState(as(node), 'focus-within');
    }
    restyler.update(as(root));

    expect(restyler.styleOf(as(a.panel))?.borderColor).toBe(8);
    expect(restyler.styleOf(as(b.panel))?.borderColor).toBe(2);
    // each chain up to the root, each end's subtree, and the children of a
    // panel whose border changed -- forced, because a child may read anything
    // through `inherit` -- which stop there, since nothing they resolve to
    // moved. The root resolved to what it was, so nothing under it is forced
    expect(seen).toEqual(
      new Set([
        root,
        a.panel,
        a.header,
        a.body,
        a.list,
        a.row,
        b.panel,
        b.header,
        b.body,
        b.list,
        b.row,
      ])
    );
    expect(seen.has(footer)).toBe(false);
  });

  it('should carry an inherited colour down from a panel restyled alone', () => {
    // a node restyled on its own has no marked subtree under it, so its children
    // are forced exactly when its style changed -- the prop path's rule, and the
    // one that brings an inherited `color` to a title nothing else touched
    const { a, b, root } = screen();
    const cascade = new Cascade([parseStylesheet('.panel:focus-within { color: green }')]);
    const restyler = new Restyler(cascade);
    a.panel.states.push('focus-within');
    restyler.update(as(root));
    expect(restyler.styleOf(as(a.title))?.color).toBe(2);

    move([a.panel], [b.panel]);
    restyler.touchState(as(a.panel), 'focus-within');
    restyler.touchState(as(b.panel), 'focus-within');
    restyler.update(as(root));

    expect(restyler.styleOf(as(a.title))?.color).not.toBe(2);
    expect(restyler.styleOf(as(b.title))?.color).toBe(2);
    expect(restyler.styleOf(as(b.row))?.color).toBe(2);
  });

  it('should restyle what a class change would once a selector reads it through a combinator', () => {
    // `.panel:focus-within .title` makes the panel's state a question its title
    // asks, so restyling the panel alone would leave the title on the old answer
    const { a, b, footer, root } = screen();
    const cascade = new Cascade([parseStylesheet('.panel:focus-within .a-title { bold: true }')]);
    const restyler = new Restyler(cascade);
    a.panel.states.push('focus-within');
    restyler.update(as(root));
    expect(restyler.styleOf(as(a.title))?.bold).toBe(true);

    const seen = spy(cascade);
    move([a.panel], [b.panel]);
    restyler.touchState(as(a.panel), 'focus-within');
    restyler.touchState(as(b.panel), 'focus-within');
    restyler.update(as(root));

    expect(restyler.styleOf(as(a.title))?.bold).toBe(false);
    // the subtree, which is `touchClasses()`; the footer beside it is not, since
    // no rule here reads a sibling
    expect(seen.has(a.title)).toBe(true);
    expect(seen.has(footer)).toBe(false);
    expect(seen.has(root)).toBe(false);
  });

  it('should restyle the siblings too once a rule reads them', () => {
    const { a, b, footer, root } = screen();
    const cascade = new Cascade([
      parseStylesheet(`
        .panel:focus-within .a-title { bold: true }
        .panel + .footer { dim: true }
      `),
    ]);
    const restyler = new Restyler(cascade);
    a.panel.states.push('focus-within');
    restyler.update(as(root));

    const seen = spy(cascade);
    move([a.panel], [b.panel]);
    restyler.touchState(as(a.panel), 'focus-within');
    restyler.touchState(as(b.panel), 'focus-within');
    restyler.update(as(root));

    expect(seen.has(a.title)).toBe(true);
    expect(seen.has(footer)).toBe(true);
    expect(seen.has(root)).toBe(false);
  });

  it('should read the sheets again once they change', () => {
    const cascade = new Cascade([parseStylesheet('.panel:focus-within { bold: true }')]);
    expect(cascade.reaches('focus-within')).toBe(false);
    cascade.add(
      parseStylesheet('@media (min-width: 999) { .panel:focus-within text { bold: true } }')
    );
    // a rule whose media query does not apply still counts, so a resize -- which
    // is not a change to the sheet set -- cannot make the answer stale
    expect(cascade.reaches('focus-within')).toBe(true);
    expect(cascade.reaches('focus')).toBe(false);
  });
});

describe('a tree too deep to recurse over', () => {
  // far past where a call per level gives out: about 3,900 levels for the update walk
  // in a fresh process and 6,000 once warm, and a worker thread, which is where these
  // run, has about four times the stack -- so about 25,000 warm for the update and
  // 50,000 for the others. 100,000 fails each with a `RangeError` if its walk
  // recurses, however the engine has warmed (SIG-776)
  const DEPTH = 100_000;

  /** A chain built bottom-up, which has no recursion of its own to run out of. */
  function chain(): { leaf: Node; root: Node } {
    const leaf = el('box.leaf');
    let root = leaf;
    for (let level = 1; level < DEPTH; level++) {
      root = el('box', [root]);
    }
    return { leaf, root };
  }

  it('should resolve every level of it in one update', () => {
    const { leaf, root } = chain();
    const restyler = new Restyler(new Cascade([]));

    const update = restyler.update(as(root));

    expect(update.settled.size).toBe(DEPTH);
    expect(restyler.styleOf(as(leaf))).toBeDefined();
  });

  it('should mark every level of a subtree a class change reaches', () => {
    const { root } = chain();
    const restyler = new Restyler(new Cascade([]), { incremental: true });
    restyler.update(as(root));

    restyler.touchClasses(as(root));

    expect(restyler.update(as(root)).settled.size).toBe(DEPTH);
  });

  it('should forget every level of a subtree that was unmounted', () => {
    const { leaf, root } = chain();
    const restyler = new Restyler(new Cascade([]));
    restyler.update(as(root));

    restyler.forget(as(root));

    expect(restyler.styleOf(as(leaf))).toBeUndefined();
  });
});

describe('an update with nothing marked (SIG-1338)', () => {
  const sheet = parseStylesheet('text { color: red }');

  /** A tree of two leaves under a root. */
  const small = () => {
    const first = el('text');
    const second = el('text');
    return { first, root: el('box', [first, second]), second };
  };

  it('should answer nothing, the same way as a walk that visited nothing', () => {
    const { root } = small();
    const idle = new Restyler(new Cascade([sheet]), { incremental: true });
    idle.update(as(root));
    const quiet = idle.update(as(root));
    expect(quiet.restyled).toBe(0);
    expect(quiet.layout.size).toBe(0);
    expect(quiet.paint.size).toBe(0);
    expect(quiet.settled.size).toBe(0);
  });

  it('should hand back an answer nobody can write to, because every idle update hands back the same one', () => {
    const { first, root } = small();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    const idle = restyler.update(as(root));
    // typed read-only, so it is a caller in JavaScript that this is for
    expect(() => (idle.layout as Set<unknown>).add(as(first))).toThrow(TypeError);
    expect(() => (idle.paint as Set<unknown>).add(as(first))).toThrow(TypeError);
    expect(() => (idle.settled as Set<unknown>).add(as(first))).toThrow(TypeError);
    expect(restyler.update(as(root))).toBe(idle);
    expect(idle.paint.size).toBe(0);
  });

  it('should see a mark made after an idle update, and the one after that is idle again', () => {
    const { first, root } = small();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    restyler.update(as(root));

    first.props = { color: 'green' };
    restyler.touchProps(as(first));
    const marked = restyler.update(as(root));
    expect([...marked.paint]).toEqual([as(first)]);
    expect([...marked.settled]).toEqual([as(first)]);

    expect(restyler.update(as(root)).settled.size).toBe(0);
  });

  it('should see every kind of mark, not only a prop write', () => {
    const { first, root } = small();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    restyler.update(as(root));

    restyler.touchState(as(first), 'focus');
    expect(restyler.update(as(root)).settled.has(as(first))).toBe(true);
    restyler.update(as(root));
    restyler.touchClasses(as(first));
    expect(restyler.update(as(root)).settled.has(as(first))).toBe(true);
    restyler.update(as(root));
    // a child that went in: since SIG-1339 that is the one a children mark resolves,
    // when no sheet reads position
    const late = el('text');
    late.parent = root;
    root.children.push(late);
    restyler.touchChildren(as(root));
    expect([...restyler.update(as(root)).settled]).toEqual([as(late)]);
    restyler.update(as(root));
    restyler.touchSheets();
    expect(restyler.update(as(root)).restyled).toBe(4);
  });

  it('should resolve what it has never resolved, the way a walk does', () => {
    // nothing marked, and a root nobody has resolved: that is the first frame
    const { root } = small();
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    expect(restyler.update(as(root)).restyled).toBe(3);
    // and a second root, which an idle restyler has no style for either
    const other = small().root;
    expect(restyler.update(as(other)).restyled).toBe(3);
  });

  it('should leave a restyler that is not incremental to walk the tree', () => {
    // it finds an element nobody reported, which the shortcut would not
    const { first, root } = small();
    const restyler = new Restyler(new Cascade([sheet]));
    restyler.update(as(root));
    const late = el('text');
    late.parent = first;
    first.children.push(late);
    expect(restyler.update(as(root)).restyled).toBe(1);
  });
});

describe('a child added to or taken from a list (SIG-1339)', () => {
  /** A list of three rows, each holding a text, under a box. */
  const list = () => {
    const rows = [0, 1, 2].map(() => el('box.row', [el('text')]));
    const parent = el('box.list', rows);
    return { parent, rows };
  };

  it('should resolve only the child that went in when no sheet reads position', () => {
    const { parent, rows } = list();
    const cascade = new Cascade([parseStylesheet('.row { dim: true } .list text { bold: true }')]);
    const restyler = new Restyler(cascade, { incremental: true });
    restyler.update(as(parent));
    expect(cascade.readsPosition()).toBe(false);

    const inserted = el('box.row', [el('text')]);
    inserted.parent = parent;
    parent.children.splice(1, 0, inserted);
    const seen = spy(cascade);
    restyler.touchChildren(as(parent));
    const update = restyler.update(as(parent));

    // the new row and the text in it, and not the three rows that were there
    expect([...seen]).toEqual([inserted, inserted.children[0]]);
    expect(update.restyled).toBe(2);
    expect(rows.every((row) => restyler.styleOf(as(row))?.dim === true)).toBe(true);
    expect(restyler.styleOf(as(inserted))?.dim).toBe(true);
    expect(restyler.styleOf(as(inserted.children[0] as Node))?.bold).toBe(true);
  });

  it('should resolve nothing when a child is taken out and no sheet reads position', () => {
    const { parent, rows } = list();
    const cascade = new Cascade([parseStylesheet('.row { dim: true }')]);
    const restyler = new Restyler(cascade, { incremental: true });
    restyler.update(as(parent));

    // `rows` is the parent's own list, so the row is held before it is taken out of it
    const [gone] = rows;
    parent.children.shift();
    restyler.forget(as(gone as Node));
    const seen = spy(cascade);
    restyler.touchChildren(as(parent));
    const update = restyler.update(as(parent));

    expect([...seen]).toEqual([]);
    expect(update.restyled).toBe(0);
  });

  it('should resolve a child that is still there but came from another parent', () => {
    // moved without a `forget()`, which is what a move is while the element stays
    // in the tree: its entry says what it was resolved to under the old ancestors
    const moving = el('text');
    const here = el('box.here', [moving]);
    const there = el('box.there');
    const root = el('box', [here, there]);
    const cascade = new Cascade([
      parseStylesheet('.here text { bold: true } .there text { dim: true }'),
    ]);
    const restyler = new Restyler(cascade, { incremental: true });
    restyler.update(as(root));
    expect(restyler.styleOf(as(moving))?.bold).toBe(true);

    here.children.pop();
    there.children.push(moving);
    moving.parent = there;
    restyler.touchChildren(as(here));
    restyler.touchChildren(as(there));
    restyler.update(as(root));

    expect(restyler.styleOf(as(moving))?.bold).toBe(false);
    expect(restyler.styleOf(as(moving))?.dim).toBe(true);
  });

  it('should still restyle every row when a sheet reads position', () => {
    for (const css of [
      '.row:first-child { bold: true }',
      '.row:last-child { bold: true }',
      '.row:nth-child(2) { bold: true }',
      '.row:not(:first-child) { bold: true }',
      '.row + .row { bold: true }',
    ]) {
      const { parent } = list();
      const cascade = new Cascade([parseStylesheet(css)]);
      const restyler = new Restyler(cascade, { incremental: true });
      restyler.update(as(parent));
      expect(cascade.readsPosition(), css).toBe(true);

      const inserted = el('box.row');
      inserted.parent = parent;
      parent.children.unshift(inserted);
      restyler.touchChildren(as(parent));
      const update = restyler.update(as(parent));

      // the list, the new row and the three it moved along, and the text in each of those
      expect(update.restyled, css).toBe(8);
    }
  });

  it('should read the position of a sheet added after the first frame', () => {
    const cascade = new Cascade([parseStylesheet('.row { dim: true }')]);
    expect(cascade.readsPosition()).toBe(false);
    const sheet = parseStylesheet('.row:first-child { bold: true }');
    cascade.add(sheet);
    expect(cascade.readsPosition()).toBe(true);
    cascade.remove(sheet);
    expect(cascade.readsPosition()).toBe(false);
  });
});

describe('the style an element keeps when a resolve says the same thing (SIG-1339)', () => {
  const sheet = parseStylesheet(`
    .on { color: red }
    .also { color: red }
    .slow { transition-property: color; transition-duration: 1; transition-timing-function: ease-in }
    .fast { transition-property: color; transition-duration: 1; transition-timing-function: ease-out }
  `);

  it('should hand back the same object when a class change left every property alone', () => {
    const target = el('text.on');
    const root = el('box', [target]);
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    const before = restyler.styleOf(as(target));

    // a different class with the same colour: resolved again, and the same style
    target.classes = ['also'];
    restyler.touchClasses(as(target));
    const update = restyler.update(as(root));

    expect(update.restyled).toBe(1);
    expect(restyler.styleOf(as(target))).toBe(before);
    expect(update.settled.has(as(target))).toBe(true);
  });

  it('should hand back the same object when a prop write left every property alone', () => {
    const target = el('text.on');
    target.props = { color: 'red' };
    const root = el('box', [target]);
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    const before = restyler.styleOf(as(target));

    target.props = { color: 'red' };
    restyler.touchProps(as(target));
    restyler.update(as(root));

    expect(restyler.styleOf(as(target))).toBe(before);
  });

  it('should hand back a new object when a property moved', () => {
    const target = el('text.on');
    const root = el('box', [target]);
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    const before = restyler.styleOf(as(target));

    target.classes = [];
    restyler.touchClasses(as(target));
    restyler.update(as(root));

    expect(restyler.styleOf(as(target))).not.toBe(before);
    expect(restyler.styleOf(as(target))?.color).not.toBe(before?.color);
  });

  it('should hand back a new object when only an easing moved, which difference() cannot see', () => {
    const target = el('text.slow');
    const root = el('box', [target]);
    const restyler = new Restyler(new Cascade([sheet]), { incremental: true });
    restyler.update(as(root));
    const before = restyler.styleOf(as(target));

    target.classes = ['fast'];
    restyler.touchClasses(as(target));
    restyler.update(as(root));
    const after = restyler.styleOf(as(target));

    // the premise: the two read as equal to `difference()`, and are not the same
    expect(difference(before as never, after as never)).toEqual([]);
    expect(after?.transitionTimingFunction).not.toEqual(before?.transitionTimingFunction);
    expect(after).not.toBe(before);
  });
});

describe('a restyler driven by hand (SIG-1339)', () => {
  // the drain loop the README and the focus demo show reports a child list and nothing about
  // a removal, so a restyler has to know on its own that an element left and came back
  it.each([false, true])(
    'should restyle an element written to while out and put back under its parent (incremental %s)',
    (incremental) => {
      const row = text('x');
      const root = box({}, row, text('other'));
      const tree = createTree(root);
      const restyler = new Restyler(new Cascade([parseStylesheet('.hot { color: red }')]), {
        incremental,
      });
      const draw = () => {
        const marks = tree.take();
        for (const element of marks.classes) restyler.touchClasses(element);
        for (const element of marks.props) restyler.touchProps(element);
        for (const element of marks.children) restyler.touchChildren(element);
        restyler.update(root);
      };
      draw();
      expect(restyler.styleOf(row)?.color).toBe(-1);

      row.remove();
      row.setProps({ class: 'hot' });
      root.append(row);
      draw();

      expect(restyler.styleOf(row)?.color).toBe(1);
    }
  );
});
