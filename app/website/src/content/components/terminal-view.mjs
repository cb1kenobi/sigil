import { runApp } from '@ttylabs/sigil/app';
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { createEmulator } from '@ttylabs/sigil/vt';

// what a build tool wrote to its terminal: colours, and a bar redrawn in place with
// the cursor moved up to it, which a log of lines would show as three bars
const vt = createEmulator({ cols: 40, rows: 8 });
vt.write('\x1b[1;36mbuild\x1b[0m  compiling 3 packages\r\n');
vt.write('\x1b[32m ok \x1b[0m @acme/core\r\n');
vt.write('\x1b[32m ok \x1b[0m @acme/cli\r\n');
vt.write('\x1b[33m .. \x1b[0m @acme/web  [##........] 20%');
vt.write('\r\x1b[2K\x1b[33m .. \x1b[0m @acme/web  [#####.....] 50%');
vt.write('\r\x1b[2K\x1b[33m .. \x1b[0m @acme/web  [########..] 80%\r\n> ');

const app = runApp(() =>
  TerminalView({
    emulator: vt,
    // a real program would be on the other end of this: here the keys are echoed
    onInput: (data) => vt.write(data),
    props: { 'flex-grow': 1 },
  })
);

process.exitCode = await app.exited;
