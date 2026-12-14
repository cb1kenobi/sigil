import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';

it('spawns a child and finishes in time', async () => {
  const code = await new Promise((resolve) => {
    spawn(process.execPath, ['-e', '0']).on('close', resolve);
  });
  expect(code).toBe(0);
  await expect(Promise.resolve(1)).resolves.toBe(1);
});
