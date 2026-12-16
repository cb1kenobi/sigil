import { SAMPLER_LOG } from '../../listing-sampler.js';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'vitest';

// TEMPORARY (SIG-1166): prints what the sampler `setup.ts` started at the beginning of the job
// wrote, once it has finished. It is the job's own timeline of a read of the process table.

describe('listing probe (SIG-1166)', () => {
  it.skipIf(process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true')(
    'should print the sampler of the job',
    { timeout: 20 * 60_000 },
    async () => {
      const until = Date.now() + 17 * 60_000;
      let text = '';

      while (Date.now() < until) {
        text = existsSync(SAMPLER_LOG) ? readFileSync(SAMPLER_LOG, 'utf8') : '';

        if (text.includes('"phase":"done"')) {
          break;
        }

        await new Promise((done) => setTimeout(done, 5000));
      }

      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith('PROBE1166 ')) {
          console.info(line);
        }
      }
    }
  );
});
