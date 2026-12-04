import { POSTER, readCast, writeCast } from './recordings/cast.ts';
import { EXAMPLES } from './recordings/examples.ts';
import { SCRIPTS } from './recordings/index.ts';
import { record } from './recordings/recorder.ts';
import { Screen } from '@ttylabs/sigil/testing';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The recordings of the examples, against the examples they record.
 *
 * Each is a scripted session run on the testing terminal and committed under
 * `website/public/recordings/`, where the gallery plays it. A recording is made
 * of nothing the machine decides -- its times are the recorder's, its apps are
 * handed made-up data, and its terminal is a model -- so running a script again
 * gives the same bytes, and that is what this compares: a recording that is not
 * what its script records now is out of date, which is what a change to an
 * example, a component or a theme does to every screen it draws.
 *
 * Run `pnpm record` to write them again, which is this file with vitest's `-u`.
 * It needs `@ttylabs/sigil` built, and the examples' own dependencies installed.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(root, 'website/public/recordings');

/** Where one recording is kept. */
function castFile(name: string): string {
  return join(OUT, `${name}.cast`);
}

/**
 * The examples whose recordings print a path or a name made with the platform's
 * own separator, which is a backslash on Windows. What they show is the same
 * session either way, and the file is the posix one; so the comparison is made
 * on the platforms that write it, and the example's own suite is what runs on
 * the rest.
 */
const POSIX_ONLY = new Set(['disk-usage', 'editor', 'file-manager']);

/**
 * Names the scripts make up -- a user in a process table, a directory under a made-up
 * home -- which are also somebody's real user name on a machine that runs the suite as
 * `root` in a container. A name here cannot be told from the fixture's, which is the
 * limit of asking whether a recording holds the user's.
 */
const MADE_UP = new Set(['dev', 'postgres', 'redis', 'root', 'syslog', 'www']);

describe('a cast', () => {
  it('should write what sources.test.ts refuses as an escape, and read it back as it was', () => {
    // a joiner inside an emoji, a no-break space, the blank braille cell and a
    // bidi override: each is invisible in a diff, and the formatter would turn
    // an escape written for one into the character itself, so they are built
    const text = [0x200d, 0xa0, 0x2800, 0x202e, 0x1b]
      .map((code) => String.fromCharCode(code))
      .join('');
    const cast = writeCast({ columns: 10, rows: 2, title: 't' }, [{ at: 1500, text }]);

    for (const char of text) {
      expect(cast).not.toContain(char);
    }
    expect(cast).toContain('\\u200d');
    expect(readCast(cast).events).toEqual([[1.5, 'o', text]]);
  });

  it('should write a marker as an event that writes nothing, and read it back as one', () => {
    const cast = writeCast({ columns: 10, rows: 2, title: 't' }, [
      { at: 500, text: 'a' },
      { at: 500, kind: 'm', text: POSTER },
    ]);

    expect(readCast(cast).events).toEqual([
      [0.5, 'o', 'a'],
      [0.5, 'm', POSTER],
    ]);
  });
});

describe('the recordings of the examples', () => {
  it('should be one for every example, and nothing else', () => {
    const examples = readdirSync(EXAMPLES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted();

    expect(SCRIPTS.map((script) => script.name).toSorted()).toEqual(examples);
    expect(readdirSync(OUT).toSorted()).toEqual(examples.map((name) => `${name}.cast`));
  });

  for (const script of SCRIPTS) {
    describe(script.name, () => {
      it.skipIf(POSIX_ONLY.has(script.name) && process.platform === 'win32')(
        'should be what its script records now; if not, run `pnpm record`',
        async () => {
          const cast = await record(script);

          await expect(cast).toMatchFileSnapshot(castFile(script.name));
        },
        60_000
      );

      it('should replay, on a screen of its own size, to a screen with something on it', () => {
        const { events, header } = readCast(readFileSync(castFile(script.name), 'utf-8'));
        const screen = new Screen(header.width, header.height);

        expect(header.version).toBe(2);
        expect({ columns: header.width, rows: header.height }).toEqual({
          columns: script.columns,
          rows: script.rows,
        });
        expect(events.length).toBeGreaterThan(5);
        let last = 0;
        for (const [at, kind, text] of events) {
          expect(['m', 'o']).toContain(kind);
          expect(at).toBeGreaterThanOrEqual(last);
          last = at;
          if (kind === 'o') {
            screen.write(text);
          }
        }
        expect(screen.alternate).toBe(!script.inline);
        expect(screen.viewport.filter((row) => row !== '').length).toBeGreaterThan(5);
      });
    });
  }

  describe('every file', () => {
    const files = readdirSync(OUT).map((name) => ({
      name,
      text: readFileSync(join(OUT, name), 'utf-8'),
    }));

    it('should say nothing of the machine it was made on', () => {
      // each of these is something a script could have let through by running the
      // example on the real thing -- and the first run of a script that did is the
      // one a developer commits
      const mine = [
        root,
        tmpdir(),
        homedir(),
        hostname(),
        userInfo().username,
        process.cwd(),
        process.env.USER,
        process.env.LOGNAME,
      ].filter(
        (value): value is string =>
          typeof value === 'string' && value.length > 2 && !MADE_UP.has(value)
      );

      for (const { name, text } of files) {
        for (const value of new Set(mine)) {
          // escaped the way the file writes it: a backslash path is `\\` there
          expect(text, `${name} holds ${JSON.stringify(value)}`).not.toContain(
            JSON.stringify(value).slice(1, -1)
          );
        }
        expect(text, `${name} holds a path under the temp directory`).not.toMatch(
          /sigil-recording|\/var\/folders|\/private\/tmp|\/tmp\/|AppData/
        );
      }
    });

    it('should mark its poster once, which is how the gallery picks the frame it shows first', () => {
      for (const { name, text } of files) {
        const markers = readCast(text).events.filter(([, kind]) => kind === 'm');

        expect(
          markers.map(([, , label]) => label),
          name
        ).toEqual([POSTER]);
      }
    });

    it('should carry no timestamp, which would change every time it was written', () => {
      for (const { name, text } of files) {
        const { header } = readCast(text);
        expect(Object.keys(header).toSorted(), name).toEqual([
          'height',
          'title',
          'version',
          'width',
        ]);
      }
    });

    it('should be small: a recording is a short scripted session', () => {
      // 100 kB each is far over what any of them is, and a recording that grows
      // past it has stopped being short -- or has been made at truecolor over
      // something that repaints on every frame
      for (const { name, text } of files) {
        expect(Buffer.byteLength(text), name).toBeLessThan(100_000);
      }
    });
  });
});
