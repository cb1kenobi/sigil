import { spawn } from 'node:child_process';
import { it } from 'vitest';

// a command line and a name that hold a newline and an escape would otherwise end a
// log line and move the cursor
it('has a \n newline and an \u001b[31mescape in its name, a \u2028 and a \u{e0041}', async () => {
  await new Promise<void>((resolve) => {
    spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600)\n//\u001b[31mred']).on('close', () =>
      resolve()
    );
  });
}, 300);
