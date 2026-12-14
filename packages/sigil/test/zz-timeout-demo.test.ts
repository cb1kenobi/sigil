import { spawn, spawnSync } from 'node:child_process';
import { it } from 'vitest';

// TEMPORARY (SIG-1204): proves the log line on CI. Removed in the next commit.
const child = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`]).on('close', () => resolve());
  });

it('demo: an async wait', async () => {
  await new Promise((resolve) => setTimeout(resolve, 2500));
}, 1000);

it('demo: an async child process chain', async () => {
  await child(1500);
  await child(1500);
}, 1000);

it('demo: a synchronous spawn chain', () => {
  spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 700)']);
  spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 700)']);
}, 1000);
