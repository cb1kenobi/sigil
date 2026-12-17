import { capturedJson, captureDemo, captureDemos } from '../scripts/lib/demo-capture.ts';
import { demoCapture, demos } from '../src/lib/demo-data.ts';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * What a demo prints is the only thing on its page that is not its own file, so it is the thing
 * that can go stale: this runs every demo again and compares.
 *
 * A demo that measures itself prints a different number each run, and the number is not what
 * is held: `MEASURED` names those and the digits are all a comparison forgives.
 */
const MEASURED: Readonly<Record<string, RegExp>> = {
  'demos/components/59-text-area.js': /\d+(?:\.\d+)?ms/gu,
};

/** How many times a demo that differs is run again, alone, before the capture is called stale. */
const ALONE = 3;

/** A capture with what it measures masked. */
function steady(name: string, capture: unknown): string {
  const text = JSON.stringify(capture);
  const measured = MEASURED[name];
  return measured === undefined ? text : text.replace(measured, '#ms');
}

describe('the demos captures', () => {
  it('should be what the demos print now; if not, run `node scripts/capture-transcripts.ts`', async () => {
    const now = await captureDemos();

    for (const [name, first] of Object.entries(now)) {
      const [, folder, file] = /^demos\/([^/]+)\/([^/]+)\.js$/u.exec(name) ?? [];
      const { poster, ...kept } = demoCapture({ folder: folder!, name: file! });
      let capture = first;
      for (let again = 0; again < ALONE && steady(name, kept) !== steady(name, capture); again++) {
        capture = await captureDemo(name);
      }

      assert.equal(
        steady(name, kept),
        steady(name, capture),
        `src/transcripts/demos/${folder}/${file}.json is out of date: run \`node scripts/capture-transcripts.ts\``
      );
      assert.ok(poster === undefined || /\S/u.test(poster), `${name}: a poster with nothing on it`);
    }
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
});
