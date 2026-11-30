/**
 * What the two root components share besides the shell itself: the stylesheet.
 *
 * Its own module rather than exported from `root.tsx`, because the `ui` twin
 * runs unbuilt: Node strips types and does not compile JSX, so a `.tsx` import
 * anywhere in its graph is a module Node cannot load.
 */

/**
 * The layout, and no colour: every colour is a role class (`sigil-accent`,
 * `sigil-muted`, `sigil-error`), so a theme restyles the whole screen.
 */
export const stylesheet = `
  .app { flex-direction: column; flex-grow: 1 }
  .header { flex-direction: row; height: 1; padding: 0 1; column-gap: 2 }
  .header text { white-space: nowrap; flex-shrink: 0 }
  .brand { font-weight: bold }
  .transcript { flex-grow: 1; min-height: 0 }
  .entries { flex-direction: column; padding: 0 1 }
  .entry { flex-direction: column; margin-bottom: 1 }
  .echo { flex-direction: row }
  .echo text { flex-shrink: 0; white-space: nowrap }
  .blocks, .block { flex-direction: column }
  .field { flex-direction: row }
  .field-name { flex-shrink: 0 }
  .shell { flex-direction: column; padding: 0 1 }
  .pane { flex-direction: column; overflow: hidden; height: 7; border: round; border-color: gray; padding: 0 1 }
  .pane text { white-space: nowrap }
  .parts { flex-direction: row; column-gap: 1 }
  .usage-current { font-weight: bold; text-decoration: underline }
  .detail { flex-direction: row; column-gap: 2 }
  .choices { flex-direction: row; column-gap: 2 }
  .choice-match { font-weight: bold }
`;
