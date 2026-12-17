import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    if (process.env.SIGIL_STALL_FIXTURE_BLOCKS === 'fifo') {
      // a read of a FIFO nobody writes: not a child the reporter can kill, and a thread
      // `process.exit()` cannot join. A detached `sh` opens it for writing after a minute, so
      // that a reporter that does not end the run still lets this one go
      const fifo = join(tmpdir(), `sigil-stall-fifo-${process.pid}`);

      spawnSync('mkfifo', [fifo]);
      spawn('/bin/sh', ['-c', `sleep 60; : > "${fifo}"`], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      readFileSync(fifo);
    } else if (process.env.SIGIL_STALL_FIXTURE_BLOCKS === 'orphan') {
      spawnSync('/bin/sh', ['-c', 'sleep 60 &'], { timeout: 60_000 });
    } else if (process.env.SIGIL_STALL_FIXTURE_BLOCKS) {
      spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeout: 60_000 });
    }

    expect(1).toBe(1);
  });
});
