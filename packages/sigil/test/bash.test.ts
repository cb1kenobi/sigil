import {
  ADD_ITEM,
  BASH_ATTEMPTS,
  BASH_BOUND,
  BASH_TEST,
  execBashSync,
  forgetOutage,
  spawnBashSync,
  type BashOptions,
} from './bash.js';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

/**
 * The retry of a Git Bash that did not start (SIG-1212).
 *
 * The stand-in is a node script behind `process.execPath`, which is a real spawn on every platform
 * with nothing to install: a `.cmd` cannot be started without a shell on Windows, and a shell
 * script cannot be started there at all. What it does is what the CI log shows a Git Bash doing:
 * the `add_item` line on stderr, nothing on stdout, a non-zero exit. A log file it appends a byte
 * to says how many times it ran.
 */

const dir = mkdtempSync(join(tmpdir(), 'sigil-bash-test-'));

afterAll(() => {
  rmSync(dir, { force: true, recursive: true });
});

// an outage one case marks is that case's: every other case starts with every start
afterEach(() => {
  forgetOutage();
});

/** The line of a CI log (run 49249973608), as a Git Bash writes it. */
const CRASH =
  '      0 [main] bash (8784) C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe: *** fatal error - ' +
  'add_item ("\\??\\C:\\Program Files\\Git", "/", ...) failed, errno 1\n';

/** The stand-in: what it does is chosen by its second argument, and it counts its runs in a file. */
const STAND_IN = `
const { appendFileSync, readFileSync } = require('node:fs');
const [log, mode] = process.argv.slice(2);
appendFileSync(log, 'x');
const run = readFileSync(log, 'utf8').length;
const crash = () => {
  process.stderr.write('[run ' + run + '] ' + process.env.STAND_IN_CRASH);
  process.exit(5);
};
const other = () => {
  process.stderr.write('[run ' + run + '] bash: nope: command not found\\n');
  process.exit(127);
};
const answer = () => process.stdout.write('ran ' + run + ' ' + process.env.STAND_IN_MARK + '\\n');
const modes = {
  once: () => (run === 1 ? crash() : answer()),
  // four deaths, then an answer: one reading of run 49436891170 (SIG-1234)
  outage: () => (run < 5 ? crash() : answer()),
  // eight deaths, then an answer: the longest outage on record, 107 s (SIG-1234)
  longest: () => (run < 9 ? crash() : answer()),
  always: crash,
  ran: answer,
  // a crash, then a start that never ends, for a bound that ends the second one partway through
  'then-hang': () => (run === 1 ? crash() : setInterval(() => {}, 1000)),
  other,
  stdout: () => { process.stdout.write(process.env.STAND_IN_CRASH); process.exit(1); },
  clean: () => { process.stderr.write(process.env.STAND_IN_CRASH); process.exit(0); },
  'then-other': () => (run === 1 ? crash() : other()),
  hang: () => setInterval(() => {}, 1000),
};
modes[mode]();
`;
const program = join(dir, 'stand-in.cjs');

writeFileSync(program, STAND_IN);

let counter = 0;

/** A run of the stand-in in a mode, with a log of its own. */
function standIn(mode: string, options: BashOptions = {}) {
  const log = join(dir, `runs-${counter++}`);

  return {
    args: [program, log, mode],
    options: {
      ...options,
      env: { ...process.env, STAND_IN_CRASH: CRASH, STAND_IN_MARK: 'marked' },
    },
    /** How many times it ran. */
    runs: () => (existsSync(log) ? readFileSync(log, 'utf8').length : 0),
  };
}

/** Starts the stand-in through `spawnBashSync()`. */
function start(mode: string, options: BashOptions = {}) {
  const stand = standIn(mode, options);

  return { result: spawnBashSync(process.execPath, stand.args, stand.options), runs: stand.runs() };
}

/** What `execBashSync()` throws for the stand-in. */
function failure(mode: string): Error {
  const stand = standIn(mode);

  try {
    execBashSync(process.execPath, stand.args, stand.options);
  } catch (error) {
    return error as Error;
  }

  throw new Error(`the stand-in did not fail in mode ${mode}`);
}

// up to nine spawns of node a call, and as many as nineteen a case: a stalled Windows spawn of node is
// 10 s to 23 s, so the config's 10 s is no limit for them
describe('a Git Bash that crashed at startup', { timeout: BASH_TEST }, () => {
  it('should be started again, and answer with the attempt that ran', () => {
    const { result, runs } = start('once');

    expect(result.status).toBe(0);
    // the environment reached the second attempt, which is the one that printed it
    expect(result.stdout).toBe('ran 2 marked\n');
    expect(result.stderr).toBe('');
    expect(runs).toBe(2);
    // the crash is kept, with what it said, for whoever wants to know it happened
    expect(result.attempts.map((attempt) => attempt.status)).toEqual([5, 0]);
    expect(result.attempts[0]?.stderr).toContain('add_item');
  });

  it('should be started at most BASH_ATTEMPTS times, and still fail when every one crashed', () => {
    const { result, runs } = start('always');

    // the number is written out: "eight more attempts" is a limit somebody should have to change
    // on purpose
    expect(BASH_ATTEMPTS).toBe(9);
    expect(runs).toBe(9);
    expect(result.attempts).toHaveLength(9);
    expect(result.status).toBe(5);
    expect(result.stderr).toMatch(ADD_ITEM);
  });

  it('should be started through four crashes, which is the reading of the outage one Windows job logged', () => {
    // run 49436891170 logged three crashes in the failed case. The next case took 15,981 ms,
    // one crash and an answer, so four deaths then a run is the reading of that window.
    // Stopping at three is the failure that job recorded, in both files at once (SIG-1234)
    const { result, runs } = start('outage');

    expect(runs).toBe(5);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('ran 5 marked\n');
    expect(result.stderr).toBe('');
    expect(result.attempts.map((attempt) => attempt.status)).toEqual([5, 5, 5, 5, 0]);
  });

  it('should be started through eight crashes, which is the longest outage on record', () => {
    // the SIG-1212 jobs made a file 75 s to 107 s longer than its median. ceil(107 / 15.1) + 1
    // is 9 starts. Three, SIG-1212's cap, ride out about 30 s, and a 75 s outage needs 6 (SIG-1234)
    const { result, runs } = start('longest');

    expect(runs).toBe(9);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('ran 9 marked\n');
    expect(result.stderr).toBe('');
    expect(result.attempts.map((attempt) => attempt.status)).toEqual([5, 5, 5, 5, 5, 5, 5, 5, 0]);
  });

  it('should fail with the stderr of every attempt in the message', () => {
    const { message } = failure('always');

    expect(message).toContain(
      'The program was started 9 times and crashed at startup (add_item) in 9 of them'
    );
    for (let n = 1; n <= 9; n++) {
      expect(message).toContain(`[run ${n}] ${CRASH.trimEnd()}`);
      expect(message).toContain(`--- attempt ${n}, exit 5,`);
    }
  });
});

/**
 * A bash that never starts would cost every case nine crashes, 144 s on Windows, so a call that
 * crashed on all nine leaves the later ones one start each until one is not a crash (SIG-1234).
 */
describe('an outage that outlasted every start', { timeout: BASH_TEST }, () => {
  it('should give the calls after it one start, and say so', () => {
    const first = start('always');

    expect(first.runs).toBe(9);
    expect(first.result.outage).toBe(false);

    const second = start('always');

    expect(second.runs).toBe(1);
    expect(second.result.outage).toBe(true);
    expect(second.result.status).toBe(5);
    // still down after the one start, so the call after that is given one as well
    expect(start('always').runs).toBe(1);
    expect(failure('always').message).toContain(
      'Started once and not 9 times: an earlier call in this test file ended with no start having run'
    );
  });

  it('should give every start back once a start runs', () => {
    start('always');

    const back = start('ran');

    expect(back.runs).toBe(1);
    expect(back.result.status).toBe(0);
    expect(back.result.stdout).toBe('ran 1 marked\n');
    // it was given one start, which is what it reports, and the one after it has all nine
    expect(back.result.outage).toBe(true);
    expect(start('always').runs).toBe(9);
  });

  it('should give every start back after the program failed some way of its own', () => {
    // a bash that ran a script that failed is a bash that started
    start('always');
    expect(start('other').runs).toBe(1);
    expect(start('always').runs).toBe(9);
  });

  it('should not be marked by nine starts that ended in an answer', () => {
    // the longest outage on record is ridden out, and is not an outage the next call pays for
    expect(start('longest').result.status).toBe(0);

    const next = start('always');

    expect(next.runs).toBe(9);
    expect(next.result.outage).toBe(false);
  });

  it('should be marked where the bound ends a start partway through a crash', () => {
    // nine crashes fit in 152 s only while each is under 16.9 s. Past that the bound ends the last
    // start mid-crash, and a call that never had a start run is the outage all the same. Scaled
    // down: a crash, then a second start that runs until the bound ends it. No clock is on the
    // first start, which has the whole 5 s, many times what a start of node takes; one that
    // stalls past it fails here
    const slow = start('then-hang', { timeout: 5000 });

    expect(slow.result.attempts.map((attempt) => attempt.status)).toEqual([5, null]);
    expect((slow.result.error as NodeJS.ErrnoException | undefined)?.code).toBe('ETIMEDOUT');

    const next = start('always');

    expect(next.runs).toBe(1);
    expect(next.result.outage).toBe(true);
  });

  it('should be neither marked nor cleared by one start that hung', () => {
    // a hang is not the crash, and a bash that hangs may or may not be one that starts
    start('hang', { timeout: 1000 });
    expect(start('always').runs).toBe(9);
    start('hang', { timeout: 1000 });
    expect(start('always').runs).toBe(1);
  });

  it('should be neither marked nor cleared by a program that is not there', () => {
    // a zsh that is not installed says nothing about whether Git Bash starts
    expect(spawnBashSync(join(dir, 'no-such-bash'), []).attempts).toHaveLength(1);
    expect(start('always').runs).toBe(9);
    start('always');
    expect(spawnBashSync(join(dir, 'no-such-bash'), []).attempts).toHaveLength(1);
    expect(start('always').runs).toBe(1);
  });

  it('should say why it started once only where that start crashed', () => {
    start('always');

    // the one start ran and failed, which no number of starts would have changed
    const ran = failure('other').message;

    expect(ran).toContain('command not found');
    expect(ran).not.toContain('Started once');
  });
});

describe('anything else', () => {
  it('should not be started again for a failure of its own', () => {
    const { result, runs } = start('other');

    expect(runs).toBe(1);
    expect(result.attempts).toHaveLength(1);
    expect(result.status).toBe(127);
    expect(result.stderr).toContain('command not found');
  });

  it('should say only what the program said, where it did not crash', () => {
    const { message } = failure('other');

    expect(message).toContain('command not found');
    expect(message).not.toContain('was started');
  });

  it('should not be started again for the line on stdout', () => {
    const { result, runs } = start('stdout');

    // the signature is a thing bash says on stderr, and a script that prints it is its own business
    expect(runs).toBe(1);
    expect(result.status).toBe(1);
  });

  it('should not be started again for an exit of zero', () => {
    const { result, runs } = start('clean');

    expect(runs).toBe(1);
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(ADD_ITEM);
  });

  it('should not be started again for a different failure after a crash', () => {
    const { result, runs } = start('then-other');

    // a second attempt that fails some other way is the answer, and a third would be a retry of it
    expect(runs).toBe(2);
    expect(result.attempts.map((attempt) => attempt.status)).toEqual([5, 127]);
    expect(result.status).toBe(127);
  });

  it('should not be started again where there is no such program', () => {
    const result = spawnBashSync(join(dir, 'no-such-bash'), []);

    expect(result.attempts).toHaveLength(1);
    expect((result.error as NodeJS.ErrnoException | undefined)?.code).toBe('ENOENT');
  });
});

describe('the timeout', () => {
  it('should be the bound of every attempt together, a retry having what is left', () => {
    // what each attempt was given is what is asserted, so no clock is waited on and none can make
    // it flaky: the bound is a minute and a start would have to take that long to spoil it
    const { result } = start('once', { timeout: 60_000 });

    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0]?.timeout).toBe(60_000);
    expect(result.attempts[1]?.timeout).toBeLessThan(60_000);
    expect(result.attempts[1]?.timeout).toBeGreaterThan(0);
  });

  it('should end a spawn that hangs, and not start it again', () => {
    // a hang is not the crash: it is ended by the bound, and that is the answer
    const { result, runs } = start('hang', { timeout: 1000 });

    expect(runs).toBe(1);
    expect(result.attempts).toHaveLength(1);
    expect((result.error as NodeJS.ErrnoException | undefined)?.code).toBe('ETIMEDOUT');
  }, 30_000);

  it('should give each attempt nothing to wait for where the caller set none', () => {
    const { result } = start('once');

    expect(result.attempts.map((attempt) => attempt.timeout)).toEqual([undefined, undefined]);
  });

  it('should treat zero as no bound, as spawnSync() does', () => {
    const { result } = start('once', { timeout: 0 });

    expect(result.attempts).toHaveLength(2);
    expect(result.status).toBe(0);
  });

  it('should leave the bound room for the longest outage and the slowest stalled answer', () => {
    // eight crashes at the 16 s the logs round a 15.1 s death up to, then the slowest
    // answer that still finished (23.2 s, SIG-1208). SIG-1212's 60 s ended inside the 107 s outage
    expect(BASH_BOUND).toBeGreaterThanOrEqual(8 * 16_000 + 23_200);
    // every crash still fails inside the bound, so the message is the helper's and not a
    // vitest timeout: nine starts at 16 s are 144 s
    expect(BASH_BOUND).toBeGreaterThanOrEqual(BASH_ATTEMPTS * 16_000);
    // the case around the one call spawns node as well. A stalled Windows spawn is 10 s
    // to 23 s, and the 30 s past the bound is that headroom
    expect(BASH_TEST).toBeGreaterThanOrEqual(BASH_BOUND + 30_000);
  });
});

/**
 * Every test that starts a real bash goes through the helper, which is what "one definition" asks
 * and what keeps the next test from starting one the old way. Read from the source, like the other
 * guards over what the tests are made of.
 */
describe('every spawn of a bash in a test', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  // a heuristic, and a narrow one: a spawn whose program is `bash`, a variable of that name, or a
  // `shell` (which is what a test that takes either name is handed). `exec()`, `shell: true`, a bash
  // under another variable name and `.mjs` fixtures are not seen. A sweep for SIG-1234 found one
  // spawn outside this tree, `website/scripts/lib/home-capture.ts`, and it runs on the Ubuntu
  // check job rather than on Windows. The bun pty drivers are skipped there too
  const START =
    /\b(?:spawnSync|spawn|execFileSync|execFile)\(\s*(?:['"`](?:\/bin\/)?bash['"`]|bash\b|shell\b)/u;

  /**
   * What starts a shell some other way, and why it may. A named entry so that the next one is a
   * decision somebody makes, and one that is held to still being true.
   */
  const ALLOWED = new Map<string, string>([
    [
      join('packages', 'sigil', 'test', 'completion-words.test.ts'),
      'it reads the shell as bytes, which the helper cannot give, and never runs on Windows ' +
        '(findShells() finds nothing there), where the crash is',
    ],
  ]);

  /** Every `.ts` file under a package's `test/`. */
  function tests(): string[] {
    const found: string[] = [];

    for (const entry of readdirSync(join(root, 'packages'), { withFileTypes: true })) {
      const under = join(root, 'packages', entry.name, 'test');

      if (!entry.isDirectory() || !existsSync(under)) {
        continue;
      }

      for (const file of readdirSync(under, { recursive: true, withFileTypes: true })) {
        const path = join(file.parentPath, file.name);

        if (file.isFile() && file.name.endsWith('.ts') && !path.includes('node_modules')) {
          found.push(path);
        }
      }
    }

    return found;
  }

  it('should go through spawnBashSync() or execBashSync()', () => {
    const outside = tests()
      .filter((path) => path !== fileURLToPath(import.meta.url))
      .filter((path) => START.test(readFileSync(path, 'utf8')))
      .map((path) => relative(root, path))
      .filter((path) => !ALLOWED.has(path));

    expect(outside).toEqual([]);
  });

  it('should name only what still starts a shell some other way', () => {
    const files = new Set(tests().map((path) => relative(root, path)));

    for (const [path, why] of ALLOWED) {
      expect(files.has(path), `${path} is gone, so its entry (${why}) is too`).toBe(true);
      expect(START.test(readFileSync(join(root, path), 'utf8')), path).toBe(true);
    }
  });

  it('should be what the two tests that failed on Windows use', () => {
    // by name, because a file that stopped using it for a spelling START does not know would be
    // starting a bash the old way again
    for (const file of [
      join('packages', 'cli', 'test', 'completion-live.test.ts'),
      join('packages', 'cli', 'test', 'command-surface.test.ts'),
    ]) {
      expect(readFileSync(join(root, file), 'utf8'), file).toMatch(/\bspawnBashSync\(/u);
    }
  });
});
