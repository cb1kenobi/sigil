import { layoutTreeInto } from '../../src/layout/flex.js';
import { LayoutState, relayoutTree } from '../../src/layout/incremental.js';
import { layoutTree, type LayoutNode, type LayoutResult } from '../../src/layout/index.js';
import { declare, type Declarations } from '../../src/style/declare.js';
import { stringWidth } from '../../src/width/index.js';
import { wrap } from '../../src/wrap/index.js';
import { CORPUS_SHAPE, generate, randomDeclarations, randomText, type Spec } from './random.js';
import { builders } from './tree.js';

/**
 * A tree that can be edited, and a way to say that an incremental layout of it is the layout
 * (SIG-771).
 *
 * `relayoutTree()` is an optimization with one correct answer, which is what `layoutTree()` says
 * about the same tree after the same edits -- so there is no oracle to build and none to disagree
 * with. This is the edit half: nodes that can change in the ways an element does (a text, a style,
 * a child list, a scroll offset), and the **marks** an element would have recorded for each. Marking
 * is where an incremental layout is trusted, so it is done exactly as the element tree does it
 * and no more generously: a text edit marks the text and nothing above it.
 */

const pieces = { declare, stringWidth, wrap };
const { text: makeText } = builders(pieces);

/** A node of a tree an edit can change. */
export interface Editable extends LayoutNode {
  children: Editable[] | undefined;
  /** What it declares, which a style edit replaces. */
  declarations: Declarations;
  /** The text it measures, for a leaf that does. */
  content: string | undefined;
}

/** One kind of change, for counting what a sweep reached. */
export type EditKind = 'append' | 'move' | 'remove' | 'scroll' | 'style' | 'text';

export const EDIT_KINDS: readonly EditKind[] = [
  'append',
  'move',
  'remove',
  'scroll',
  'style',
  'text',
];

/**
 * Builds an editable tree from the data a generator drew.
 *
 * @param spec - The tree.
 * @returns Its root.
 */
export function editable(spec: Spec): Editable {
  const node: Editable = {
    children: undefined,
    content: spec.text,
    declarations: spec.declarations,
    style: declare(spec.declarations),
  };
  if (spec.text === undefined) {
    node.children = spec.children.map(editable);
  } else {
    measureOf(node);
  }
  return node;
}

/** Makes a text node measure the content and style it has now. */
function measureOf(node: Editable): void {
  const inner = makeText(node.content ?? '', node.declarations);
  node.style = inner.style;
  node.measure = (width) => (inner.measure as NonNullable<typeof inner.measure>)(width);
}

/**
 * Gives a text node other content, as a text element's `setText()` does.
 *
 * @param node - The text node.
 * @param content - What it says now.
 */
export function setContent(node: Editable, content: string): void {
  node.content = content;
  measureOf(node);
}

/**
 * Gives a node other declarations, as a style change does.
 *
 * @param node - The node.
 * @param declarations - What it declares now.
 */
export function restyle(node: Editable, declarations: Declarations): void {
  node.declarations = declarations;
  if (node.content !== undefined) {
    measureOf(node);
  } else {
    node.style = declare(declarations);
  }
}

/** Every node of a tree, in document order. */
export function nodesOf(root: Editable): Editable[] {
  const out: Editable[] = [];
  const walk = (node: Editable): void => {
    out.push(node);
    for (const child of node.children ?? []) {
      walk(child);
    }
  };
  walk(root);
  return out;
}

/** What an edit marked: the nodes, and whether it was their own style that changed. */
export type Changes = Map<LayoutNode, boolean>;

/** The parent of each node of a tree, as `parentOf` is asked for it. */
export function parents(root: Editable): (node: LayoutNode) => LayoutNode | undefined {
  const table = new Map<LayoutNode, LayoutNode>();
  for (const node of nodesOf(root)) {
    for (const child of node.children ?? []) {
      table.set(child, node);
    }
  }
  return (node) => table.get(node);
}

/**
 * One random edit, made to the tree and recorded in `changes`.
 *
 * @param root - The tree.
 * @param random - The seeded source.
 * @param changes - Where the marks go.
 * @returns What was done, or `undefined` where the draw had nothing to do it to.
 */
export function edit(root: Editable, random: () => number, changes: Changes): EditKind | undefined {
  const all = nodesOf(root);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const kind = pick(EDIT_KINDS);
  const mark = (node: LayoutNode, style: boolean): void => {
    changes.set(node, (changes.get(node) ?? false) || style);
  };

  if (kind === 'text') {
    const texts = all.filter((node) => node.content !== undefined);
    if (texts.length === 0) {
      return undefined;
    }
    const node = pick(texts);
    setContent(node, randomText(random));
    mark(node, false);
    return kind;
  }

  if (kind === 'style') {
    const node = pick(all.slice(1));
    if (!node) {
      return undefined;
    }
    restyle(node, randomDeclarations(random, CORPUS_SHAPE, node.children !== undefined));
    mark(node, true);
    return kind;
  }

  if (kind === 'scroll') {
    const clipping = all.filter((node) => node.style.overflow !== 'visible');
    if (clipping.length === 0) {
      return undefined;
    }
    const node = pick(clipping);
    node.scroll = { x: Math.floor(random() * 4), y: Math.floor(random() * 6) };
    mark(node, false);
    return kind;
  }

  const holders = all.filter((node) => node.children !== undefined);
  if (kind === 'append') {
    const parent = pick(holders);
    const spec = generate(random, { breadth: 2, depth: Math.floor(random() * 3), relative: true });
    const child = editable(spec);
    const list = parent.children as Editable[];
    list.splice(Math.floor(random() * (list.length + 1)), 0, child);
    parent.children = [...list];
    mark(parent, false);
    return kind;
  }

  if (kind === 'remove') {
    const parent = pick(holders.filter((node) => (node.children?.length ?? 0) > 0));
    if (!parent) {
      return undefined;
    }
    const list = [...(parent.children as Editable[])];
    list.splice(Math.floor(random() * list.length), 1);
    parent.children = list;
    mark(parent, false);
    return kind;
  }

  // move: out of one parent and into another that is not beneath it
  const from = pick(holders.filter((node) => (node.children?.length ?? 0) > 0));
  if (!from) {
    return undefined;
  }
  const mover = pick(from.children as Editable[]);
  const beneath = new Set(nodesOf(mover));
  const targets = holders.filter((node) => !beneath.has(node));
  const to = pick(targets);
  from.children = (from.children as Editable[]).filter((child) => child !== mover);
  const into = [...(to.children as Editable[])];
  into.splice(Math.floor(random() * (into.length + 1)), 0, mover);
  to.children = into;
  mark(from, false);
  mark(to, false);
  return kind;
}

/**
 * The first place two laid-out trees differ, or `undefined` where they are one tree.
 *
 * @param a - One result.
 * @param b - The other.
 * @param path - Where this is, for the message.
 * @returns A description of the first difference.
 */
export function differ(a: LayoutResult, b: LayoutResult, path = 'root'): string | undefined {
  if (a.node !== b.node) {
    return `${path}: not the same node`;
  }
  for (const key of ['box', 'content'] as const) {
    const one = a[key];
    const two = b[key];
    if (
      one.x !== two.x ||
      one.y !== two.y ||
      one.width !== two.width ||
      one.height !== two.height
    ) {
      return `${path}: ${key} is ${JSON.stringify(one)} where a whole layout has ${JSON.stringify(two)}`;
    }
  }
  if (a.children.length !== b.children.length) {
    return `${path}: ${a.children.length} children where a whole layout has ${b.children.length}`;
  }
  for (const [index, child] of a.children.entries()) {
    const found = differ(child, b.children[index] as LayoutResult, `${path}.${index}`);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** What one edited layout was, for counting what a sweep reached. */
export type Took = 'cold' | 'partial' | 'whole';

/** A sequence of edits against a tree and a state that is trying to keep up with them. */
export interface Run {
  /** What each batch of edits was laid out as. */
  took: Took[];
  /** The first disagreement with a whole layout, with the batch that caused it. */
  failure?: string;
  /** What kinds of edit were made. */
  made: Set<EditKind>;
  /** How many subtrees a layout handed back as they were, which is the part that can be wrong. */
  reused: number;
}

/**
 * Edits a tree again and again, laying it out incrementally each time and a whole layout beside it.
 *
 * @param spec - The tree to start from.
 * @param random - The seeded source.
 * @param size - The space to lay it out in.
 * @param steps - How many batches of edits.
 * @returns What happened, and where the two layouts first parted.
 */
export function run(
  spec: Spec,
  random: () => number,
  size: { height?: number; width: number },
  steps: number
): Run {
  const root = editable(spec);
  const state = new LayoutState();
  const out: Run = { made: new Set(), reused: 0, took: [] };

  layoutTreeInto(root, size, state);
  for (let step = 0; step < steps; step++) {
    const changes: Changes = new Map();
    const batch = 1 + Math.floor(random() * 3);
    for (let i = 0; i < batch; i++) {
      const done = edit(root, random, changes);
      if (done) {
        out.made.add(done);
      }
    }
    if (changes.size === 0) {
      continue;
    }

    const relaid = relayoutTree(state, root, size, changes, parents(root));
    let result: LayoutResult;
    if (relaid) {
      result = relaid.result;
      out.reused += state.reuse?.count ?? 0;
      out.took.push(
        relaid.starts.length === 1 && relaid.starts[0] === relaid.result ? 'whole' : 'partial'
      );
    } else {
      result = layoutTreeInto(root, size, state);
      out.took.push('cold');
    }

    const found = differ(result, layoutTree(root, size));
    if (found !== undefined) {
      out.failure = `after step ${step} (${[...changes].map(([, style]) => (style ? 'style' : 'content')).join(', ')}): ${found}`;
      return out;
    }
  }
  return out;
}
