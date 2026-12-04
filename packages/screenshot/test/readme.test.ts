import { EXAMPLES, OUT, RECORDINGS, renderReadmeImage } from './readme-image.js';
import { decodePng, encodePng } from '@ttylabs/sigil/png';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The picture at the top of the repository README, against the recordings it is made from.
 *
 * It is generated, so it can go stale the way a recording does: an example changes, `pnpm record`
 * writes its recording again, and the README goes on showing the old screen. Compared as decoded
 * pixels and not as PNG bytes, because the encoder is `@ttylabs/sigil/png`'s to change and
 * compression is not the same bytes on every node -- the rule the goldens beside this file follow.
 *
 * `pnpm readme` writes it again, and it is this file with vitest's `-u`, the way `pnpm record` is
 * `recordings.test.ts` with it: the update mode is asked of the snapshot state the run already has,
 * so there is no variable to set and nothing for a Windows shell to get wrong.
 */

const root = resolve(RECORDINGS, '../../..');
const readme = readFileSync(join(root, 'README.md'), 'utf8');

describe('the README picture', () => {
  it('should be what its recordings give now; if not, run `pnpm readme`', () => {
    const actual = renderReadmeImage();
    // `-u` is "all", and a run in CI is "none", where a missing file is a failure and not a fresh one
    const state = expect.getState().snapshotState as unknown as
      | { _updateSnapshot?: string }
      | undefined;
    if (state?._updateSnapshot === 'all') {
      writeFileSync(OUT, encodePng(actual));
    }
    const expected = decodePng(readFileSync(OUT));

    expect([actual.width, actual.height]).toEqual([expected.width, expected.height]);
    let differ = 0;
    for (let i = 0; i < actual.data.length; i++) {
      if (actual.data[i] !== expected.data[i]) {
        differ++;
      }
    }
    expect(differ, `${differ} bytes differ from ${relative(root, OUT)}`).toBe(0);
  });

  it('should be of examples that have a recording', () => {
    const recorded = readdirSync(RECORDINGS).map((name) => name.replace(/\.cast$/u, ''));

    for (const name of EXAMPLES) {
      expect(recorded, name).toContain(name);
    }
    expect(new Set(EXAMPLES).size).toBe(EXAMPLES.length);
  });

  it('should stay small enough to load quickly', () => {
    // the ticket's aim was about 1 MB in all, and the README loads nothing else raster
    expect(readFileSync(OUT).length).toBeLessThan(1_000_000);
  });

  it('should be what the README shows, beside a logo for each colour scheme', () => {
    const files = [...readme.matchAll(/(?:src|srcset)="([^":]+)"/gu)].map((match) => match[1]!);

    // the address the README writes, which is `/`-separated whatever the platform
    expect(files).toContain('.github/readme/examples.png');
    expect(OUT).toBe(join(root, '.github/readme/examples.png'));
    for (const file of files) {
      expect(existsSync(join(root, file)), `${file} is not in the repository`).toBe(true);
    }
    expect(readme).toContain('prefers-color-scheme: dark');
    expect(readme).toContain('prefers-color-scheme: light');
  });
});
