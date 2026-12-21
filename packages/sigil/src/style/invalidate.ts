/**
 * Style invalidation: what a signal change actually restyles.
 *
 * A signal changes; something has to decide how little work that implies.
 *
 * | What changed | What has to re-run |
 * | -- | -- |
 * | a prop on one element | that element's paint, and its subtree if descendants can read what changed |
 * | `color` via the sheet | that element's paint |
 * | `width` via the sheet | that subtree's layout, then paint |
 * | a class on one element | restyle it, and anything a selector relates to it |
 * | `focus-within` on one element | that element, unless a selector reaches past it |
 * | a child added or removed | its siblings too, sideways |
 * | the terminal resized | everything, media queries included |
 *
 * ```js
 * const restyler = new Restyler(cascade);
 * restyler.update(root);           // the first frame: everything
 * restyler.touchProps(button);     // a prop write
 * restyler.update(root);           // one element repainted, nothing restyled
 * ```
 *
 * **Start naive, expect naive to win permanently, and measure before believing
 * otherwise.** Browsers answer class invalidation with invalidation sets --
 * precompute, per rule, which elements a change to a given class could possibly
 * affect -- because they have ten thousand elements and ten thousand rules. A
 * terminal UI is on the order of two hundred and one hundred, which is a full
 * re-match of about twenty thousand cheap comparisons, well under a millisecond,
 * at most once per frame. `test/style/invalidate.test.ts` measures it rather
 * than asserting it.
 *
 * What must not happen is an architecture where the optimization could not be
 * added if the measurement surprises us. The seam is the set of elements
 * `update()` re-resolves -- `wanted` -- and narrowing that set is the whole of
 * what an invalidation set would do.
 */

import type { ColorLevel } from '../ansi/color-support.js';
import { attachCount } from '../util/attach-count.js';
import { SealedSet } from '../util/sealed-set.js';
import { applyProps, type Cascade, type CascadeResult, type PropValues } from './cascade.js';
import { LAYOUT_PROPERTIES, type PropertyName, PROPERTY_NAMES, type Style } from './properties.js';
import type { StyleNode, StyleState } from './selector.js';

/**
 * An element, as the invalidator needs it: a `StyleNode` that also carries its
 * props and its children.
 *
 * Still not the element tree, for the reason the selector engine gives. The
 * element tree will satisfy this; so will a literal in a test.
 */
export interface StyleTarget extends StyleNode {
  readonly children?: readonly StyleTarget[];
  readonly parent?: StyleTarget;
  /** What the component wrote directly, which overrides the sheet per property. */
  readonly props?: PropValues;
}

/**
 * The three dirty bits, each implying the ones after it.
 *
 * A style change can move a box, so it implies layout; a layout change moves
 * what is on screen, so it implies paint. The frame loop settles them in that
 * order: restyle, re-layout, repaint, diff, write.
 */
export type Dirty = 'layout' | 'paint' | 'style';

/**
 * The bits in the order a frame settles them, which is also the order they
 * imply each other in: everything a `style` change dirties, a `layout` change
 * dirties too, and so on rightwards.
 */
export const DIRTY_ORDER: readonly Dirty[] = ['style', 'layout', 'paint'];

/** What one `update()` decided. */
export interface Update {
  /** Elements whose box may have moved. */
  readonly layout: ReadonlySet<StyleTarget>;
  /** Elements whose cells may have changed. */
  readonly paint: ReadonlySet<StyleTarget>;
  /** How many elements were re-resolved. The number the naive claim is about. */
  readonly restyled: number;
  /**
   * Every element whose answer from `styleOf()` or `levelOf()` may have changed:
   * the ones re-resolved and the ones a prop write re-applied.
   *
   * Wider than `paint`, and the difference is the point. `paint` is the elements
   * whose *style* differed by value, and a re-resolved element whose style came
   * out equal is not in it -- while its colour depth may still have moved, which
   * a style with no colour in it cannot show. The writer that copies the answer
   * onto the element tree reads this, so that it touches what the restyler
   * touched and not the tree.
   */
  readonly settled: ReadonlySet<StyleTarget>;
}

/** What an update of a restyler with nothing marked answers: nothing, and the same each time. */
const NO_UPDATE: Update = Object.freeze({
  layout: new SealedSet<StyleTarget>(),
  paint: new SealedSet<StyleTarget>(),
  restyled: 0,
  settled: new SealedSet<StyleTarget>(),
});

/**
 * Holds each element's resolved style, and works out what a change implies.
 */
export class Restyler {
  readonly #cascade: Cascade;
  /** The sheet-resolved result per element, which is what the prop fast path reuses. */
  readonly #results = new Map<StyleTarget, CascadeResult>();
  readonly #styles = new Map<StyleTarget, Style>();
  /**
   * The parent each element was last resolved under, which is what says a child is
   * where its style was worked out. An element moved to another parent keeps its
   * entry in `#styles`, and that entry is for the ancestors it had.
   */
  readonly #under = new Map<StyleTarget, StyleTarget | undefined>();
  /** How many times each element had been put into a parent when it was last resolved. */
  readonly #attached = new Map<StyleTarget, number | undefined>();
  /** Elements whose resolved style has to be recomputed. */
  #style = new Set<StyleTarget>();
  /** Elements whose props changed, which is re-applied without re-matching. */
  #props = new Set<StyleTarget>();
  /**
   * Elements re-matched on their own, with their children forced only if the
   * answer changed -- the prop path's rule for descendants, with a re-match.
   */
  #alone = new Set<StyleTarget>();
  /** Everything is stale: the sheets changed, or the terminal did. */
  #all = true;
  readonly #incremental: boolean;

  /**
   * @param cascade - The sheets.
   * @param options - `incremental` says the caller reports **every** change with
   *   a `touch*()` call, so an update may trust the marks and visit only what they
   *   lead to (SIG-392). Left off, an update visits every element, which is what a
   *   caller that appends to the tree and calls `update()` again relies on: the
   *   element it never reported is still resolved, because nothing says it was not
   *   there. The renderer drains the tree's marks before every update, so it is the
   *   one caller that can promise it.
   */
  constructor(cascade: Cascade, options: { incremental?: boolean } = {}) {
    this.#cascade = cascade;
    this.#incremental = options.incremental === true;
  }

  /** Whether an update trusts the marks, and so visits only what they lead to. */
  get incremental(): boolean {
    return this.#incremental;
  }

  /** The style an element last resolved to, if it has been through an update. */
  styleOf(node: StyleTarget): Style | undefined {
    return this.#styles.get(node);
  }

  /**
   * The colour depth an element's style was resolved at, if it has been.
   *
   * Read off the kept `CascadeResult`, which is where the cascade put it: the
   * prop fast path reuses that result, so it is the depth of the style
   * `styleOf()` answers whichever path produced it.
   */
  levelOf(node: StyleTarget): ColorLevel | undefined {
    return this.#results.get(node)?.colorLevel;
  }

  /**
   * A prop was written.
   *
   * The common case, and it skips the cascade: props override the sheet per
   * property and there are no attribute selectors, so writing a prop cannot
   * change what any element *matches* -- there is no rule that could have
   * selected differently. Re-applying props over the kept `CascadeResult` is
   * the whole of the work, with no selector matched.
   *
   * What it does *not* skip is the two things that are not selector matching.
   * A prop can set a layout property, so the result is diffed and may mark
   * layout; and a prop can set an *inherited* property, in which case every
   * descendant's resolved style changed and they are re-resolved. "Cannot
   * change what another element matches" and "cannot change another element"
   * are different claims, and only the first one is true.
   *
   * @param node - The element whose props changed.
   */
  touchProps(node: StyleTarget): void {
    this.#props.add(node);
  }

  /**
   * A class, an id, or a state changed on an element.
   *
   * The case that is left, and the price of keeping combinators:
   * `.form.invalid .hint { color: red }` means toggling a class on an ancestor
   * restyles descendants that never changed. Naive is the answer -- the subtree
   * is restyled, because a combinator can only reach downwards or sideways from
   * here, never up.
   *
   * @param node - The element that changed.
   */
  touchClasses(node: StyleTarget): void {
    this.#markSubtree(node);
    // sideways as well, when a sheet can see it: `+` and `~` mean a sibling's
    // match can depend on this one's classes. Cheaper than it looks -- a parent's
    // other children, not the whole tree -- and skipped when no rule reads a
    // sibling, which is nearly every sheet (SIG-817). `:nth-child()` is not a
    // reason: it reads where an element sits and not what its neighbours are
    if (this.#cascade.readsSiblings()) {
      this.#markSiblings(node);
    }
  }

  /**
   * A state changed on an element, and the cascade decides how far that reaches.
   *
   * What the element tree calls for `focus-within`, which moves on every
   * ancestor whose subtree the focus entered or left -- so a focus move from one
   * pane to another flips it on two whole chains, and `touchClasses()` on each
   * link would restyle each link's subtree and, where a sheet reads siblings, its
   * siblings, which near the root is the tree. That is the price of a selector that reads the state through a
   * combinator, and only such a selector makes it worth paying. When no rule
   * asks about `state` left of a combinator -- `Cascade.reaches()` -- the state
   * is a question about the element it is on and nothing else, so only that
   * element is re-matched, and its children are forced only if its style
   * changed, which is what carries an inherited `color` down. A sheet with
   * `.panel:focus-within .title` gets the class-change answer.
   *
   * @param node - The element whose state changed.
   * @param state - The state.
   */
  touchState(node: StyleTarget, state: StyleState): void {
    if (this.#cascade.reaches(state)) {
      this.touchClasses(node);
    } else {
      this.#alone.add(node);
    }
  }

  /**
   * A child was added to or removed from an element.
   *
   * This invalidates *sideways*, which is the case that is easy to forget and
   * visible immediately when wrong: `:nth-child()` and the sibling combinators
   * mean inserting a child changes what its siblings match, and none of those
   * siblings changed in any way an element-level check would see.
   *
   * Only when a sheet says so (SIG-1339). `Cascade.readsPosition()` is false for
   * every sheet the framework ships, and then a child going in or out changes
   * what no sibling matches: the children that have to be resolved are the ones
   * this restyler has not resolved under this parent -- a new one, or one moved
   * from another -- or one put into a parent again since, which is what an element
   * written to while it was out of every tree needs. The rest keep their styles. Scrolling a list one row
   * restyled every row of it before, which was the larger half of what a key cost
   * a prompt with a window of rows.
   *
   * @param parent - The element whose children changed.
   */
  touchChildren(parent: StyleTarget): void {
    if (this.#cascade.readsPosition()) {
      this.#markSubtree(parent);
      return;
    }
    for (const child of parent.children ?? []) {
      if (this.#under.get(child) !== parent || this.#attached.get(child) !== attachCount(child)) {
        this.#markSubtree(child);
      }
    }
  }

  /** The stylesheets changed. Everything is stale. */
  touchSheets(): void {
    this.#all = true;
  }

  /**
   * What the media queries are asked about changed.
   *
   * Everything is stale: a rule that was inside `@media (min-width: 100)` may now
   * apply or may now not, and which elements those are is exactly the question a
   * full re-match answers.
   *
   * Called `touchSize()` until a capability reply became a second thing that
   * moves the media context -- a colour level refined from what the terminal said
   * about itself. The body never changed and the rename is the point: a doc
   * reading "the media context changed" under a method called `touchSize` is a
   * correct comment turned false by what grew around it, which is the one failure
   * nothing in a build catches.
   */
  touchMedia(): void {
    this.#all = true;
  }

  /**
   * Settles everything marked since the last call.
   *
   * One walk, in document order, and the prop fast path is a branch inside it
   * rather than a pass after it. A pass afterwards cannot be right: a prop that
   * sets an inherited property changes every descendant, and by then the walk
   * that would have carried it down has already finished.
   *
   * @param root - The root of the tree.
   * @returns What needs laying out and what needs painting.
   */
  update(root: StyleTarget): Update {
    // nothing marked, and the walk below would visit nothing and say nothing: an
    // incremental restyler goes only where something is marked, and the root has a
    // style already. What it would build to say so -- three sets, a route and a
    // stack, and three sets over the ones it emptied -- was most of what a frame
    // with nothing dirty cost (SIG-1338)
    if (
      this.#incremental &&
      !this.#all &&
      this.#style.size === 0 &&
      this.#props.size === 0 &&
      this.#alone.size === 0 &&
      this.#styles.has(root)
    ) {
      return NO_UPDATE;
    }

    const layout = new Set<StyleTarget>();
    const paint = new Set<StyleTarget>();
    const settled = new Set<StyleTarget>();
    const wanted = this.#all ? undefined : this.#style;
    const alone = this.#alone;
    // where the walk goes when it is not forced to go everywhere: from a parent,
    // the children with something marked at or under them. `undefined` is the
    // whole tree, which is what a stale cascade, a tree with no parent pointers
    // and a restyler nobody promised to feed all need
    const route = wanted === undefined || !this.#incremental ? undefined : this.#route(root);

    let restyled = 0;

    // document order, because a child's inherited values come from its
    // parent's *resolved* style and the parent has to have been resolved first
    //
    // an explicit stack rather than a call per level, so a tree is as deep as memory
    // allows. The walk overflowed at about 3,900 levels, past where layout gives
    // out but ahead of it in a frame, so a tree that deep got the engine's message
    // and not layout's (SIG-776). Children are pushed last to first so that they
    // pop in document order
    const stack: { forced: boolean; node: StyleTarget; parent: Style | undefined }[] = [
      { forced: false, node: root, parent: undefined },
    ];
    for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
      const { forced, node, parent } = frame;
      const restyle = forced || wanted === undefined || wanted.has(node) || alone.has(node);
      const before = this.#styles.get(node);
      let style = before;
      let changed: readonly PropertyName[] = [];

      if (restyle || style === undefined) {
        style = this.#resolve(node, parent);
        restyled++;
        changed = before === undefined ? ALL : difference(before, style);
        if (before !== undefined && changed.length === 0) {
          style = this.#kept(node, before, style);
        }
        settled.add(node);
      } else if (this.#props.has(node)) {
        // the fast path: the kept result answers again, with no selector
        // matched and nothing else touched
        style = applyProps(this.#results.get(node) as CascadeResult, node.props ?? {}, parent);
        this.#styles.set(node, style);
        changed = difference(before as Style, style);
        if (changed.length === 0) {
          style = this.#kept(node, before as Style, style);
        }
        settled.add(node);
      }

      if (changed.length > 0) {
        paint.add(node);
        if (changed.some((property) => LAYOUT_PROPERTIES.has(property))) {
          layout.add(node);
        }
      }

      // What a child reads from its parent is every inherited property, plus
      // any property it wrote `inherit` on -- and `inherit` works on a
      // property that does *not* inherit by default, which is the whole
      // reason to write it. So "did an inherited property change" is the
      // wrong question: `width: inherit` on a child reads a parent `width`
      // that is not in INHERITED, and a chain of them reads it two levels
      // down.
      //
      // The right question is whether this node's descendants are already
      // going to be re-resolved anyway. They are when everything is stale,
      // and when this node was marked -- `#markSubtree()` marks a subtree,
      // not a node. Otherwise -- a node reached because its own parent forced
      // it, one that took the prop path, or one `touchState()` re-matched
      // alone -- nothing has marked the children, and anything having changed
      // is the answer, because which
      // properties a child reads through `inherit` is not visible from here.
      //
      // The precise version records, per element, the properties it resolved
      // from an `inherit` keyword, and forces only children whose set the
      // change intersects. That is the optimization to reach for if a profile
      // ever asks; it is not free, since the cascade would have to report
      // which declaration won each property, and this costs nothing at all on
      // a leaf, which is where a prop write usually lands.
      const covered = wanted === undefined || wanted.has(node);
      const force = !covered && changed.length > 0;

      // an idle frame stops here: a node nothing is marked under has no child
      // worth visiting, which is what makes the walk cost the marks and not the
      // tree. A forced node still visits every child, because what a child reads
      // from its parent is not visible from here
      const next = force || route === undefined ? node.children : route.get(node);
      if (next !== undefined) {
        for (let i = next.length - 1; i >= 0; i--) {
          stack.push({ forced: force, node: next[i] as StyleTarget, parent: style });
        }
      }
    }

    this.#style = new Set();
    this.#props = new Set();
    this.#alone = new Set();
    this.#all = false;

    return { layout, paint, restyled, settled };
  }

  /**
   * For each element with something marked under it, the children to descend into.
   *
   * Built by climbing from every marked element to the root, which is
   * proportional to the marks and their depth and is the whole of why a frame
   * with nothing dirty costs the same at any tree size. A climb that does not end
   * at `root` returns `undefined` and the caller walks everything, which is the
   * old answer: it is how a marked element that is not under this root -- or a
   * `StyleTarget` literal that carries children and no `parent` -- is handled
   * without this having to tell the two apart.
   *
   * @param root - The root the walk starts from.
   * @returns The children to visit per parent, or `undefined` for the whole tree.
   */
  #route(root: StyleTarget): Map<StyleTarget, StyleTarget[]> | undefined {
    const route = new Map<StyleTarget, StyleTarget[]>();
    const linked = new Set<StyleTarget>();

    const climb = (marked: StyleTarget): boolean => {
      let node = marked;
      while (node !== root && !linked.has(node)) {
        const above = node.parent;
        if (above === undefined) {
          return false;
        }
        linked.add(node);
        const list = route.get(above);
        if (list) {
          list.push(node);
        } else {
          route.set(above, [node]);
        }
        node = above;
      }
      return true;
    };

    for (const group of [this.#style, this.#props, this.#alone]) {
      for (const node of group) {
        if (!climb(node)) {
          return undefined;
        }
      }
    }

    return route;
  }

  /**
   * Drops an element and its subtree from the cache.
   *
   * Called when an element is unmounted. Nothing can discover this on its own:
   * the caches are keyed by element identity, `touchChildren()` is handed the
   * parent, and by the time it is called the child is already gone from
   * `parent.children` -- so an unmounted subtree would stay reachable for the
   * life of the `Restyler`, which in a long-running TUI is a leak.
   *
   * It is also a correctness fix and not only a tidiness one: the "never
   * resolved" branch in `update()` is what catches an element with no cached
   * style, and it does not fire for an element object that was detached and
   * then reinserted somewhere else -- that one keeps the style it resolved to
   * under its old parent.
   *
   * @param node - The element that was removed.
   */
  forget(node: StyleTarget): void {
    const stack = [node];
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      this.#results.delete(at);
      this.#styles.delete(at);
      this.#under.delete(at);
      this.#attached.delete(at);
      this.#style.delete(at);
      this.#props.delete(at);
      this.#alone.delete(at);
      for (const child of at.children ?? []) {
        stack.push(child);
      }
    }
  }

  /**
   * Settles which `Style` an element holds after it was resolved again: the one
   * it had when the new one says the same thing, and the new one when it does not
   * (SIG-1339).
   *
   * A style's identity is what "nothing changed" is read from -- an element's
   * wrapped text is kept while its `style` is the same object -- and a resolve
   * builds a new object whether or not anything in it moved. So a class change
   * that restyled a subtree, or a child added to a list that restyled every row of
   * it, threw away the measurement of every text in it, though not one of them
   * came out different. `difference()` is the wrong question to ask here: it reads
   * an easing, a transition list and anything else that is not a length as equal
   * when it is only the same shape, which is right for deciding what to repaint
   * and wrong for deciding that a style may be discarded. `same()` compares every
   * property to the end.
   *
   * Called only where `difference()` found nothing, which is the cheap half of the question.
   *
   * @param node - The element.
   * @param before - What it held.
   * @param style - What it resolved to, already stored.
   * @returns The style the element holds, which is also what `styleOf()` answers.
   */
  #kept(node: StyleTarget, before: Style, style: Style): Style {
    if (before !== style && same(before, style)) {
      this.#styles.set(node, before);
      return before;
    }
    return style;
  }

  /** Resolves one element and keeps both halves of the answer. */
  #resolve(node: StyleTarget, parent: Style | undefined): Style {
    const result = this.#cascade.resolveSheets(node, parent);
    this.#results.set(node, result);
    this.#under.set(node, node.parent);
    this.#attached.set(node, attachCount(node));
    const style = node.props ? applyProps(result, node.props, parent) : result.style;
    this.#styles.set(node, style);
    return style;
  }

  #markSubtree(node: StyleTarget): void {
    // a loop, for the reason `update()` is one: a subtree is marked in whole
    const stack = [node];
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      this.#style.add(at);
      const children = at.children ?? [];
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i] as StyleTarget);
      }
    }
  }

  #markSiblings(node: StyleTarget): void {
    for (const sibling of node.parent?.children ?? []) {
      if (sibling !== node) {
        this.#markSubtree(sibling);
      }
    }
  }
}

/**
 * Whether two styles hold the same value for every property, to the end.
 *
 * `difference()` stops at one level for an object with a `type` and a `value`,
 * which is a length and is all it was written for; an easing is `{ kind, points }`
 * and a transition list is an array, and both read as equal to it whatever they
 * hold. This is the strict one, for a decision that may not be wrong in that
 * direction.
 *
 * @param before - The old style.
 * @param after - The new style.
 * @returns Whether no property differs.
 */
function same(before: Style, after: Style): boolean {
  for (const property of PROPERTY_NAMES) {
    if (!equal(before[property], after[property])) {
      return false;
    }
  }
  return true;
}

/** Whether two values are the same, looking inside an object or an array. */
function equal(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) {
    return false;
  }
  for (const key of keys) {
    if (!Object.hasOwn(b, key) || !equal((a as never)[key], (b as never)[key])) {
      return false;
    }
  }
  return true;
}

/** Every property, for the first time an element is resolved. */
const ALL: readonly PropertyName[] = PROPERTY_NAMES;

/**
 * Which properties two styles disagree about.
 *
 * Compared by value rather than by identity: a `Length` is an object, and two
 * resolutions of `width: 4` produce two equal objects. Comparing by identity
 * would report every property as changed on every restyle, which would make the
 * dirty bits mean nothing.
 *
 * @param before - The old style.
 * @param after - The new style.
 * @returns The properties that differ.
 */
export function difference(before: Style, after: Style): PropertyName[] {
  const out: PropertyName[] = [];

  for (const property of PROPERTY_NAMES) {
    const a = before[property];
    const b = after[property];
    if (a === b) {
      continue;
    }
    // the only non-primitive a style holds is a Length, which is four shapes of
    // `{ type, value? }` -- shallow is enough and `JSON.stringify` on a hot
    // path is not
    if (
      typeof a === 'object' &&
      typeof b === 'object' &&
      a !== null &&
      b !== null &&
      (a as { type: string }).type === (b as { type: string }).type &&
      (a as { value?: number }).value === (b as { value?: number }).value
    ) {
      continue;
    }
    out.push(property);
  }

  return out;
}
