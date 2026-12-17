import { layoutTreeInto } from '../../src/layout/flex.js';
import { LayoutState, relayoutTree } from '../../src/layout/incremental.js';
import { layoutTree } from '../../src/layout/index.js';
import { noteAttached } from '../../src/layout/node.js';
import {
  type Changes,
  differ,
  editable,
  type Editable,
  nodesOf,
  parents,
  restyle,
  setContent,
} from './incremental.js';
import type { Spec } from './random.js';
import { describe, expect, it } from 'vitest';

/**
 * Where an incremental layout stops, and what it hands back untouched (SIG-771).
 *
 * The differential says an incremental layout is the layout; these say it is also **less work**,
 * which a differential cannot, since a layout of everything agrees with itself.
 */

const SIZE = { height: 40, width: 40 };

/** A column of rows, each a fixed-size box holding a text. */
function transcript(rows: number): Spec {
  return {
    children: Array.from({ length: rows }, (_, i) => ({
      children: [{ children: [], declarations: {}, text: `row ${i} says hello` }] as Spec[],
      declarations: {
        'flex-direction': 'row',
        'flex-shrink': '0',
        height: '1',
        width: '40',
      },
    })),
    declarations: { 'flex-direction': 'column', height: '40', overflow: 'hidden', width: '40' },
  };
}

/** Lays a tree out, edits the text of a row, and lays it out again. */
function edited(rows: number, row: number, content: string) {
  const root = editable(transcript(rows));
  const state = new LayoutState();
  layoutTreeInto(root, SIZE, state);
  const leaf = (root.children as Editable[])[row]?.children?.[0] as Editable;
  setContent(leaf, content);
  const changes: Changes = new Map([[leaf, false]]);
  return { changes, leaf, root, state };
}

describe('an incremental layout', () => {
  it('should lay out nothing but the text where a text keeps the width it measured', () => {
    const { changes, leaf, root, state } = edited(200, 120, 'row 120 says hallo');
    const relaid = relayoutTree(state, root, SIZE, changes, parents(root));
    expect(relaid).toBeDefined();
    expect(relaid?.starts).toHaveLength(1);
    expect(relaid?.starts[0]?.node).toBe(leaf);
    expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
  });

  it('should hand back every row it did not touch when an edit climbs to the root', () => {
    const rows = 200;
    const root = editable(transcript(rows));
    const state = new LayoutState();
    layoutTreeInto(root, SIZE, state);
    // a row that changes the size of what it holds: the fixed-size row has to be asked again
    const row = (root.children as Editable[])[7] as Editable;
    restyle(row, { ...row.declarations, width: '30' });
    const changes: Changes = new Map([[row, true]]);
    const relaid = relayoutTree(state, root, SIZE, changes, parents(root));
    expect(relaid).toBeDefined();
    expect(state.reuse?.count ?? 0).toBeGreaterThanOrEqual(rows - 2);
    expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
  });

  it('should lay out again what was edited while it was out of the tree, once it is back', () => {
    const root = editable(transcript(12));
    const state = new LayoutState();
    layoutTreeInto(root, SIZE, state);
    const rows = root.children as Editable[];
    const row = rows[5] as Editable;
    const leaf = row.children?.[0] as Editable;

    // taken out, and laid out without it
    root.children = rows.filter((one) => one !== row);
    let changes: Changes = new Map([[root, false]]);
    expect(relayoutTree(state, root, SIZE, changes, parents(root))).toBeDefined();

    // edited while out, which nothing marks, and put back
    setContent(leaf, 'row 5 says something considerably longer than it did');
    root.children = rows;
    changes = new Map([[root, false]]);
    const relaid = relayoutTree(state, root, SIZE, changes, parents(root));
    expect(relaid).toBeDefined();
    expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
  });

  it('should lay out again what was taken out, edited and put back at its index before a layout', () => {
    // the root's last result still has the row at index 5, so its place says it never left:
    // the attach count is what says it did
    const root = editable(transcript(12));
    const state = new LayoutState();
    layoutTreeInto(root, SIZE, state);
    const rows = root.children as Editable[];
    const row = rows[5] as Editable;
    const leaf = row.children?.[0] as Editable;

    root.children = rows.filter((one) => one !== row);
    setContent(leaf, 'row 5 says something considerably longer than it did');
    root.children = rows;
    noteAttached(row);
    const relaid = relayoutTree(state, root, SIZE, new Map([[root, false]]), parents(root));
    expect(relaid).toBeDefined();
    expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
  });

  it('should start again when a node has been asked too many questions', () => {
    // a pane edge dragged across a column of rows: each width is a new question for every row,
    // asked of nodes the edit does not reach, so nothing drops the answers to the old ones
    const rows = 30;
    const root = editable({
      children: [
        { children: [], declarations: { 'flex-shrink': '0', width: '10' } },
        {
          children: Array.from({ length: rows }, (_, i) => ({
            children: [],
            declarations: {},
            text: `row ${i} has a few words in it`,
          })),
          declarations: { 'flex-direction': 'column', 'flex-grow': '1' },
        },
      ],
      declarations: { 'flex-direction': 'row', height: '40', width: '60' },
    });
    const state = new LayoutState();
    layoutTreeInto(root, SIZE, state);
    const side = (root.children as Editable[])[0] as Editable;
    const column = (root.children as Editable[])[1] as Editable;
    const leaf = (column.children as Editable[])[3] as Editable;
    let again = 0;
    let most = 0;
    for (let width = 11; width < 50; width++) {
      restyle(side, { ...side.declarations, width: String(width) });
      const relaid = relayoutTree(state, root, SIZE, new Map([[side, true]]), parents(root));
      let result;
      if (relaid) {
        result = relaid.result;
      } else {
        again++;
        result = layoutTreeInto(root, SIZE, state);
      }
      most = Math.max(most, state.cache.measured.get(leaf)?.length ?? 0);
      expect(differ(result, layoutTree(root, SIZE)), `at ${width}`).toBeUndefined();
    }
    expect(again, 'a layout from nothing').toBeGreaterThan(0);
    expect(most).toBeLessThan(15);
  });

  it('should stay incremental when a layout from nothing already asks a node many questions', () => {
    // a row that centers a text and a bordered column, again and again: each level asks the node
    // beneath it about one more width
    let inner: Spec = { children: [], declarations: {}, text: 'deep text' };
    for (let level = 0; level < 12; level++) {
      inner = {
        children: [
          { children: [], declarations: {}, text: 'x' },
          {
            children: [inner],
            declarations: { border: 'single', 'flex-direction': 'column' },
          },
        ],
        declarations: { 'align-items': 'center', 'flex-direction': 'row' },
      };
    }
    const spec = transcript(50);
    spec.children.push(inner);
    const root = editable(spec);
    const state = new LayoutState();
    layoutTreeInto(root, SIZE, state);
    // the premise: a layout from nothing has already asked some node more than the fixed floor
    const most = Math.max(
      ...nodesOf(root).map((node) => state.cache.measured.get(node)?.length ?? 0)
    );
    expect(most).toBeGreaterThan(12);
    const row = (root.children as Editable[])[25] as Editable;
    const leaf = row.children?.[0] as Editable;
    setContent(leaf, 'row 25 says hallo');
    const relaid = relayoutTree(state, root, SIZE, new Map([[leaf, false]]), parents(root));
    expect(relaid?.starts[0]?.node).toBe(leaf);
  });

  describe('beneath a box that is scrolled (SIG-1253)', () => {
    /** A message: a column of lines, which a word wider than the box makes a different width. */
    const message = (i: number): Spec => ({
      children: Array.from({ length: 4 }, (_, line) => ({
        children: [],
        declarations: {},
        text: `m${i} line ${line} says hello`,
      })),
      declarations: { 'flex-direction': 'column', 'flex-shrink': '0' },
    });
    const MESSAGES = 120;
    const WIDER = 'an-unbreakable-word-wider-than-the-rest-of-the-line 1';

    /** A column of messages in a box that clips and is scrolled to `scroll` rows. */
    function scrolled(scroll: number, inner?: Spec) {
      const spec: Spec = {
        children: [
          { children: [], declarations: { 'flex-shrink': '0' }, text: 'a banner above the list' },
          { children: [], declarations: { 'flex-shrink': '0' }, text: 'and another one' },
          {
            children: [
              ...(inner ? [inner] : []),
              ...Array.from({ length: MESSAGES }, (_, i) => message(i)),
            ],
            declarations: { 'flex-direction': 'column', 'flex-shrink': '0' },
          },
        ],
        declarations: { 'flex-direction': 'column', height: '40', overflow: 'hidden', width: '40' },
      };
      const root = editable(spec);
      root.scroll = { x: 0, y: scroll };
      const state = new LayoutState();
      layoutTreeInto(root, SIZE, state);
      const [banner, other, list] = root.children as [Editable, Editable, Editable];
      return { banner, list, other, root, state };
    }

    it('should hand back every message when an edit climbs above them, as it does with no scroll', () => {
      // a wider word is a different minimum, so the climb leaves the message -- and the column
      // above it, and with it every other message, is asked for again at the box it had. What a
      // scroll above them did to those results was the reason they were laid out again
      const handed: number[] = [];
      for (const scroll of [0, 30, 500]) {
        const { banner, list, other, root, state } = scrolled(scroll);
        const leaf = ((list.children as Editable[])[MESSAGES - 1] as Editable)
          .children?.[1] as Editable;
        setContent(leaf, WIDER);
        const relaid = relayoutTree(state, root, SIZE, new Map([[leaf, false]]), parents(root));
        expect(relaid, `scroll ${scroll}`).toBeDefined();
        expect(
          differ(relaid?.result as never, layoutTree(root, SIZE)),
          `scroll ${scroll}`
        ).toBeUndefined();
        handed.push(state.reuse?.count ?? 0);
        // and what was handed back is not moved again, which would have the walk that writes it
        // onto the elements go through it for nothing
        for (const one of [
          banner,
          other,
          ...(list.children as Editable[]).slice(0, MESSAGES - 1),
        ]) {
          const result = state.resultOf(one) as never;
          expect(state.reuse?.reused.has(result), `scroll ${scroll}`).toBe(true);
          expect(state.reuse?.moved.has(result), `scroll ${scroll}`).toBe(false);
        }
      }
      expect(handed[0]).toBeGreaterThanOrEqual(MESSAGES - 2 + 2);
      expect(handed).toEqual([handed[0], handed[0], handed[0]]);
    });

    it('should hand back what is beneath a box that scrolls inside the one being laid out again', () => {
      // a pane scrolled by six rows, in a column scrolled by thirty: what is inside it was moved
      // by both, once, and is where both put it when it is handed back
      const pane: Spec = {
        children: Array.from({ length: 30 }, (_, i) => message(i)),
        declarations: {
          'flex-direction': 'column',
          height: '10',
          overflow: 'hidden',
          'flex-shrink': '0',
        },
      };
      const { list, root, state } = scrolled(30, pane);
      const holder = (list.children as Editable[])[0] as Editable;
      holder.scroll = { x: 0, y: 6 };
      layoutTreeInto(root, SIZE, state);
      const leaf = ((list.children as Editable[]).at(-1) as Editable).children?.[0] as Editable;
      setContent(leaf, WIDER);
      const relaid = relayoutTree(state, root, SIZE, new Map([[leaf, false]]), parents(root));
      expect(relaid).toBeDefined();
      expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
      expect(state.reuse?.count ?? 0).toBeGreaterThanOrEqual(MESSAGES - 1);

      // and an edit inside the pane, which is laid out again with its rows handed back
      const inside = ((holder.children as Editable[]).at(-1) as Editable).children?.[2] as Editable;
      setContent(inside, WIDER);
      const again = relayoutTree(state, root, SIZE, new Map([[inside, false]]), parents(root));
      expect(again).toBeDefined();
      expect(differ(again?.result as never, layoutTree(root, SIZE))).toBeUndefined();
      expect(state.reuse?.count ?? 0).toBeGreaterThanOrEqual(28);
    });

    it('should hand back what comes after a scrolled box that was laid out again', () => {
      // the pane is placed again, because a wider word in it makes it measure differently, and
      // the messages after it are placed next in the same pass: what the pane's scroll moved its
      // own children by is not what is owed to its siblings, and one that is left over is a
      // sibling that is handed back in the wrong place, or laid out again for nothing
      const pane: Spec = {
        children: Array.from({ length: 30 }, (_, i) => message(i)),
        declarations: {
          'flex-direction': 'column',
          height: '10',
          overflow: 'hidden',
          'flex-shrink': '0',
        },
      };
      const { list, root, state } = scrolled(30, pane);
      const holder = (list.children as Editable[])[0] as Editable;
      holder.scroll = { x: 0, y: 6 };
      layoutTreeInto(root, SIZE, state);
      const inside = ((holder.children as Editable[]).at(-1) as Editable).children?.[2] as Editable;
      setContent(inside, WIDER);
      const relaid = relayoutTree(state, root, SIZE, new Map([[inside, false]]), parents(root));
      expect(relaid).toBeDefined();
      expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
      expect(state.reuse?.count ?? 0).toBeGreaterThanOrEqual(MESSAGES);
    });
  });

  describe('a change set that reaches most of a large tree (SIG-1253)', () => {
    /** Rows of `depth` boxes round `texts` texts: where each text edited is a branch of its own. */
    function rows(count: number, depth: number, texts: number): Spec {
      const row = (i: number): Spec => {
        let node: Spec = {
          children: Array.from({ length: texts }, (_, j) => ({
            children: [],
            declarations: {},
            text: `row ${i} text ${j}`,
          })),
          declarations: { 'flex-direction': 'column', 'flex-shrink': '0' },
        };
        for (let level = 0; level < depth; level++) {
          node = {
            children: [node],
            declarations: { 'flex-direction': 'column', 'flex-shrink': '0' },
          };
        }
        return node;
      };
      return {
        children: Array.from({ length: count }, (_, i) => row(i)),
        declarations: { 'flex-direction': 'column', height: '40', overflow: 'hidden', width: '40' },
      };
    }

    /** Edits the first text of `edited` rows, and says what a layout of that did. */
    function editedRows(count: number, depth: number, texts: number, edited: number) {
      const root = editable(rows(count, depth, texts));
      const state = new LayoutState();
      layoutTreeInto(root, SIZE, state);
      const changes: Changes = new Map();
      for (const row of (root.children as Editable[]).slice(0, edited)) {
        const leaf = nodesOf(row).find((node) => node.content !== undefined) as Editable;
        setContent(leaf, `${leaf.content} and a few more words`);
        changes.set(leaf, false);
      }
      return { relaid: relayoutTree(state, root, SIZE, changes, parents(root)), root, state };
    }

    it('should lay out from nothing where the changes make most of the tree dirty, however few they are', () => {
      // a hundred changes, one to a row of twenty boxes: nearly every node is on the way up from one
      const { relaid } = editedRows(120, 20, 1, 100);
      expect(relaid).toBeUndefined();
    });

    it('should stay incremental in a small tree however much of it is dirty', () => {
      // one text under forty boxes: more than a third of a tree of a hundred nodes is on the way
      // up from it, and a layout of that is too cheap to be worth giving up a part of
      const { relaid, root } = editedRows(1, 40, 1, 1);
      expect(relaid).toBeDefined();
      expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
    });

    it('should stay incremental where as many changes make a small share of the tree dirty', () => {
      const { relaid, root } = editedRows(120, 0, 8, 100);
      expect(relaid).toBeDefined();
      expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
    });
  });
});
