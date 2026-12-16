import { afterEach, describe, expect, it } from 'vitest';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// the `expect` on the test's context is the one that still knows its test after the limit:
// the global one is handed no test once vitest has moved on, and tracks nothing

// its first tracked assertion comes after the limit, so the read vitest makes for it is
// the first one the setup file sees since the stop, and looks like the end of the body
it('makes its first tracked assertion after its limit', async ({ expect }) => {
  await sleep(600);
  await expect(Promise.resolve(1)).resolves.toBe(1);
  await sleep(600);
});

let attempt = 0;

// the first attempt leaves a list on the task, which the second attempt's own assertion
// then reads and pushes to without writing it: nothing but the list changing says that
// read was an assertion's and not the end of the body
it(
  'asserts after its limit on the attempt after one that asserted',
  { retry: 1 },
  async ({ expect }) => {
    attempt++;
    if (attempt === 1) {
      await expect(Promise.resolve(1)).resolves.toBe(1);
      await sleep(500);
      return;
    }
    await sleep(500);
    await expect(Promise.resolve(2)).resolves.toBe(2);
    await sleep(600);
  }
);

describe('a file whose own afterEach makes a tracked assertion', () => {
  afterEach(async () => {
    await expect(Promise.resolve(1)).resolves.toBe(1);
  });

  // the body never yields, so the timer cannot fire and vitest finds it overdue as it
  // returns. That return is the read to report, and the assertion after it must not take it back
  it('returns past its limit before the afterEach asserts', () => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  });
});
