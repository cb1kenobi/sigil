// A full-screen Ink app that draws the static tree and ends itself a moment after.
// Run under a pty by `first-frame.mjs`; the app is written as its README shows it.
import { FirstFrame } from '../ink-static.mjs';
import { render } from 'ink';
import React from 'react';

const app = render(React.createElement(FirstFrame), { alternateScreen: true });
await new Promise((resolve) => setTimeout(resolve, 150));
app.unmount();
await app.waitUntilExit();
process.exit(0);
