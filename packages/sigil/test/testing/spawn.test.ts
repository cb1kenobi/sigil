import { runOnTerminal as runOnTerminalWith } from '../../src/testing/spawn.js';
import { alt, ctrl, KEYS } from '../../src/testing/terminal.js';
import { until } from '../until.js';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `runOnTerminal()`, which is the fixture a test runner cannot do without.
 *
 * A vitest worker's streams are pipes: no `isTTY`, no `columns`. So every render
 * through a command comes out at the fallback width with no colour, which is the
 * one case that cannot fail -- a suite can be entirely green and say nothing at
 * all about what a user's terminal gets. These spawn the child the fixture
 * builds and ask it what it believes about itself, which is the only thing that
 * can say the fake works.
 *
 * The sources import nothing, so none of this needs a build: what is under test
 * is the environment the child is given, not anything the package does with it.
 */

/**
 * What a test of `runOnTerminal()` is given on a Windows runner that has stalled (SIG-1235).
 *
 * Each case spawns a node, which is 49 to 90 ms at the median for the cases that do nothing else
 * (284 Windows jobs of the 31 runs that kept their durations, read with
 * `scripts/test-durations.mjs` on 2026-12-15) and took 10.1 to 16.4 s in the four that failed, in
 * three PRs the same day. Three more passed at 6.0, 8.3 and 8.6 s. The four had nothing in common
 * but the spawn, so the budget is on every block that makes one, and not on the cases that failed.
 *
 * `SPAWN_TEST_TIMEOUT` is a test's, 90 s, as `GIT_TEST_TIMEOUT` is for a `git` (SIG-1167): about
 * five times the slowest, and above a stall that lasts as long as the Storage Service burst
 * does (22 to 56 s, SIG-1219). `SPAWN_RUN_TIMEOUT` is what the child and a wait on its screen are
 * given where a case is not about the length of either, 60 s, so that a child that never answers
 * is reported by its own message (`did not finish within 60000ms`) before vitest's takes it
 * over; `runOnTerminal()` kills a run after 30 s and a wait gives up after 5 s, both below a
 * stall. A case about a default, or about a timeout, passes its own and keeps it: the default of
 * 30 s is 1.8 times the slowest answer, which is what those few cases are left with.
 */
const SPAWN_TEST_TIMEOUT = 90_000;
const SPAWN_RUN_TIMEOUT = 60_000;

/**
 * `runOnTerminal()`, with the run's watchdog at `SPAWN_RUN_TIMEOUT` unless the case gives its own.
 * The cases that are about the default pass a `timeout` and so reach the real default, which is
 * the one they say they take.
 */
function runOnTerminal(
  opts: Parameters<typeof runOnTerminalWith>[0]
): ReturnType<typeof runOnTerminalWith> {
  return runOnTerminalWith({ timeout: SPAWN_RUN_TIMEOUT, ...opts });
}

/** A wait for a child that is yet to write, or to exit, given what the run is given. */
const SHOWN = { timeout: SPAWN_RUN_TIMEOUT };

/** What the child reports about itself, printed as JSON for one read. */
const REPORT = `
process.stdout.write(JSON.stringify({
  columns: process.stdout.columns ?? null,
  err: process.stderr.isTTY ?? false,
  envColumns: process.env.COLUMNS ?? null,
  envLines: process.env.LINES ?? null,
  force: process.env.FORCE_COLOR ?? null,
  noColor: process.env.NO_COLOR ?? null,
  out: process.stdout.isTTY ?? false,
  rows: process.stdout.rows ?? null,
  term: process.env.TERM ?? null,
}));
`;

interface Report {
  columns: number | null;
  envColumns: string | null;
  envLines: string | null;
  err: boolean;
  force: string | null;
  noColor: string | null;
  out: boolean;
  rows: number | null;
  term: string | null;
}

/** Runs `REPORT` and reads what came back. */
async function report(opts: Parameters<typeof runOnTerminal>[0] = {}): Promise<Report> {
  const ran = await runOnTerminal({ source: REPORT, ...opts });
  expect(ran.err, 'the child wrote to stderr').toBe('');
  expect(ran.code).toBe(0);
  return JSON.parse(ran.out) as Report;
}

describe('runOnTerminal()', { timeout: SPAWN_TEST_TIMEOUT }, () => {
  it('should make both streams answer the way a terminal does', async () => {
    const seen = await report({ columns: 120, rows: 40 });

    expect(seen.out).toBe(true);
    expect(seen.err).toBe(true);
    expect(seen.columns).toBe(120);
    expect(seen.rows).toBe(40);
  });

  it('should leave the streams as pipes when asked for none', async () => {
    // the control a differential needs: the interesting assertion is usually
    // that the two forms differ in the right way, which needs both halves
    const seen = await report({ tty: false });

    expect(seen.out).toBe(false);
    expect(seen.err).toBe(false);
    expect(seen.columns).toBeNull();
  });

  it('should fake only the streams it was named', async () => {
    const seen = await report({ columns: 55, tty: ['stderr'] });

    expect(seen.err).toBe(true);
    expect(seen.out).toBe(false);
    // and the size on a stream it was **not** named, which is the half the
    // README's table used to overclaim: `COLUMNS` is always set and a stream's
    // own `columns` is faked only where `tty` named it, so a run that fakes
    // stderr alone leaves `stdout.columns` as the pipe's own -- which is
    // nothing. `testing-helpers.test.ts`'s terminal run is exactly this shape
    expect(seen.envColumns).toBe('55');
    expect(seen.columns).toBeNull();
  });

  it('should set COLUMNS as well, which is what terminalWidth() reads over a stream', async () => {
    // `terminalWidth()` reads `COLUMNS` over a stream's own `columns`, which is
    // how a test says a width without a pseudo-terminal -- and it is set for a
    // piped run too, so that a differential compares one width
    const piped = await report({ columns: 55, rows: 9, tty: false });

    expect(piped.envColumns).toBe('55');
    // `LINES` with it, which is the pair `bash` and `resize` set. Nothing in
    // this library reads it -- a terminal's height comes off `stdout.rows` --
    // so it is set for the app under test, and a fixture that told the child
    // its size one of the two ways would be lying about the other
    expect(piped.envLines).toBe('9');
  });

  it('should give a terminal a TERM, because without one the colour is 0', async () => {
    // the trap this fixture exists to close: a stream claiming to be a terminal
    // with no `TERM` behind it still detects level 0, so a test asserting colour
    // would be asserting the one thing that cannot happen
    const seen = await report();

    expect(seen.term).toBe('xterm-256color');
  });

  it('should give a pipe no TERM at all', async () => {
    const seen = await report({ tty: false });

    expect(seen.term).toBeNull();
  });

  it('should clear what a CI runner sets, which would decide the colour', async () => {
    // `CI` and `GITHUB_ACTIONS` are set on every one of this repository's nine
    // CI combinations, and either decides the level for a destination claiming
    // to be a TTY -- so a fixture that left them alone would assert a different
    // colour on a laptop than on CI
    // set in the *parent* first, or the assertion is vacuous on a laptop: these
    // are set on every one of this repository's nine CI combinations and on
    // almost no development machine, so a test that only read them back would
    // pin the clearing on CI and nothing at all locally
    process.env.CI = 'true';
    process.env.GITHUB_ACTIONS = 'true';
    process.env.COLORTERM = 'truecolor';
    try {
      const ran = await runOnTerminal({
        env: { SIGIL_FIXTURE_MARKER: 'kept' },
        source: `process.stdout.write(JSON.stringify([
          process.env.CI ?? null,
          process.env.GITHUB_ACTIONS ?? null,
          process.env.COLORTERM ?? null,
          process.env.SIGIL_FIXTURE_MARKER ?? null,
        ]));`,
      });

      // the parent's own environment is otherwise kept, which is what `PATH`
      // and `HOME` depend on, and `env` goes on top
      expect(JSON.parse(ran.out)).toEqual([null, null, null, 'kept']);
    } finally {
      delete process.env.CI;
      delete process.env.GITHUB_ACTIONS;
      delete process.env.COLORTERM;
    }
  });

  it('should clear a colour variable however the platform cased it', async () => {
    // `process.env` is case-insensitive on Windows and a spread of it is an
    // ordinary object, so a `Ci` the OS handed over survives `delete env.CI` --
    // and the run would then be deciding from a variable it meant to clear, on
    // one platform of the three
    process.env.Ci = 'true';
    try {
      const ran = await runOnTerminal({
        source: `process.stdout.write(JSON.stringify(
          Object.keys(process.env).filter((k) => k.toUpperCase() === 'CI')
        ));`,
      });

      expect(JSON.parse(ran.out)).toEqual([]);
    } finally {
      delete process.env.Ci;
    }
  });

  it('should let env put back a variable it cleared, which is the escape hatch', async () => {
    // the clearing is what makes a run say what it means, and an app under test
    // may need one of those variables to be something in particular -- so `env`
    // goes on *top* of the sanitised copy rather than under it
    const seen = await report({ env: { TERM: 'dumb' } });

    expect(seen.term).toBe('dumb');
  });

  it('should force a colour level when one is asked for', async () => {
    const seen = await report({ color: 3 });

    expect(seen.force).toBe('3');
    expect(seen.noColor).toBeNull();
  });

  it('should turn colour off when asked, which outranks the terminal', async () => {
    const seen = await report({ color: false });

    expect(seen.noColor).toBe('1');
    expect(seen.force).toBeNull();
  });

  it('should pass arguments after the module', async () => {
    const ran = await runOnTerminal({
      argv: ['one', '--two'],
      source: 'process.stdout.write(JSON.stringify(process.argv.slice(1)));',
    });

    expect(JSON.parse(ran.out)).toEqual(['one', '--two']);
  });

  it('should report the exit code and stderr separately', async () => {
    const ran = await runOnTerminal({
      source: `process.stderr.write('to stderr'); process.exitCode = 3;`,
    });

    expect(ran).toEqual({ code: 3, err: 'to stderr', out: '', signal: null });
  });

  it('should run a module from a path', async () => {
    const ran = await runOnTerminal({
      // `fileURLToPath()` rather than `.pathname`, which on Windows is
      // `/C:/...` and is a path nothing can run -- and this is a test that
      // would pass on two of the three platforms CI runs
      run: fileURLToPath(new URL('fixtures/says-tty.mjs', import.meta.url)),
    });

    expect(ran.out.trim()).toBe('tty=true');
  });

  it('should decode output that spans a chunk boundary', async () => {
    // a `data` event is a `Buffer` of whatever arrived, which for a frame full
    // of multi-byte glyphs can end in the middle of one -- so the buffers are
    // concatenated and decoded once. Decoded per chunk, a split lands as
    // `U+FFFD` and an assertion about what was drawn is wrong about one cell
    const ran = await runOnTerminal({
      // well past any pipe buffer, so it certainly arrives in several reads
      source: `process.stdout.write('\\u{1F600}\\u65E5'.repeat(40000));`,
    });

    expect(ran.out).not.toContain('�');
    expect(ran.out.length).toBe(40_000 * 3);
  });

  it.each([
    ['a string', 'stdout'],
    ['a number', 42],
    ['a name it cannot fake', ['stdin']],
    ['a name with code in it', ['stdout;console.log(1)//']],
  ])('should refuse %s as tty, which reaches the preload as a reference', async (_what, tty) => {
    // each name is interpolated into a generated module as a **property
    // reference**: a string is walked a character at a time into `process.s`,
    // and a name with a semicolon in it is arbitrary code in the child. Neither
    // is reachable from TypeScript and both are one typo away from untyped
    // JavaScript, which a test file is
    await expect(
      runOnTerminal({ source: 'void 0;', tty: tty as unknown as boolean })
    ).rejects.toThrow(/runOnTerminal\(\) (?:takes `tty`|can fake)/);
  });

  it('should accept a stream named twice, which is one definition twice', async () => {
    // not a dedupe claim: `Object.defineProperty` with `configurable: true` is
    // idempotent, so the answer is the same either way. What this pins is that
    // a duplicate is not an error
    const seen = await report({ tty: ['stdout', 'stdout'] });

    expect(seen.out).toBe(true);
    expect(seen.err).toBe(false);
  });

  it.each([
    ['an empty module path', { run: '' }],
    ['an empty source', { source: '' }],
  ])('should refuse %s, which is not an answer either', async (_what, over) => {
    // `''` is not `undefined`, so it passed the test and spawned `node ''` --
    // or, for a source, a module that does nothing and exits zero, which is a
    // run that looks like it worked
    await expect(runOnTerminal(over)).rejects.toThrow(/exactly one/);
  });

  it.each([
    ['a width of null', { columns: null }],
    ['a height of null', { rows: null }],
    ['a width past a safe integer', { columns: 1e20 }],
  ])('should refuse %s', async (_what, over) => {
    // `opts.columns ?? 80` silently used 80 for a `null`, which is the mistake
    // `cells()` exists to name rather than hide -- and `Number.isInteger(1e20)`
    // is true, where a screen of 1e20 columns is an allocation nothing survives
    await expect(
      runOnTerminal({ source: 'void 0;', ...(over as Record<string, number>) })
    ).rejects.toThrow(/whole number of cells/);
  });

  it('should take the default over a timeout of zero, which is not a wait', async () => {
    // `setTimeout(fn, 0)` fires on the next tick and kills the child before it
    // has written anything, so `timeout: 0` read as "no wait" and did the
    // opposite. There is deliberately no way to turn the watchdog off
    const ran = await runOnTerminal({ source: `process.stdout.write('ok');`, timeout: 0 });

    expect(ran.out).toBe('ok');
  });

  it('should clear the colour scheme and the motion preference as well', async () => {
    // the level is what `supportsColor()` reads; the scheme and whether
    // anything animates are two more things the parent's environment decides,
    // and a child that drew a help screen with the parent's scheme left behind
    // would come out light on a laptop and dark on CI
    process.env.SIGIL_COLOR_SCHEME = 'light';
    process.env.COLORFGBG = '0;15';
    process.env.SIGIL_REDUCED_MOTION = 'reduce';
    try {
      const ran = await runOnTerminal({
        source: `process.stdout.write(JSON.stringify([
          process.env.SIGIL_COLOR_SCHEME ?? null,
          process.env.COLORFGBG ?? null,
          process.env.SIGIL_REDUCED_MOTION ?? null,
        ]));`,
      });

      expect(JSON.parse(ran.out)).toEqual([null, null, null]);
    } finally {
      delete process.env.SIGIL_COLOR_SCHEME;
      delete process.env.COLORFGBG;
      delete process.env.SIGIL_REDUCED_MOTION;
    }
  });

  it('should not leave two casings of one variable in the block', async () => {
    // `process.env` is case-insensitive on Windows, so an `Object.assign` of a
    // `Term` over a `TERM` leaves two keys for one variable and which one the
    // child sees is unspecified
    const ran = await runOnTerminal({
      env: { Term: 'dumb' },
      source: `process.stdout.write(JSON.stringify(
        Object.keys(process.env).filter((k) => k.toUpperCase() === 'TERM')
      ));`,
    });

    expect(JSON.parse(ran.out)).toEqual(['Term']);
  });

  it('should refuse to run neither or both of a module and a source', async () => {
    // two answers to "what is being run" have no right one to pick between, and
    // a silent preference is a run that ignored half of what it was handed
    await expect(runOnTerminal({})).rejects.toThrow(/exactly one/);
    await expect(runOnTerminal({ run: 'x.mjs', source: 'x' })).rejects.toThrow(/exactly one/);
  });

  it.each([
    ['a width that is not a number', { columns: Number.NaN }],
    ['a fractional width', { columns: 40.5 }],
    ['zero columns', { columns: 0 }],
    ['a height that is not a number', { rows: Number.NaN }],
  ])('should refuse %s rather than telling the child nonsense', async (_what, over) => {
    // a size is the caller's whole statement about the screen the child
    // believes it has, so silently using 80 hides the mistake -- and without
    // this the preload defines `columns` as `NaN` and the child reads it
    await expect(runOnTerminal({ source: 'void 0;', ...over })).rejects.toThrow(
      /whole number of cells/
    );
  });

  it.each([
    ['one that is not a number', Number.NaN],
    ['an infinite one', Number.POSITIVE_INFINITY],
    ['a negative one', -1],
  ])('should take the default timeout over %s', async (_what, timeout) => {
    // `Infinity >= 0` is true and node stores a delay as a signed 32-bit
    // integer, so a timeout that is not an instruction used to ask for the
    // longest wait there is and get a millisecond -- which kills the child
    // before it has written anything
    const ran = await runOnTerminal({ source: `process.stdout.write('ok');`, timeout });

    expect(ran.out).toBe('ok');
  });

  it('should clamp a timeout past what a timer can hold', async () => {
    // a *finite* one past 2^31-1 is clamped rather than thrown away, because a
    // caller who wrote it meant "as long as possible" and the ceiling is the
    // nearest answer there is
    const ran = await runOnTerminal({
      source: `process.stdout.write('ok');`,
      timeout: 2_147_483_648,
    });

    expect(ran.out).toBe('ok');
  });

  it('should kill a run that never finishes, rather than hanging the suite', async () => {
    await expect(
      runOnTerminal({
        source: 'setInterval(() => {}, 1000);',
        timeout: 300,
      })
    ).rejects.toThrow(/did not finish within 300ms/);
  });
});

/**
 * A child shaped like a full-screen program: raw mode on, the alternate screen,
 * a line per read it gets, and `q` to leave -- giving the screen back first.
 */
const FULLSCREEN = `
const ESC = String.fromCharCode(27);
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdout.write(ESC + '[?1049h' + ESC + '[?25l' + ESC + '[H' + 'ready');
let row = 1;
process.stdin.on('data', (data) => {
  if (data === 'q') {
    process.stdin.setRawMode(false);
    process.stdout.write(ESC + '[?25h' + ESC + '[?1049l');
    process.exit(0);
  }
  process.stdout.write(ESC + '[' + ++row + ';1H' + 'got ' + JSON.stringify(data));
});
`;

describe('runOnTerminal() with a terminal on stdin', { timeout: SPAWN_TEST_TIMEOUT }, () => {
  it('should make stdin answer the way a terminal does, and record raw mode', async () => {
    const run = runOnTerminal({
      source: `
        const was = process.stdin.isRaw;
        const returned = process.stdin.setRawMode(true) === process.stdin;
        process.stdout.write(JSON.stringify({
          isTTY: process.stdin.isTTY, was, returned, now: process.stdin.isRaw,
        }));
        process.stdin.setRawMode(false);
        process.stdout.write(String(process.stdin.isRaw));
      `,
      stdin: true,
    });
    const ran = await run;

    expect(ran.err).toBe('');
    expect(ran.out).toBe('{"isTTY":true,"was":false,"returned":true,"now":true}false');
  });

  it('should leave stdin as it always was unless asked, which ends at once', async () => {
    // a program that reads stdin to the end would hang on a pipe nobody closes,
    // where it used to get end-of-file; so a terminal on stdin is opt-in, and
    // `tty: true` is still the output streams only
    const ran = await runOnTerminal({
      source: `
        process.stdout.write(String(process.stdin.isTTY ?? false));
        process.stdin.on('data', () => {});
        process.stdin.on('end', () => process.stdout.write(' ended'));
      `,
    });

    expect(ran.out).toBe('false ended');
  });

  it('should deliver keys in the order they were pressed, to a program holding stdin open', async () => {
    // the bytes, joined: a pipe promises the order and not the boundaries, and
    // two writes in quick succession arrive as one read here more often than not
    const run = runOnTerminal({
      source: `
        let all = '';
        process.stdin.setRawMode(true);
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (data) => {
          all += data;
          process.stdout.write('\\rall=' + JSON.stringify(all));
          if (all.endsWith('q')) process.exit(0);
        });
        process.stdout.write('ready');
      `,
      stdin: true,
    });
    await run.waitFor('ready', SHOWN);

    await run.press('a', KEYS.up, ctrl('c'));
    await run.press(alt('x'), KEYS.enter, 'q');
    const ran = await run;

    expect(ran.out).toContain(`all=${JSON.stringify('a\u001b[A\u0003\u001bx\rq')}`);
    expect(ran.code).toBe(0);
  });

  it('should send a paste as one read with the markers a terminal writes', async () => {
    const run = runOnTerminal({
      source: `
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (data) => {
          process.stdout.write(JSON.stringify(data) + '\\n');
          process.exit(0);
        });
      `,
      stdin: true,
    });
    await run.paste('one\ntwo');
    const ran = await run;

    expect(JSON.parse(ran.out)).toBe('\u001b[200~one\ntwo\u001b[201~');
  });

  it('should replay the child as a screen, which is what a diff of frames needs', async () => {
    const run = runOnTerminal({ columns: 40, rows: 6, source: FULLSCREEN, stdin: true });
    await run.waitFor('ready', SHOWN);

    expect(run.screen.alternate).toBe(true);
    expect(run.screen.cursorHidden).toBe(true);
    expect(run.viewport[0]).toBe('ready');
    expect(run.screen.width).toBe(40);
    expect(run.viewport).toHaveLength(6);

    await run.press('z');
    await run.waitFor('got "z"', SHOWN);
    expect(run.viewport[1]).toBe('got "z"');

    await run.press('q');
    await run;
    // and it gave the screen back, which is the claim a full-screen app makes
    expect(run.screen.alternate).toBe(false);
    expect(run.screen.cursorHidden).toBe(false);
  });

  it('should show which mouse modes a program has on, and that it handed them back', async () => {
    const run = runOnTerminal({
      source: `
        const ESC = String.fromCharCode(27);
        process.stdin.setRawMode(true);
        process.stdin.setEncoding('utf8');
        process.stdout.write(ESC + '[?1006h' + ESC + '[?1003h' + 'ready');
        process.stdin.on('data', () => {
          process.stdout.write(ESC + '[?1003l' + ESC + '[?1006l');
          process.exit(0);
        });
      `,
      stdin: true,
    });
    try {
      await run.waitFor('ready', SHOWN);
      expect(run.screen.mouse).toEqual({ buttons: false, motion: true, sgr: true });

      await run.press('q');
      await run;
      expect(run.screen.mouse).toEqual({ buttons: false, motion: false, sgr: false });
    } finally {
      run.kill();
    }
  });

  it('should read the screen with a pattern as well as with text', async () => {
    const run = runOnTerminal({ source: FULLSCREEN, stdin: true });
    await run.waitFor(/^re+ady$/m, SHOWN);
    run.kill();
    await run;
  });

  // `test()` starts a `g` or `y` pattern where its last match ended, so the third
  // wait on one pattern object missed text that was on screen (SIG-1481)
  it.each([/ready/g, /ready/y])(
    'should find what is on screen with %s however often it is reused',
    async (pattern) => {
      const run = runOnTerminal({
        source: `process.stdout.write('ready'); setInterval(() => {}, 1000);`,
      });
      try {
        await run.waitFor(pattern, SHOWN);
        // the caller's own place in the pattern is neither read nor moved
        pattern.lastIndex = 3;
        for (let i = 0; i < 3; i++) {
          await run.waitFor(pattern, SHOWN);
        }
        expect(pattern.lastIndex).toBe(3);
      } finally {
        run.kill();
      }
      await run;
    }
  );

  it('should look at what is showing, not at everything that was ever written', async () => {
    // a frame is a diff, so the bytes of a repaint hold text that is no longer
    // there: matching them would find the old frame and report it as on screen
    const run = runOnTerminal({
      source: `
        const ESC = String.fromCharCode(27);
        process.stdout.write('old line');
        setTimeout(() => process.stdout.write(ESC + '[H' + 'new line'), 50);
      `,
    });

    await run.waitFor('new line', SHOWN);
    // gone from the screen, so the wait cannot succeed -- whether the program
    // has exited by now or the timeout comes first, it says what it was after
    await expect(run.waitFor('old line', { timeout: 100 })).rejects.toThrow(/"old line"/);
    expect(run.output).toContain('old line');
    await run;
  });

  it('should report a sequence the model has no answer for where the test is reading', async () => {
    // thrown from a `data` handler it would be an uncaught exception in the
    // runner, with no test to blame; remembered, it is the reader's to meet
    const run = runOnTerminal({
      source: `process.stdout.write(String.fromCharCode(27) + '[5Zthen text');`,
    });
    await run;

    await expect(run.waitFor('text')).rejects.toThrow(/unmodelled sequence/);
    expect(() => run.viewport).toThrow(/unmodelled sequence/);
    expect(() => run.lines).toThrow(/unmodelled sequence/);
    // and the screen itself, which would otherwise answer from a model that stopped
    // listening: `alternate` and `cursorHidden` frozen at what they were
    expect(() => run.screen).toThrow(/unmodelled sequence/);
  });

  it('should leave no timer behind once a wait is over', async () => {
    const timers = () => process.getActiveResourcesInfo().filter((it) => it === 'Timeout').length;
    const before = timers();

    const run = runOnTerminal({ source: `process.stdout.write('hi');` });
    await run.waitFor('hi', { timeout: 60_000 });
    await run;
    await new Promise((resolve) => setImmediate(resolve));

    expect(timers()).toBeLessThanOrEqual(before);
  });

  it('should not break the screen model on what a program asks the terminal', async () => {
    // before its first frame an app asks what the terminal is -- device
    // attributes, the version, a mode report -- and none of those draws. The
    // model threw on the first of them, which for output replayed as it
    // arrives was every full-screen app there is
    const run = runOnTerminal({
      source: `
        const ESC = String.fromCharCode(27);
        process.stdout.write(ESC + '[>q' + ESC + '[c' + ESC + '[?2026$p' + ESC + '[14t' + ESC + '[6n' + 'drawn');
      `,
    });
    await run.waitFor('drawn', SHOWN);
    expect(run.viewport[0]).toBe('drawn');
    await run;
  });

  it('should decode a character split across two writes before the screen sees it', async () => {
    const run = runOnTerminal({
      source: `
        const bytes = Buffer.from('日本');
        process.stdout.write(bytes.subarray(0, 2));
        setTimeout(() => process.stdout.write(bytes.subarray(2)), 50);
      `,
    });
    await run.waitFor('日本', SHOWN);
    expect(run.viewport[0]).toBe('日本');
    await run;
  });

  it('should reject a wait the program exited before satisfying, showing the screen', async () => {
    const run = runOnTerminal({ source: `process.stdout.write('goodbye');`, stdin: true });

    await expect(run.waitFor('hello', SHOWN)).rejects.toThrow(/exited before.*"hello".*goodbye/s);
    await run;
  });

  it('should reject a wait that times out, and leave no timer or process behind', async () => {
    const run = runOnTerminal({ source: 'setInterval(() => {}, 1000);', stdin: true });

    await expect(run.waitFor('never', { timeout: 100 })).rejects.toThrow(
      /did not show "never" within 100ms/
    );
    run.kill();
    expect((await run).signal).toBe('SIGTERM');
  });

  it('should refuse to type into a run that was not given a terminal on stdin', async () => {
    const run = runOnTerminal({ source: `process.stdout.write('x');` });

    await expect(run.press('a')).rejects.toThrow(/stdin: true/);
    await expect(run.paste('a')).rejects.toThrow(/stdin: true/);
    await run;
  });

  it('should refuse to type into a program that has gone', async () => {
    const run = runOnTerminal({ source: 'void 0;', stdin: true });
    await run;

    await expect(run.press('a')).rejects.toThrow(/already exited/);
  });

  it('should refuse what is not text, naming the method, as the in-process terminal does', async () => {
    const run = runOnTerminal({ source: 'setTimeout(() => {}, 100);', stdin: true });

    await expect(run.press(undefined as never)).rejects.toThrow(/press\(\) takes the reads/);
    await expect(run.paste(undefined as never)).rejects.toThrow(/paste\(\) takes the text/);
    await expect(run.waitFor(42 as never)).rejects.toThrow(/waitFor\(\) takes text or a pattern/);
    await run;
  });

  it('should reject every method of a run that was refused, with the refusal', async () => {
    const run = runOnTerminal({});

    await expect(run).rejects.toThrow(/exactly one/);
    await expect(run.press('a')).rejects.toThrow(/exactly one/);
    await expect(run.waitFor('a')).rejects.toThrow(/exactly one/);
    expect(run.viewport).toHaveLength(24);
  });

  describe('when the run fails', () => {
    /**
     * Every unhandled rejection that reaches the process while `body` runs and settles.
     *
     * `body` is handed the list as it fills, to wait for one that is going to arrive. What `settleMs`
     * waits out afterwards is one that must not, which is why it is a fixed time (SIG-1241).
     */
    async function unhandledDuring(
      body: (seen: readonly unknown[]) => Promise<void>,
      settleMs = 100
    ): Promise<unknown[]> {
      const seen: unknown[] = [];
      const listener = (reason: unknown): void => void seen.push(reason);
      // the runner's own listeners are set aside while this one is the only one,
      // or a rejection a test is here to observe is also an unhandled error that
      // fails the whole run
      const runners = process.listeners('unhandledRejection');
      process.removeAllListeners('unhandledRejection');
      process.on('unhandledRejection', listener);
      try {
        await body(seen);
        await new Promise((resolve) => setTimeout(resolve, settleMs));
      } finally {
        process.off('unhandledRejection', listener);
        for (const it of runners) {
          process.on('unhandledRejection', it);
        }
      }
      return seen;
    }

    it('should tell a wait and a key that the program never started, with the spawn error', async () => {
      // a `cwd` that is not there is `spawn ENOENT` as an event, and a wait that
      // was told "the program exited before the screen showed" had been given
      // the wrong cause: nothing ever ran
      const missing = join(tmpdir(), 'sigil-no-such-directory-sig309');
      const seen = await unhandledDuring(async () => {
        const run = runOnTerminal({ cwd: missing, source: 'void 0;', stdin: true });

        await expect(run.waitFor('x')).rejects.toThrow(/ENOENT/);
        await expect(run.press('a')).rejects.toThrow(/ENOENT/);
        await expect(run.paste('a')).rejects.toThrow(/ENOENT/);
      });

      expect(seen, 'the spawn error arrived a second time, with nobody to hear it').toEqual([]);
    });

    it('should still report the run timing out after a wait that was expected to fail', async () => {
      // the test passes: it asked for a wait that cannot succeed, caught the
      // rejection, and walked away from a child that is killed for time later.
      // That kill is the run's own failure and nothing delivered it, so it is
      // reported -- marking the whole run handled because *a* method rejected hid
      // exactly the leak this guards
      const seen = await unhandledDuring(async (heard) => {
        const run = runOnTerminal({
          source: 'setInterval(() => {}, 1000);',
          stdin: true,
          timeout: 300,
        });
        await run.waitFor('never', { timeout: 50 }).catch(() => {});
        // the kill for time is what is waited for, and it is reported when it comes
        await until(() => expect(heard).toHaveLength(1));
        // told the cause when asked, though it is too late to have been the first to hear
        await expect(run.press('a')).rejects.toThrow(/did not finish within 300ms/);
      }, 100);

      expect(seen).toHaveLength(1);
      expect(String(seen[0])).toMatch(/did not finish within 300ms/);
    });

    it('should still report the run timing out after a key refused for its own reason', async () => {
      // `press()` rejects here because the run has no terminal on stdin, which
      // says nothing about whether the run finishes
      const seen = await unhandledDuring(async (heard) => {
        const run = runOnTerminal({ source: 'setInterval(() => {}, 1000);', timeout: 200 });
        await expect(run.press('a')).rejects.toThrow(/stdin: true/);
        await until(() => expect(heard).toHaveLength(1));
      }, 100);

      expect(seen).toHaveLength(1);
      expect(String(seen[0])).toMatch(/did not finish within 200ms/);
    });

    it('should tell a wait that is pending when the run is killed for time, and why', async () => {
      const run = runOnTerminal({
        source: 'setInterval(() => {}, 1000);',
        stdin: true,
        timeout: 200,
      });

      await expect(run.waitFor('never', { timeout: 5000 })).rejects.toThrow(
        /did not finish within 200ms/
      );
    });

    it('should report a refusal once, through the method that was used', async () => {
      const seen = await unhandledDuring(async () => {
        const run = runOnTerminal({});
        await expect(run.press('a')).rejects.toThrow(/exactly one/);
      });

      expect(seen, 'the refusal arrived again from the handle nobody awaited').toEqual([]);
    });

    it('should still reject the handle itself for a caller that awaits that', async () => {
      // marking it handled must not make it silent: `await run` is the other way
      // to ask, and a promise that stopped rejecting would be a test that passes
      const run = runOnTerminal({});
      await run.press('a').catch(() => {});

      await expect(run).rejects.toThrow(/exactly one/);
    });
  });
});

/**
 * Every block of this file that spawns is given the budget, so a block added later is not the
 * next ticket (SIG-1235). It reads this file, like `git-budget.test.ts` reads the ones beside it,
 * and it sees the top-level `describe()` and what it is given, not which case inside one spawns.
 */
describe('the budget of the cases above (SIG-1235)', () => {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const blocks = [...source.matchAll(/^describe\b([\s\S]*?) => \{$/gm)]
    .map((match) => match[1]!)
    .filter((head) => !head.includes('SIG-1235'));

  it('should find the blocks it checks, or the check below says nothing', () => {
    expect(blocks.length).toBeGreaterThanOrEqual(2);
  });

  it('should give every top-level describe SPAWN_TEST_TIMEOUT', () => {
    expect(blocks.filter((head) => !/\btimeout:\s*SPAWN_TEST_TIMEOUT\b/.test(head))).toEqual([]);
  });

  it('should hold the watchdog of a run below the budget of the case that waits for it', () => {
    expect(SPAWN_RUN_TIMEOUT).toBeLessThan(SPAWN_TEST_TIMEOUT);
    expect(SPAWN_RUN_TIMEOUT).toBeGreaterThan(30_000);
  });
});
