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
 * A cell grid has no rounded corner with a tail, so a bubble says who spoke three
 * ways at once, and each survives where another does not: **the side** it sits on,
 * which no theme and no colour level can take away; **the border**, in the accent for
 * you and in grey for the assistant; and **a tint** behind your words, which is the one
 * a terminal at colour level 0 drops. The tint is a background, which no role is, so it
 * is declared here the way the framework's own text field declares its: grey in a dark
 * terminal and white in a light one, since index 8 is a slab of dark under dark text on
 * a light background. The bubble's `max-width` is the same fraction `bubbleRoom()` builds
 * a reply's Markdown for.
 *
 * `.messages` has a `min-width` of 0, and that is not tidiness. A column is as wide as its
 * widest child's longest word unless it is told it may be narrower, so a URL pasted into a
 * message with no space in it made the whole transcript wider than the screen, and every
 * bubble on the right -- yours, all of them -- was laid out beyond its edge and was not on
 * screen at all. With it the bubble keeps its width and breaks the word.
 */
export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1 }
  .header { flex-direction: row; height: 1; padding: 0 1; column-gap: 2 }
  .header text { white-space: nowrap; flex-shrink: 0 }
  .brand { font-weight: bold }
  .transcript { flex-grow: 1; min-height: 0 }
  .messages { flex-direction: column; padding: 1 1 0 1; min-width: 0 }
  .message { flex-direction: column; margin-bottom: 1 }
  .message-user { align-items: flex-end }
  .message-assistant { align-items: flex-start }
  .note { flex-direction: column; margin-bottom: 1 }
  .bubble { flex-direction: column; max-width: 80%; border: round; padding: 0 1 }
  .bubble-user { border-color: cyan; background-color: gray }
  .bubble-assistant { border-color: gray }
  .body { flex-direction: column }
  .prompt { flex-direction: column; padding: 0 1 }
  @media (prefers-color-scheme: light) {
    .bubble-user { background-color: white }
  }
`;
