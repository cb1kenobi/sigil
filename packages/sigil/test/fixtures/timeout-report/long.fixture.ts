import { spawn } from 'node:child_process';
import { it } from 'vitest';

// a command line much longer than a log line should carry, from a program given by its
// whole path
it('runs a very long command line', async () => {
  await new Promise<void>((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, 700) // ${'x'.repeat(400)}`]).on(
      'close',
      () => resolve()
    );
  });
}, 300);
