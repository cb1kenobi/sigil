/**
 * What the two root components share besides the chat itself: the stylesheet.
 *
 * Its own module rather than exported from `root.tsx`, because the `ui` twin
 * runs unbuilt: Node strips types and does not compile JSX, so a `.tsx` import
 * anywhere in its graph is a module Node cannot load.
 */

/**
 * The layout, and the colour of a bubble.
 *
 * A cell grid has no rounded corner with a tail, so a bubble says who spoke two ways
 * at once: **the side** it sits on, which no theme and no colour level can take away,
 * and **the border**, cyan for you and magenta for the assistant, each with the name
 * above it in the same colour. There is no background: a tint behind your words was
 * tried, and a slab of grey under the text read as a highlight rather than as a bubble.
 *
 * `.messages` grows to the transcript's width, and that is what keeps your bubble still.
 * The scroll box's content is a row, so a column inside it is as wide as its widest
 * child unless it grows: `align-items: flex-end` put your bubble against the right edge
 * of *that*, and every word a reply added to its first line pushed the column, and your
 * bubble with it, further right until the reply wrapped. An assistant's bubble is as
 * wide from its first piece as its reply will be wide, for the same reason -- a reply
 * grows down and never sideways -- and that width is `AssistantBody`'s, which sets it on
 * the body to what `bubbleRoom()` builds the Markdown for. The `max-width` here is the
 * same fraction, and holds your bubble to it.
 *
 * There is no `min-width: 0` on `.messages`, and one used to be needed: a word longer than
 * the screen made the column wider than the viewport and every bubble on the right was laid
 * out past its edge. The transcript is a `ScrollBox`, and it now lets its content be as
 * narrow as the viewport (SIG-853), so the bubble keeps its width and breaks the word.
 */
export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1 }
  .header { flex-direction: row; height: 1; padding: 0 1; column-gap: 2 }
  .header text { white-space: nowrap; flex-shrink: 0 }
  .brand { font-weight: bold }
  .transcript { flex-grow: 1; min-height: 0 }
  .messages { flex-direction: column; flex-grow: 1; padding: 1 1 0 1 }
  .message { flex-direction: column; margin-bottom: 1 }
  .message-user { align-items: flex-end }
  .message-assistant { align-items: flex-start }
  .note { flex-direction: column; margin-bottom: 1 }
  .bubble { flex-direction: column; max-width: 80%; border: round; padding: 0 1 }
  .who-user { color: cyan }
  .bubble-user { border-color: cyan }
  .who-assistant { color: magenta }
  .bubble-assistant { border-color: magenta }
  .body { flex-direction: column }
  .prompt { flex-direction: column; padding: 0 1 }
`;
