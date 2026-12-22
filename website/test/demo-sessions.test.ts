import { recordSession, said, type Session } from '../scripts/lib/demo-session.ts';
import { SESSIONS } from '../scripts/lib/demo-sessions.ts';
import {
  demoCapture,
  demos,
  demoSession,
  hasSession,
  isInteractive,
} from '../src/lib/demo-data.ts';
import { readRecording } from '../src/lib/gallery-data.ts';
import { strip } from '@ttylabs/sigil/ansi';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const SESSIONS_ROOT = join(import.meta.dirname, '../public/demo-sessions');

/** The path of a session's file under `public/demo-sessions/`. */
function castOf(demo: string): string {
  return join(SESSIONS_ROOT, `${demo.replace(/^demos\//u, '').replace(/\.js$/u, '')}.cast`);
}

/**
 * A demo that needs a terminal cannot show what it prints, because piped it prints one line saying
 * so. What its page plays is a recording of the real demo, run on a terminal and typed into: this
 * holds the list of recordings to the demos that need one, and the files to a fresh run of each.
 */
describe('the demo recordings', () => {
  it('should be a recording for every demo that needs a terminal and for no other', () => {
    const needing = demos()
      .filter((demo) => isInteractive(demo))
      .map((demo) => `demos/${demo.folder}/${demo.name}.js`);

    assert.deepEqual(
      SESSIONS.map((session) => session.demo).toSorted(),
      needing.toSorted(),
      'a demo that says it needs a terminal gets a script in scripts/lib/demo-sessions.ts'
    );
  });

  it('should hold a recording for every script and for nothing else', () => {
    const files = readdirSync(SESSIONS_ROOT, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));

    assert.deepEqual(files.toSorted(), SESSIONS.map((session) => castOf(session.demo)).toSorted());
  });

  it('should poster each recording on the screen its card draws', () => {
    for (const demo of demos()) {
      const sessioned = SESSIONS.some(
        (session) => session.demo === `demos/${demo.folder}/${demo.name}.js`
      );
      const { poster } = demoCapture(demo);

      assert.equal(hasSession(demo), sessioned, `${demo.folder}/${demo.name}`);
      assert.equal(
        poster !== undefined,
        sessioned,
        `${demo.folder}/${demo.name}: a poster is a recording's`
      );
      if (sessioned) {
        assert.ok(demoSession(demo)!.duration > 0, `${demo.folder}/${demo.name} plays for no time`);
      }
    }
  });

  it('should be what the demos do now; if not, run `node scripts/capture-transcripts.ts`', async () => {
    const stale: string[] = [];

    for (const session of SESSIONS) {
      const committed = said(readFileSync(castOf(session.demo), 'utf-8'), session);
      let outcome = 'not recorded';
      // a recording waits on a child, and a busy machine is slow rather than wrong: one that
      // differs, or that could not be made, is made again, and a stale one differs every time
      for (let attempt = 0; attempt < 3 && outcome !== committed; attempt++) {
        try {
          const now = await recordSession(session);
          readRecording(now.cast);
          outcome = said(now.cast, session);
        } catch (error) {
          outcome = `threw: ${(error as Error).message}`;
        }
      }
      if (outcome !== committed) {
        stale.push(session.demo);
      }
    }

    assert.deepEqual(
      stale,
      [],
      `these recordings are out of date: run \`node scripts/capture-transcripts.ts\``
    );
  });

  it('should not call the debug recording stale over how long its frames took', () => {
    const session = SESSIONS.find((it) => it.demo === 'demos/renderer/03-debug.js')!;
    const cast = readFileSync(castOf(session.demo), 'utf-8');
    // the stats line's frame time is the machine's: a busier one says a millisecond or two more
    const slower = cast.replaceAll(/(\bf\d+ +)\d+ms\b/gu, '$117ms');

    assert.notEqual(slower, cast, 'the recording shows no frame time to measure');
    assert.equal(said(slower, session), said(cast, session));
  });
});

/**
 * A canvas asks the terminal where the cursor is and gives up on the answer after 250 ms, and the
 * recorder used to answer when the screen was next settled -- so on a busy machine the answer was
 * late, the first wheel notch of `08-scroll.js` was spent asking again, and the film of it was
 * different (SIG-1373). The fixture gives up after 100 ms, which the old answer, made after a quiet
 * of 120, always missed. A screen is also only quiet a whole `QUIET_MS` after an answer, since the
 * child reacts to it and `press()` is done when the bytes are on the pipe.
 */
describe('a screen that waits on an answer', () => {
  const session: Session = {
    demo: 'website/test/fixtures/asks-then-draws.mjs',
    rows: 6,
    starts: 'first screen',
    steps: [{ keys: [], poster: true }],
  };

  it('should be recorded after it has been drawn, and not before', async () => {
    const { cast } = await recordSession(session);
    // the first line is the header, the second hides the cursor, and the third is the first screen
    const opening = JSON.parse(cast.split('\n')[2]!) as [number, string, string];

    assert.match(strip(opening[2]), /first screen\s+located/u);
    assert.doesNotMatch(strip(opening[2]), /timed out/u);
  });
});

describe('the recordings of a list whose focus readout is drawn a frame late', () => {
  it('should wait for the readout, which is on the screen they open with', () => {
    for (const demo of ['demos/element/08-scroll.js', 'demos/element/09-virtual.js']) {
      const session = SESSIONS.find((it) => it.demo === demo)!;
      const [, , opening] = JSON.parse(readFileSync(castOf(demo), 'utf-8').split('\n')[2]!) as [
        number,
        string,
        string,
      ];

      assert.match(strip(opening), /focus: the scroll box itself/u, demo);
      assert.equal(session.starts, 'focus: the scroll box itself', demo);
    }
  });
});
