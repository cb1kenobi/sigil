import { describe, expect, it } from 'vitest';

/** A file that passes at once, so the run has events from a worker that is not blocked. */
describe('a file that does not block', () => {
  it('should pass', () => {
    expect(1).toBe(1);
  });
});
