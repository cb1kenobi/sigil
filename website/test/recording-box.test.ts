import { CONTROL_BAR_PX, LINE_HEIGHT, recordingBox } from '../src/lib/recording-box.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

/**
 * The box a recording's player reserves, against the player's own figures (SIG-1259).
 *
 * `RecordingPlayer` drew about forty pixels taller than the box it was laid out in,
 * because the box held the terminal alone and the player draws the terminal, padded,
 * with a control bar under it. What the page does is a browser's to say, and the pull
 * request that fixed it measured it in one; what this holds is the other half, that
 * the figures the box is made from are the ones the installed package draws with, so
 * that an upgrade that moves one fails here and not as an overlap on the page.
 */

const BUNDLE = join(process.cwd(), 'node_modules', 'asciinema-player', 'dist', 'bundle');
const css = readFileSync(join(BUNDLE, 'asciinema-player.css'), 'utf8');
const js = readFileSync(join(BUNDLE, 'asciinema-player.js'), 'utf8');

/** A number out of the installed package, or a failure that says which one went missing. */
function figure(source: string, pattern: RegExp, what: string): number {
  const match = pattern.exec(source);
  assert.ok(match?.[1], `the installed player no longer says ${what}`);
  return Number(match[1]);
}

describe('the box a recording reserves', () => {
  it('should reserve the control bar the player adds under the terminal', () => {
    assert.equal(
      figure(js, /const CONTROL_BAR_HEIGHT = (\d+);/u, 'its control bar height'),
      CONTROL_BAR_PX
    );
    assert.equal(
      figure(
        css,
        /div\.ap-player div\.ap-control-bar \{[^}]*?\n\s*height: (\d+)px;/u,
        'its control bar CSS height'
      ),
      CONTROL_BAR_PX
    );
  });

  it('should reserve the padding the player puts around the terminal', () => {
    const x = figure(css, /--pad-x: calc\(1ch \* (\d+) \/ 8\);/u, 'its horizontal padding');
    const y = figure(
      css,
      /--pad-y: calc\(var\(--term-line-height\) \* (\d+) \/ 24\);/u,
      'its vertical padding'
    );
    const [width, height] = recordingBox(80, 24).aspectRatio.split(' / ').map(Number) as [
      number,
      number,
    ];

    // the terminal is its cells and a padding on each side, in cells across and in lines down
    assert.ok(Math.abs(width - (80 + (2 * x) / 8) * 0.6) < 1e-9, 'the padding across');
    assert.ok(Math.abs(height - (24 + (2 * y) / 24) * LINE_HEIGHT) < 1e-9, 'the padding down');
  });

  it('should not let a small terminal grow past the width its columns take', () => {
    assert.equal(recordingBox(80, 24).maxWidth, 840);
    assert.equal(recordingBox(60, 22).maxWidth, 630);
  });
});
