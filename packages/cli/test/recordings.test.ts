import { POSTER, readCast, writeCast } from './recordings/cast.ts';
import { EXAMPLES, hasNoScreen } from './recordings/examples.ts';
import { HOME_HERO_CAST, homeHero } from './recordings/home-hero.ts';
import { SCRIPTS } from './recordings/index.ts';
import { record, type Recorder, type Script } from './recordings/recorder.ts';
import { useApp } from '@ttylabs/sigil/app';
import { text } from '@ttylabs/sigil/element';
import { State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
import { Screen } from '@ttylabs/sigil/testing';
import { pbkdf2 } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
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
      // a command-line example takes no screen, so there is nothing to record (SIG-1246)
      .filter((entry) => !hasNoScreen(entry.name))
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

  // SIG-1056: the editor's file tree reads a directory on the thread pool, in real time,
  // and a slow disk was a script that pressed Enter on a tree with nothing in it
  it.skipIf(process.platform === 'win32')(
    'should wait for a slow disk, and record what it records on a quick one',
    async () => {
      const script = SCRIPTS.find((candidate) => candidate.name === 'editor');
      if (script === undefined) {
        throw new Error('there is no editor script');
      }
      const slow: Script = {
        ...script,
        run(rec) {
          // every thread of the pool busy once the script has imported what it needs, so that
          // the tree's read queues behind them for far longer than the virtual second the
          // script holds before it presses a key
          const start = rec.start.bind(rec);
          rec.start = (...args) => {
            for (let i = 0; i < 4; i++) {
              pbkdf2('x', 'y', 3_000_000, 64, 'sha512', () => {});
            }
            return start(...args);
          };
          return script.run(rec);
        },
      };

      const cast = await record(slow);

      expect(cast).toBe(readFileSync(castFile('editor'), 'utf-8'));
    },
    60_000
  );

  // SIG-847: an app that loads as it starts says when it has, and the recording waits for that
  // rather than for a number of milliseconds
  describe('an app that calls ready()', () => {
    /** A script over an app that is loaded once `until` settles, on a timer the clock does not fake. */
    function loads(until: () => Promise<unknown>, waitsForReady: boolean): Script {
      return {
        columns: 20,
        name: 'loads',
        rows: 3,
        run: async (rec) => {
          const state = new State('loading');
          await rec.start(() => {
            const app = useApp();
            void until().then(() => {
              state.set('loaded');
              app.ready();
            });
            return ui`<text>${() => state.get()}</text>`;
          });
          rec.expect('loaded');
          await rec.hold(100);
        },
        title: 'loads',
        waitsForReady,
      };
    }

    it('should be recorded the same whether the load takes no time or a good deal', async () => {
      const quick = await record(loads(() => sleep(0), true));
      const slow = await record(loads(() => sleep(300), true));

      expect(slow).toBe(quick);
      const { events, header } = readCast(quick);
      const screen = new Screen(header.width, header.height);
      for (const [, , output] of events) {
        screen.write(output);
      }
      expect(screen.viewport[0]).toBe('loaded');
    });

    it('should record the load as it lands when the script does not wait for it', async () => {
      // the other half: with no wait the first slice of time is taken at once, which is
      // what a recording of a slow load would differ in
      // a load that has not landed by the first slice, because nothing lets it: it is held
      // here, so that how long the slices take cannot decide the test
      let land: () => void = () => {};
      const held = new Promise<void>((resolve) => {
        land = resolve;
      });
      const script = loads(() => held, false);
      let started: Recorder | undefined;
      await expect(
        record({
          ...script,
          run: (rec) => {
            started = rec;
            return script.run(rec);
          },
        })
      ).rejects.toThrow(/expected loaded on screen/);
      // record() threw before it put the app away, so the test does
      land();
      started?.app.exit();
      await started?.app.exited;
    });

    it('should fail with the screen when the app ends before it calls ready()', async () => {
      const script: Script = {
        columns: 20,
        name: 'ends',
        rows: 3,
        run: async (rec) => {
          await rec.start(() => {
            useApp().exit();
            return text('bye');
          });
        },
        title: 'ends',
        waitsForReady: true,
      };

      await expect(record(script)).rejects.toThrow(/ended before it called ready\(\)/);
    });
  });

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

/**
 * The recording in the home page's hero. Not one of the examples', so it is kept outside
 * their directory, and it repaints for as long as it plays, so it has a bound of its own.
 */
describe('the recording in the home page hero', () => {
  it('should be what its script records now; if not, run `pnpm record`', async () => {
    await expect(await record(homeHero)).toMatchFileSnapshot(HOME_HERO_CAST);
  }, 60_000);

  it('should mark one poster, on a screen of its own size', () => {
    const { events, header } = readCast(readFileSync(HOME_HERO_CAST, 'utf-8'));

    expect({ columns: header.width, rows: header.height }).toEqual({
      columns: homeHero.columns,
      rows: homeHero.rows,
    });
    expect(events.filter(([, kind]) => kind === 'm')).toHaveLength(1);
  });

  it('should stay small enough to be fetched by every visitor to the home page', () => {
    expect(Buffer.byteLength(readFileSync(HOME_HERO_CAST))).toBeLessThan(300_000);
  });
});
