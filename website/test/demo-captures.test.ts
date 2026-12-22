import { capturedJson, captureDemo, captureDemos, FIGURES } from '../scripts/lib/demo-capture.ts';
import { demoCapture, demos } from '../src/lib/demo-data.ts';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * What a demo prints is the only thing on its page that is not its own file, so it is the thing
 * that can go stale: this runs every demo again and compares.
 *
 * A figure a demo measures about the machine -- a time, a byte count that holds the checkout's
 * path -- is written the same on every machine when it is captured (`FIGURES` in
 * `scripts/lib/demo-capture.ts`), so nothing here is masked: a capture is the same file or it is
 * out of date.
 *
 * Several demos run at once on a machine that is running other things, and a demo that paces itself
 * with timers (`26-multi-progress` interleaves four bars by them) prints its lines in another order
 * when the machine is busy. So a demo that differs is run again, up to `ALONE` times, before it is
 * called out of date: a capture that is stale differs every time, and one that was a busy
 * machine's does not. "Again" is not "alone" -- this file runs beside the others, and the sessions
 * test records at the same time -- so the retry is for a demo that paces itself with a timer, and
 * a demo whose output is a race is fixed in the demo.
 */

/** How many times a demo that differs is run again before the capture is called stale. */
const ALONE = 3;

describe('the demos captures', () => {
  it('should be what the demos print now; if not, run `node scripts/capture-transcripts.ts`', async () => {
    const now = await captureDemos();

    const stale: string[] = [];

    for (const [name, first] of Object.entries(now)) {
      const [, folder, file] = /^demos\/([^/]+)\/([^/]+)\.js$/u.exec(name) ?? [];
      const { poster, ...kept } = demoCapture({ folder: folder!, name: file! });
      // a demo that prints a path in the temporary directory is laid out at that path's length, and
      // `TMPDIR=/tmp` is what makes it the capture's everywhere but Windows, which has no short one
      // to hand: there its lines wrap at another column before `/tmp` is written back. CI runs this
      // file on Linux, which holds these captures to what the demos print
      if (process.platform === 'win32' && kept.screen.includes('/tmp/')) {
        continue;
      }
      const same = (capture: unknown) => JSON.stringify(capture) === JSON.stringify(kept);
      const firstDifference = (capture: typeof kept): string => {
        const was = kept.screen.split('\n');
        const now = capture.screen.split('\n');
        // over the longer of the two, so lines added or dropped at the end are found too
        const at = Array.from({ length: Math.max(was.length, now.length) }, (_, row) => row).find(
          (row) => was[row] !== now[row]
        );
        if (at !== undefined) {
          return `${name} line ${at + 1}: committed ${JSON.stringify(was[at])}, now ${JSON.stringify(now[at])}`;
        }
        // the screen is the same, so what moved is another field: the exit code or stderr
        const fields = Object.keys({ ...kept, ...capture }).filter(
          (key) =>
            JSON.stringify(kept[key as keyof typeof kept]) !==
            JSON.stringify(capture[key as keyof typeof kept])
        );
        return `${name}: the screen is the same, and ${fields.join(', ')} changed`;
      };
      let capture = first;
      for (let again = 0; again < ALONE && !same(capture); again++) {
        capture = await captureDemo(name);
      }

      if (!same(capture)) {
        stale.push(firstDifference(capture));
      }
      assert.ok(poster === undefined || /\S/u.test(poster), `${name}: a poster with nothing on it`);
    }

    assert.deepEqual(
      stale,
      [],
      'these captures are out of date: run `node scripts/capture-transcripts.ts demos:<name>` for each, or `demos` for all'
    );
  });

  it('should hold a capture for every demo and for nothing else', () => {
    const root = join(import.meta.dirname, '../src/transcripts/demos');
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        `${entry.parentPath.slice(root.length + 1)}/${entry.name}`.replaceAll('\\', '/')
      );

    assert.deepEqual(
      files.toSorted(),
      demos()
        .map((demo) => `${demo.folder}/${demo.name}.json`)
        .toSorted()
    );
  });
});

describe('a capture written down', () => {
  it('should hold no character a reader of the diff cannot see, and read back the same', () => {
    const capture = { code: 0, screen: 'family: \u{1F468}\u200d\u{1F469}, a\u00a0b, plain space' };
    const text = capturedJson(capture);

    assert.doesNotMatch(text, /[\u200d\u00a0]/u);
    assert.match(text, /\\u200d/u);
    assert.deepEqual(JSON.parse(text), capture);
  });

  it('should escape a character past the BMP as the two halves JSON reads it back from', () => {
    // a subdivision flag is tag characters, which are format characters outside the BMP, and a
    // supplementary variation selector is default-ignorable; C1 is a control that JSON leaves raw
    const capture = {
      screen: `flag \u{1F3F4}\u{E0067}\u{E0062}\u{E007F} selector \u{E0100} next line \u0085`,
    };
    const text = capturedJson(capture);

    assert.doesNotMatch(text, /(?!\n)\p{Cc}|[\p{Cf}\p{Default_Ignorable_Code_Point}]/u);
    assert.deepEqual(JSON.parse(text), capture);
  });
});

describe('the figures a demo measures', () => {
  it('should be the ones it would print at the address a page gives the checkout', async () => {
    const links = await captureDemo('demos/canvas/03-links.js');
    const text = links.screen;

    // the demo's own frame carries a `file://` link to itself, so its length is the checkout's
    assert.match(text, /with links\s+\d+ bytes/u);
    // 898 bytes where the checkout was 44 characters, and 29 shorter at `/home/you/sigil`
    assert.equal(Number(/with links\s+(\d+) bytes/u.exec(text)?.[1]), 869);
  });

  it('should keep the byte count where the demo printed it, whatever its digits come to', () => {
    const rewrite = FIGURES['demos/canvas/03-links.js']!;
    // the demo right-aligns the count in four columns, so a figure that loses a digit to a shorter
    // address is padded: one that moved a column left made the capture depend on the checkout
    for (const count of [999, 1000, 1010, 9999]) {
      const line = `with links     ${String(count).padStart(4)} bytes`;
      const out = rewrite(line);
      assert.equal(out.length, line.length, out);
      assert.match(out, /^with links\s+\d+ bytes$/u);
    }
  });
});
