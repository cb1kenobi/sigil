import { recordSession } from '../scripts/lib/demo-session.ts';
import { GUIDE_SESSIONS } from '../scripts/lib/guide-sessions.ts';
import { GUIDE_PLAYBACK, GUIDE_SESSIONS_DIR, guidePlayback } from '../src/lib/guide-playback.ts';
import { GUIDE_SLUGS } from '../src/lib/nav.ts';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const DIR = join(import.meta.dirname, '../public', GUIDE_SESSIONS_DIR);

describe('the guides’ recordings', () => {
  it('should each be a guide’s, and play for some time', () => {
    for (const slug of Object.keys(GUIDE_PLAYBACK)) {
      assert.ok((GUIDE_SLUGS as readonly string[]).includes(slug), slug);
      assert.ok(guidePlayback(slug)!.duration > 0, slug);
    }
    assert.equal(guidePlayback('errors'), undefined);
  });

  it('should hold a file for every script, each played by its guide, and nothing else', () => {
    assert.deepEqual(
      readdirSync(DIR).toSorted(),
      GUIDE_SESSIONS.map(({ guide }) => `${guide}.cast`).toSorted()
    );
    for (const { guide } of GUIDE_SESSIONS) {
      assert.equal(GUIDE_PLAYBACK[guide]?.src, `${GUIDE_SESSIONS_DIR}/${guide}.cast`);
    }
  });

  it('should show the progress bar on its way, and not only the end of it', () => {
    const cast = readFileSync(join(DIR, 'prompt-and-progress.cast'), 'utf-8');
    for (const percent of [25, 50, 75, 100]) {
      assert.ok(cast.includes(`${percent}%`), `${percent}%`);
    }
  });

  it('should be what the demos do now; if not, run `node scripts/capture-transcripts.ts playback`', async () => {
    for (const { guide, ...session } of GUIDE_SESSIONS) {
      const committed = readFileSync(join(DIR, `${guide}.cast`), 'utf-8');
      let now = '';
      // a busy machine is slow rather than wrong, as in `demo-sessions.test.ts`
      for (let attempt = 0; attempt < 3 && now !== committed; attempt++) {
        now = (await recordSession(session)).cast;
      }
      assert.equal(now, committed, guide);
    }
  });
});
