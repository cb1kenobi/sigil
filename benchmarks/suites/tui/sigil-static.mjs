/**
 * sigil's static tree and its first frame, in a module of their own so that the
 * first-frame fixture loads what an app that draws this loads, and nothing else.
 *
 * Written in the `ui` tag, which runs under plain node with nothing compiled, as
 * Ink's side is written in `React.createElement`: neither side has a build step the
 * other does not.
 */
import { FIRST_FRAME, STATIC, stripControl, trimScreen } from './scenario.mjs';
import { renderToString } from '@ttylabs/sigil/element';
import { ui } from '@ttylabs/sigil/template';

/** The static tree: 40 elements. */
export function staticTree() {
  const { panels, rows, title } = STATIC;
  return ui`<box flex-direction="column">
    <box border-style="round" padding="0 1"><text font-weight="bold">${title}</text></box>
    <box flex-direction="row">${panels.map(
      (panel) =>
        ui`<box border-style="round" flex-grow="1" flex-basis="0" padding="0 1"><text>${panel}</text></box>`
    )}</box>
    <box flex-direction="column">${rows.map(
      ([id, name]) => ui`<box flex-direction="row"><text>${id}</text><text>${name}</text></box>`
    )}</box>
  </box>`;
}

/**
 * The tree rendered to a string, which is what a build log or a report wants.
 *
 * @returns {string}
 */
export function renderStatic() {
  return renderToString(staticTree(), { width: STATIC.columns });
}

/** @returns {string[]} The screen, as lines. */
export function staticScreen() {
  return trimScreen(stripControl(renderStatic()).split('\n'));
}

/** The first frame's app: the static tree, full screen. */
export const FirstFrame = () =>
  ui`<box flex-direction="column" width=${FIRST_FRAME.columns}>${staticTree()}</box>`;
