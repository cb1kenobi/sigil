import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';

// the only test here that must pass, so its limit is generous: spawning a node on a loaded
// machine takes longer than the 300 ms every other test in these fixtures is given
it('spawns a child and finishes in time', async () => {
  const code = await new Promise((resolve) => {
    spawn(process.execPath, ['-e', '0']).on('close', resolve);
  });
  expect(code).toBe(0);
  await expect(Promise.resolve(1)).resolves.toBe(1);
}, 60_000);
