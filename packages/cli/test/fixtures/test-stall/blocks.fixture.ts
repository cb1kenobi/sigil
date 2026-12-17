import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * What `test/test-stall.test.ts` runs: a test that blocks its worker thread in a
 * synchronous call that vitest's own timeout cannot interrupt, which is what
 * SIG-1254's job did. It blocks only when the run says so, so that the same file
 * is the control. The block is finite (a minute) so that a reporter that fails to
 * end the run still lets this one finish.
 */
describe('a file that may block', () => {
  it('should pass before the one that blocks', () => {
    expect(1).toBe(1);
  });

  it('should wait on a child that does not exit, in a call nothing can time out', () => {
    if (process.env.SIGIL_STALL_FIXTURE_BLOCKS) {
      spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeout: 60_000 });
    }

    expect(1).toBe(1);
  });
});
