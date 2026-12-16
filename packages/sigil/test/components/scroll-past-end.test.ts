import { strip } from '../../src/ansi/index.js';
import { DataTable } from '../../src/components/data-table.js';
import { DiffView } from '../../src/components/diff-view.js';
import { ListView } from '../../src/components/list-view.js';
import { MarkdownViewer } from '../../src/components/markdown-viewer.js';
import { createPager } from '../../src/components/pager.js';
import { scrollControl } from '../../src/components/scroll-box.js';
import { type Element, renderToLines } from '../../src/element/index.js';
import { flush, State } from '../../src/signals/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { describe, expect, it } from 'vitest';

/**
 * The components that scroll themselves, and that none of them can be left drawing
 * nothing past the end of their content (SIG-764).
 *
 * `ScrollBox` keeps its own offset in range after a layout (SIG-750), and every
 * component here is one underneath, so what is asserted is that each ends in range
 * rather than carrying a viewport of its own that does not. Which clamp does it
 * differs. The four that scroll past the end, or whose content shrank in a
 * component with no clamp of its own, are `keepInRange()`'s and fail without it. The
 * two where a list's rows shrank are `rekey()`'s own clamp and pass either way; they
 * are here so that the day `rekey()` stops clamping, the box's rule is what answers.
 * The rows are numbered, so a blank view is a view with none of them in it.
 */

/** The box as drawn, colour taken off and the right edge trimmed. */
function drawn(host: Element, height: number, width = 24): string[] {
  return renderToLines(host, { cascade: themedCascade(), colorLevel: 0, height, width }).map(
    (line) => strip(line).trimEnd()
  );
}

/** The scroll box's viewport, wherever it sits under a component. */
function viewportOf(host: Element): Element {
  const find = (at: Element): Element | undefined => {
    const control = scrollControl(at);
    if (control) {
      return control.viewport;
    }
    for (const child of at.children) {
      const found = find(child);
      if (found) {
        return found;
      }
    }
    return undefined;
  };
  const found = find(host);
  if (!found) {
    throw new Error('Expected the component to hold a scroll box');
  }
  return found;
}

const names = (count: number): string[] => Array.from({ length: count }, (_, i) => `r${i}`);

describe('a component that scrolls itself and is left past the end of its content (SIG-764)', () => {
  it('should not draw a blank list view when its items shrank under the offset', () => {
    const items = new State(names(30));
    const host = ListView({ items, props: { height: 5, width: 24 }, scrollbar: false });
    drawn(host, 5);
    viewportOf(host).scrollTo(0, 25);
    expect(drawn(host, 5).join('\n')).toContain('r29');

    items.set(names(12));
    flush();
    const rows = drawn(host, 5).filter((line) => line.length > 0);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.at(-1)).toContain('r11');
  });

  it('should not draw a blank list view when scrollTo() was given a number past the end', () => {
    const host = ListView({ items: names(30), props: { height: 5, width: 24 }, scrollbar: false });
    drawn(host, 5);
    viewportOf(host).scrollTo(0, 100000);
    const rows = drawn(host, 5).filter((line) => line.length > 0);
    expect(rows.at(-1)).toContain('r29');
  });

  it('should not draw a blank data table when its rows shrank under the offset', () => {
    interface Row {
      id: number;
      name: string;
    }
    const make = (count: number): Row[] =>
      Array.from({ length: count }, (_, i) => ({ id: i, name: `r${i}` }));
    const rows = new State(make(30));
    const host = DataTable<Row, number>({
      ascii: false,
      columns: [{ header: 'NAME', key: 'name' }],
      key: (row) => row.id,
      props: { height: 6, width: 24 },
      rows,
      scrollbar: false,
    });
    drawn(host, 6);
    viewportOf(host).scrollTo(0, 25);
    expect(drawn(host, 6).join('\n')).toContain('r29');

    rows.set(make(10));
    flush();
    const lines = drawn(host, 6).filter((line) => line.length > 0);
    expect(lines.at(-1)).toContain('r9');
  });

  it('should not draw a blank pager when its filter hid the lines it was scrolled to', () => {
    const pager = createPager({
      content: Array.from({ length: 40 }, (_, i) => (i < 5 ? `keep ${i}` : `skip ${i}`)),
      props: { height: 6, width: 24 },
    });
    drawn(pager.element, 6);
    viewportOf(pager.element).scrollTo(0, 100000);
    expect(drawn(pager.element, 6).join('\n')).toContain('skip 39');

    pager.filter('keep');
    const lines = drawn(pager.element, 6);
    expect(lines.join('\n')).toContain('keep 4');
  });

  it('should not draw a blank markdown viewer when the document shrank under the offset', () => {
    const long = Array.from({ length: 40 }, (_, i) => `paragraph ${i}`).join('\n\n');
    const source = new State(long);
    const host = MarkdownViewer({ scrollbar: false, source, props: { height: 6, width: 24 } });
    drawn(host, 6);
    viewportOf(host).scrollTo(0, 100000);
    expect(drawn(host, 6).join('\n')).toContain('paragraph 39');

    source.set('short one\n\nshort two');
    flush();
    expect(drawn(host, 6).join('\n')).toContain('short two');
  });

  it('should not draw a blank diff view when its content shrank under the offset', () => {
    const side = (mark: string, count: number): string =>
      Array.from({ length: count }, (_, i) => `${mark}${i}`).join('\n') + '\n';
    const content = new State({ new: side('y', 40), old: side('x', 40) });
    const host = DiffView({
      ascii: false,
      content,
      lineNumbers: false,
      props: { height: 6, width: 24 },
      scrollbar: false,
    });
    drawn(host, 6);
    viewportOf(host).scrollTo(0, 100000);
    expect(drawn(host, 6).join('\n')).toContain('y39');

    content.set({ new: side('y', 2), old: side('x', 2) });
    flush();
    const lines = drawn(host, 6).filter((line) => line.length > 0);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).toContain('y1');
  });
});
