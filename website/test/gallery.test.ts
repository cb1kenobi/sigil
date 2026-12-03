import { readRecording, RECORDINGS_PATH, recordings } from '../src/lib/gallery-data.ts';
import {
  exampleRepoPath,
  GALLERY,
  GALLERY_HREF,
  recordingHref,
  startCommand,
} from '../src/lib/gallery.ts';
import { activeSection, NAV_ITEMS } from '../src/lib/nav.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * The examples gallery against the examples it plays (SIG-298).
 *
 * Whether a recording is *current* is `packages/cli/test/recordings.test.ts`'s
 * question, since it takes a build of the framework and a run of every example.
 * This is the other half: that the page lists exactly the examples there are,
 * that each has a recording the player can read, and that nothing the page links
 * to is missing.
 */

const REPO = join(process.cwd(), '..');
const EXAMPLES = join(REPO, 'examples');

/** The directories of `examples/` that are examples, which is those with a manifest. */
const found = readdirSync(EXAMPLES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(EXAMPLES, entry.name, 'package.json')))
  .map((entry) => entry.name)
  .toSorted();

describe('the examples gallery', () => {
  it('should list every example, once, and nothing that is not one', () => {
    assert.ok(found.length > 0, 'examples/ has examples');
    assert.deepEqual(GALLERY.map((entry) => entry.slug).toSorted(), found);
  });

  it('should have a recording for each, and no recording for anything else', () => {
    assert.deepEqual(
      readdirSync(RECORDINGS_PATH).toSorted(),
      GALLERY.map((entry) => `${entry.slug}.cast`).toSorted()
    );
    for (const entry of GALLERY) {
      assert.ok(recordingHref(entry.slug).endsWith(`/${entry.slug}.cast`), entry.slug);
    }
  });

  it('should say what each is, in words of its own', () => {
    for (const entry of GALLERY) {
      assert.ok(entry.blurb.length > 40, entry.slug);
      assert.match(entry.blurb, /\.$/u, entry.slug);
    }
    assert.equal(new Set(GALLERY.map((entry) => entry.blurb)).size, GALLERY.length);
  });

  it('should name the command that runs each, from the package it is', () => {
    for (const entry of GALLERY) {
      const manifest = JSON.parse(
        readFileSync(join(REPO, exampleRepoPath(entry.slug), 'package.json'), 'utf-8')
      ) as { name: string; scripts: Record<string, string> };

      assert.equal(startCommand(entry.slug), `pnpm --filter ${manifest.name} start`, entry.slug);
      assert.ok(manifest.scripts.start, `${entry.slug} has a start script`);
    }
  });

  it("should be where the header's Examples item goes", () => {
    assert.equal(NAV_ITEMS.find((item) => item.section === 'examples')?.href, GALLERY_HREF);
    assert.equal(activeSection(GALLERY_HREF), 'examples');
  });
});

describe('each recording', () => {
  const all = recordings();

  it('should be asciicast v2, which is what the player reads, at a size a page can hold', () => {
    for (const entry of GALLERY) {
      const recording = all.get(entry.slug);

      assert.ok(recording, entry.slug);
      assert.ok(recording.columns >= 40 && recording.columns <= 160, `${entry.slug} columns`);
      assert.ok(recording.rows >= 10 && recording.rows <= 50, `${entry.slug} rows`);
    }
  });

  it('should play for long enough to show something, and have a poster inside it', () => {
    for (const entry of GALLERY) {
      const recording = all.get(entry.slug);

      assert.ok(recording && recording.duration >= 3, `${entry.slug} is short`);
      assert.ok(recording.duration <= 60, `${entry.slug} is a short session`);
      assert.ok(entry.poster > 0 && entry.poster < recording.duration, `${entry.slug} poster`);
    }
  });

  it('should be made of output events in time order, each a string', () => {
    for (const entry of GALLERY) {
      const lines = readFileSync(join(RECORDINGS_PATH, `${entry.slug}.cast`), 'utf-8')
        .split('\n')
        .filter((line) => line !== '')
        .slice(1);
      let last = 0;

      assert.ok(lines.length > 5, entry.slug);
      for (const line of lines) {
        const [at, kind, text] = JSON.parse(line) as [number, string, string];

        assert.equal(kind, 'o', entry.slug);
        assert.equal(typeof text, 'string', entry.slug);
        assert.ok(at >= last, `${entry.slug} goes back in time at ${at}`);
        last = at;
      }
    }
  });

  it('should be refused when it is not asciicast v2', () => {
    assert.throws(() => readRecording('{"version":3,"width":80,"height":24}\n'), /asciicast v2/u);
    assert.throws(() => readRecording('{"version":2,"width":"80","height":24}\n'), /asciicast v2/u);
  });

  it('should read its length off the last event', () => {
    const text = '{"version":2,"width":80,"height":24}\n[0.5,"o","a"]\n[2.25,"o",""]\n';

    assert.deepEqual(readRecording(text), { columns: 80, duration: 2.25, rows: 24 });
  });
});
