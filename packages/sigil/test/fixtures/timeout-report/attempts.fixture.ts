import { expect, it } from 'vitest';

let attempt = 0;

// a test that passes on its second attempt keeps the first one's timeout among its
// errors, and a test that is meant to fail passes by timing out: neither is a stall
it('passes on its retry', { retry: 1 }, async () => {
  attempt++;
  await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 600 : 1));
});

it.fails('passes by timing out', async () => {
  await new Promise((resolve) => setTimeout(resolve, 600));
});

// a body that makes an assertion vitest tracks reads `task.promises` mid-way, so
// its end cannot be told from that read and is not claimed
it('asserts asynchronously and then stalls', async () => {
  await expect(Promise.resolve(1)).resolves.toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 600));
});
