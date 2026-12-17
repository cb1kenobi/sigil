import { recordSession, said } from '../scripts/lib/demo-session.ts';
import { SESSIONS } from '../scripts/lib/demo-sessions.ts';
import {
  demoCapture,
  demos,
  demoSession,
  hasSession,
  isInteractive,
} from '../src/lib/demo-data.ts';
import { readRecording } from '../src/lib/gallery-data.ts';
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
