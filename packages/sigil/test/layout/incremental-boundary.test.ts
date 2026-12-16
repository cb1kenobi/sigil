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
});
