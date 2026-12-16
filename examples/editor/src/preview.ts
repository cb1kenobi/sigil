/**
 * The Markdown preview: the source drawn by `MarkdownViewer` in a scroll box,
 * built again as it is typed.
 *
 * The viewer builds only the part of the document in view, and reads only the
 * part of the Markdown a key changed, so what a key costs is a screenful and the
 * work that is left over the whole document, which is a fraction of what reading
 * it again was. This is what a preview used to wait for a pause over 16 kB for,
 * and refuse past 256 kB.
 */

import { highlightCode, type ScrollControl, scrollControl } from '@ttylabs/sigil/components';
import { MarkdownViewer } from '@ttylabs/sigil/components/markdown-viewer';
import type { Element } from '@ttylabs/sigil/element';
import { createEffect } from '@ttylabs/sigil/renderer';
import type { Computed } from '@ttylabs/sigil/signals';

export interface PreviewProps {
  /** The Markdown to draw, or `undefined` when there is nothing to preview. */
  readonly source: Computed<string | undefined>;
  /** Which document it is, so that switching to another scrolls back to the top. */
  readonly subject: Computed<string | undefined>;
}

/**
 * The longest source previewed at all, in UTF-16 code units.
 *
 * It is no longer about the element count: the viewer draws a screenful of any
 * document, and no longer about the parse, which reads what a key changed
 * (SIG-839). What a key still costs is the work that is linear in the document
 * and is not the parse -- chiefly describing every piece of it for the viewer,
 * which is `markdownParts()` -- so this is where that stops being a keystroke.
 * The number and what it was measured at are under "A text editor with a
 * Markdown preview" in `examples/AGENTS.md`.
 */
export const MAX_PREVIEW: number = 4 * 1024 * 1024;

/**
 * Builds the preview.
 *
 * @param props - The source, and which document it is.
 * @returns The scroll box, which takes the focus to scroll with the keys.
 */
export function Preview(props: PreviewProps): Element {
  const host = MarkdownViewer({
    // a code block in a README is highlighted by the lexer the source is
    highlight: highlightCode,
    props: { class: 'preview', 'flex-grow': 1, 'min-height': 0 },
    source: () => {
      const source = props.source.get();
      return source !== undefined && source.length > MAX_PREVIEW
        ? `*Too long to preview: ${Math.round(source.length / 1024)} kB, past ${MAX_PREVIEW / 1024} kB.*`
        : source;
    },
  });
  const control: ScrollControl = scrollControl(host) as ScrollControl;

  /** The document the preview last drew, so that only a new one scrolls to the top. */
  let shown: string | undefined;
  createEffect(() => {
    const source = props.source.get();
    const subject = props.subject.get();
    // a preview put away has drawn nothing, so the same document shown again
    // starts from the top, as a document opened does
    const next = source === undefined ? undefined : subject;
    if (next !== shown) {
      control.viewport.scrollTo(0, 0);
    }
    shown = next;
  });

  return host;
}
