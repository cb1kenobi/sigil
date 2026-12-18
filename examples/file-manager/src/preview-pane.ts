/**
 * The preview column: whatever `readPreview()` read, drawn in a scroll box at the
 * size the layout gave it.
 *
 * Shared by both roots, as a component each of them names -- `<PreviewPane />` in
 * JSX and `<${PreviewPane} />` in the tag -- because it is built from elements
 * and effects and a template would say nothing about it. The git client's diff
 * pane is the same shape for the same reason.
 *
 * `markdownView()` folds for a width it is told and `imageView()` is best asked for
 * a size, so the pane learns its size from the scroll box's `onResize` and builds
 * its rows again when the size or the preview changes. Text is not folded: a line
 * is cut at the pane's edge, the way a pager shows code, and a tab is spaces to the
 * next stop of four.
 */

import { entryClass, entryLabel } from './common.ts';
import type { PreviewFor } from './preview.ts';
import {
  highlightCode,
  ScrollBox,
  type ScrollControl,
  scrollControl,
} from '@ttylabs/sigil/components';
import { codeView } from '@ttylabs/sigil/components/code-view';
import { imageView } from '@ttylabs/sigil/components/image';
import { markdownView } from '@ttylabs/sigil/components/markdown';
import { box, type Element, printable, text } from '@ttylabs/sigil/element';
import { createEffect } from '@ttylabs/sigil/renderer';
import { untrack } from '@ttylabs/sigil/signals';

export interface PreviewPaneProps {
  /** What to show. */
  readonly preview: () => PreviewFor;
}

/**
 * Builds the preview pane.
 *
 * @param props - The preview.
 * @returns The scroll box, which is what takes the focus to be scrolled.
 */
export function PreviewPane(props: PreviewPaneProps): Element {
  const { preview } = props;
  const body = box({ class: 'preview-body', 'flex-direction': 'column' });
  let width = 0;
  let height = 0;
  let shown = '';
  let control: ScrollControl | undefined;

  /** A row of prose the full width of the pane, cut rather than wrapped. */
  const line = (value: string, className = ''): Element =>
    text(printable(value), {
      class: className,
      'flex-shrink': 0,
      'text-overflow': 'ellipsis',
      'white-space': 'pre',
      width,
    });

  const build = (what: PreviewFor): void => {
    const rows: Element[] = [];
    const shownNow = what.preview;
    switch (shownNow.kind) {
      case 'note': {
        rows.push(line(shownNow.note, shownNow.role === 'error' ? 'sigil-error' : 'sigil-muted'));
        break;
      }
      case 'directory': {
        if (!shownNow.entries.length) {
          rows.push(line(shownNow.total ? '' : 'An empty directory', 'sigil-muted'));
        }
        for (const entry of shownNow.entries) {
          rows.push(line(entryLabel(entry), entryClass(entry)));
        }
        if (shownNow.total > shownNow.entries.length) {
          rows.push(
            line(`... and ${shownNow.total - shownNow.entries.length} more`, 'sigil-muted')
          );
        }
        break;
      }
      case 'text': {
        rows.push(
          codeView(shownNow.text, {
            gutter: true,
            highlight: highlightCode,
            lang: shownNow.lang,
            width,
          })
        );
        if (shownNow.cut) {
          rows.push(line('... the rest of the file is not shown', 'sigil-muted'));
        }
        break;
      }
      case 'markdown': {
        // the app's highlighter for the code blocks, which markdown leaves plain
        // unless it is handed one
        rows.push(markdownView(shownNow.text, { highlight: highlightCode, width }).element);
        if (shownNow.cut) {
          rows.push(line('... the rest of the file is not shown', 'sigil-muted'));
        }
        break;
      }
      case 'image': {
        // no larger than the picture, so a 16-pixel icon is not blown up to the
        // whole pane, and no larger than the pane, so it is seen whole without
        // scrolling; `contain` keeps its proportions inside both
        const { image } = shownNow;
        const view = imageView(image, {
          fit: 'contain',
          height: Math.max(1, Math.min(height, Math.ceil(image.height / 2))),
          width: Math.max(1, Math.min(width, image.width)),
        });
        rows.push(view.element);
        break;
      }
    }

    for (const child of body.children.slice()) {
      child.remove();
    }
    body.append(...rows);
    const viewport = control?.viewport;
    if (viewport && what.path !== shown) {
      viewport.scrollTo(0, 0);
    }
    shown = what.path;
  };

  const host = ScrollBox({
    children: () => body,
    // the size is the layout's: built again when it changes, before the frame
    // paints, and answered as a change so the frame lays the new rows out
    onResize: (given) => {
      control = given;
      const viewport = given.viewport;
      const nextWidth = viewport.content?.width ?? viewport.box?.width ?? 0;
      const nextHeight = viewport.box?.height ?? 0;
      if ((nextWidth === width && nextHeight === height) || nextWidth <= 0) {
        return false;
      }
      width = nextWidth;
      height = nextHeight;
      build(untrack(preview));
      return true;
    },
    props: { class: 'preview-pane', 'flex-grow': 1, 'min-height': 0 },
  });
  control = scrollControl(host);

  createEffect(() => {
    const what = preview();
    if (width > 0) {
      build(what);
    }
  });

  return host;
}
