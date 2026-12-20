// A full-screen sigil app that draws the static tree and ends itself a moment after.
// Run under a pty by `first-frame.mjs`; the app is written as its README shows it.
import { FirstFrame } from '../sigil-static.mjs';
import { runApp } from '@ttylabs/sigil/app';

const app = runApp(FirstFrame);
// the first frame is drawn as the app mounts; leave a moment for what it wrote to
// reach the terminal, so that the process ends by itself and a memory run can read it
await new Promise((resolve) => setTimeout(resolve, 150));
app.exit(0);
await app.exited;
process.exit(0);
