/**
 * Ink's static tree and its first frame, in a module of their own so that the
 * first-frame fixture loads what an app that draws this loads, and nothing else.
 *
 * JSX is `React.createElement`, as Ink's README shows it for a project with no
 * build step: neither side has a build step the other does not.
 */
import { FIRST_FRAME, STATIC, stripControl, trimScreen } from './scenario.mjs';
import { Box, renderToString, Text } from 'ink';
import React from 'react';

const h = React.createElement;

/** The static tree: 40 elements, the same as sigil's, by the same count. */
export function StaticTree() {
  const { panels, rows, title } = STATIC;
  return h(
    Box,
    { flexDirection: 'column' },
    h(Box, { borderStyle: 'round', paddingX: 1 }, h(Text, { bold: true }, title)),
    h(
      Box,
      { flexDirection: 'row' },
      ...panels.map((panel, i) =>
        h(
          Box,
          { borderStyle: 'round', flexBasis: 0, flexGrow: 1, key: i, paddingX: 1 },
          h(Text, null, panel)
        )
      )
    ),
    h(
      Box,
      { flexDirection: 'column' },
      ...rows.map(([id, name], i) =>
        h(Box, { flexDirection: 'row', key: i }, h(Text, null, id), h(Text, null, name))
      )
    )
  );
}

/**
 * The tree rendered to a string, with Ink's `renderToString()`.
 *
 * @returns {string}
 */
export function renderStatic() {
  return renderToString(h(StaticTree), { columns: STATIC.columns });
}

/** @returns {string[]} The screen, as lines. */
export function staticScreen() {
  return trimScreen(stripControl(renderStatic()).split('\n'));
}

/** The first frame's app: the static tree, full screen, at the same width. */
export const FirstFrame = () =>
  h(Box, { flexDirection: 'column', width: FIRST_FRAME.columns }, h(StaticTree));
