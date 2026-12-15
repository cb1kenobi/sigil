import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';

let armed = false;
let spawned = 0;
let timer: ReturnType<typeof setInterval> | undefined;

// the interval is created while this test is running, so it keeps the test's
// async context. `armed` is set from a timer queued as the body returns, which
// runs after vitest has read the body's end. A spawn then is a callback that
// outlived the test, and it must not be charged to it
it('finishes and a callback keeps spawning', async () => {
  timer = setInterval(() => {
    if (!armed) {
      return;
    }
    spawned++;
    spawn(process.execPath, ['-e', '/* leftover-child */']);
  }, 15);
  await new Promise((resolve) => setTimeout(resolve, 400));
  setTimeout(() => {
    armed = true;
  }, 0);
});

// this starts when the test above is stopped, which is before its body returns.
// waiting out that gap is what makes the spawns land after the body finished
it('gives the callback a moment, then stops it', async () => {
  const start = Date.now();
  while (spawned === 0 && Date.now() - start < 180) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  // the report line is written when the child exits. This file has to still be
  // alive then, and vitest tears a worker down when the file ends
  await new Promise((resolve) => setTimeout(resolve, 80));
  clearInterval(timer);
  expect(spawned).toBeGreaterThan(0);
});
