/**
 * What is inside an assistant's bubble: its reply drawn as Markdown, drawn again as
 * the reply grows.
 *
 * Shared by both roots, as a component each of them names -- `<AssistantBody />` in
 * JSX and `<${AssistantBody} />` in the tag -- because it is built from elements and
 * an effect, and a template would say nothing about it. The editor's preview and the
 * file manager's are the same shape for the same reason.
 *
 * `markdownView()` lays a document out for a width it is told: a code block is folded
 * to it and a table narrowed to it when the tree is built, so a bubble that has to
 * reflow when the window changes is one that builds the document again. The width is
 * the bubble's room, worked out from the transcript's by `bubbleRoom()`, and the body
 * is given that width as well, from the first piece of a reply to the last. A body as
 * wide as what had arrived so far was a bubble that widened with every word of its
 * first line, which is not how a reply should arrive: it grows down. The stylesheet's
 * `max-width` is the same fraction, which `bubbleRoom()` stays a column inside.
 */

import type { Assistant } from './chat.ts';
import { highlightCode } from '@ttylabs/sigil/components';
import { markdownView } from '@ttylabs/sigil/components/markdown';
import { box, type Element, text } from '@ttylabs/sigil/element';
import { createEffect } from '@ttylabs/sigil/renderer';
import { type State, untrack } from '@ttylabs/sigil/signals';

/** How much of the transcript's width a bubble may take. The stylesheet says the same in percent. */
export const BUBBLE_SHARE = 0.8;

/** The columns a bubble spends on its border and its padding, either side. */
const CHROME = 4;

/** The columns the transcript spends on the margin round its messages, either side. */
const MARGIN = 2;

/**
 * The width a reply's Markdown is built for.
 *
 * One column short of what the percentage comes to is the margin for rounding: the
 * layout rounds a share of a width to a whole column in either direction, and a code
 * block built a column wider than the bubble it sits in would be cut at its edge.
 *
 * @param columns - The transcript's content width, as the layout gave it.
 * @returns The width for `markdownView()`, never under what it can lay out.
 */
export function bubbleRoom(columns: number): number {
  return Math.max(10, Math.floor((columns - MARGIN) * BUBBLE_SHARE) - CHROME - 1);
}

export interface AssistantBodyProps {
  /** The transcript's content width, which the bubble's room follows. */
  readonly columns: State<number>;
  /** The reply, which grows while it streams. */
  readonly message: Assistant;
}

/**
 * Builds the body of an assistant's bubble.
 *
 * @param props - The reply, and the width it is drawn for.
 * @returns A column holding the Markdown, or a word where there is none yet.
 */
export function AssistantBody(props: AssistantBodyProps): Element {
  const { columns, message } = props;
  const body = box({ class: 'body', 'flex-direction': 'column' });

  createEffect(() => {
    const reply = message.text.get();
    const status = message.status.get();
    const width = bubbleRoom(columns.get());
    untrack(() => {
      // as wide as the reply will be, so that the bubble grows down and never sideways
      body.setProp('width', width);
      for (const child of body.children.slice()) {
        child.remove();
      }
      if (reply === '') {
        // nothing has arrived yet, or the reply was stopped before it did
        body.append(
          text(status === 'streaming' ? 'thinking...' : '(no reply)', { class: 'sigil-muted' })
        );
        return;
      }
      // a code block in a reply is highlighted by the lexer its fence names, and a
      // reply that is cut off mid-fence is drawn as the block it is so far
      body.append(markdownView(reply, { highlight: highlightCode, width }).element);
    });
  });

  return body;
}
