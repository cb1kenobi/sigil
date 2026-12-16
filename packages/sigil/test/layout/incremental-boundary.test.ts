import { layoutTreeInto } from '../../src/layout/flex.js';
import { LayoutState, relayoutTree } from '../../src/layout/incremental.js';
import { layoutTree } from '../../src/layout/index.js';
import {
  type Changes,
  differ,
  editable,
  type Editable,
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
});
