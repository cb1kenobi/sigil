/**
 * Testing a full-screen screen: mount it on a test terminal, press keys, read the screen.
 *
 *   node demos/guides/07-test-a-screen.js
 *
 * No terminal needed. The screen under test is the list and detail pane of
 * `01-list-detail.js`, which exports its component and its stylesheet for this and
 * starts itself only when it is the file node was told to run. In a test file the
 * body below is an `it()`, with `expect()` where this says `assert`.
 */
import { App, stylesheet } from './01-list-detail.js';
import { runApp } from '@ttylabs/sigil/app';
import { createTestTerminal, frame, KEYS } from '@ttylabs/sigil/testing';
import assert from 'node:assert/strict';

// a terminal that is a model: 50 by 7 cells, and every key goes in as the bytes a
// terminal would send
const term = createTestTerminal({ columns: 50, rows: 7 });
// `detect: false` skips asking the terminal what it supports, which a model cannot answer
const app = runApp(App, { detect: false, sheets: [stylesheet], terminal: term.terminal });

// the app draws on a clock of its own, so ask for the frame it owes
await frame(app);
// the pointer is `❯`, or `>` on a terminal that cannot draw it, so the row takes either
assert.match(term.viewport[1], /^│[❯>] parser +parser/);

await term.press(KEYS.down);
await frame(app);
// the cursor moved, and the detail pane followed it
assert.match(term.viewport[2], /^│[❯>] canvas +A grid of cells/);

await term.press('q');
assert.equal(await app.exited, 0);
// and the terminal is given back: out of the alternate screen, nothing left behind
assert.equal(term.screen.alternate, false);

console.log('the list moves the detail pane, and q gives the terminal back');
