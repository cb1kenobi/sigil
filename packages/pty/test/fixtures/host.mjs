// A host that starts a child under a pty and then exits without ending it, which is
// what an app that crashes or is closed does. It prints the child's pid first.
import { spawn } from '@ttylabs/pty';
import { fileURLToPath } from 'node:url';

const pty = spawn(process.argv[2] ?? process.execPath, [
  fileURLToPath(new URL('wait.mjs', import.meta.url)),
]);
const decoder = new TextDecoder();
let out = '';
pty.onData((data) => {
  out += decoder.decode(data, { stream: true });
  if (out.includes('ready')) {
    // a pipe is written asynchronously on Windows, so the exit waits for the write
    process.stdout.write(`${pty.pid}\n`, () => process.exit(0));
  }
});
