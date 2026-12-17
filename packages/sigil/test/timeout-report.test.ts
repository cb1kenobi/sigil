import { tempDir } from './temp.js';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * `test/timeout-report.ts` is a setup file, so it is only proven by a vitest
 * that has it: each run here is a vitest of its own over the fixtures in
 * `test/fixtures/timeout-report/`, whose limits are 300 ms (one hook has its own)
 * and all but one of which stall on purpose. The example half runs the root config, which
 * is what gives an example the same file. See "A test that timed out says how
 * long it really took" in `src/testing/AGENTS.md`.
 */

const require = createRequire(import.meta.url);
const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'timeout-report');
const vitest = join(
  dirname(require.resolve('vitest/package.json')),
  (
    JSON.parse(readFileSync(require.resolve('vitest/package.json'), 'utf-8')) as {
      bin: { vitest: string };
    }
  ).bin.vitest
);

/**
 * How long the three runs get between them, in `beforeAll`. They run at once, and
 * each is a vitest starting cold with a 900 ms stall in it: about 3 s on a
 * quiet macOS machine, so this is the margin for a Windows runner where a
 * process takes ten times as long to start, not a measurement of one.
 */
const RUNS_TIMEOUT = 120_000;

interface Ran {
  json: string;
  stderr: string;
}

/** Runs a vitest over the fixtures and reads stderr to the end. */
function run(files: readonly string[], env: Record<string, string> = {}): Promise<Ran> {
  const dir = tempDir('sigil-timeout-report-');
  // the worker this runs in has told vitest which pool and worker it is, and the
  // nested one must not believe it
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.toUpperCase().startsWith('VITEST') && name !== 'SIGIL_TEST_STALL_DIR'
    )
  );
  return new Promise((settle, fail) => {
    const child = spawn(
      process.execPath,
      [vitest, 'run', '--config', join(fixtures, 'vitest.config.ts'), '--root', fixtures, ...files],
      {
        env: {
          ...clean,
          SIGIL_TIMEOUT_REPORT_WAIT: '2000',
          ...env,
          SIGIL_TIMEOUT_REPORT_DIR: dir,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      }
    );
    const err: Buffer[] = [];
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', () =>
      settle({ json: join(dir, 'results.json'), stderr: Buffer.concat(err).toString('utf-8') })
    );
  });
}

/** The lines the setup file wrote, which all start the same way. */
function lines(ran: Ran): string[] {
  return ran.stderr.split(/\r?\n/).filter((line) => line.startsWith('[timed-out test]'));
}

/** What each test came to, by name: the part of a run a setup file must not change. */
function results(ran: Ran): Record<string, string> {
  const report = JSON.parse(readFileSync(ran.json, 'utf-8')) as {
    testResults: {
      assertionResults: { failureMessages: string[]; fullName: string; status: string }[];
    }[];
  };
  const out: Record<string, string> = {};
  for (const file of report.testResults) {
    for (const test of file.assertionResults) {
      out[test.fullName] =
        `${test.status}: ${test.failureMessages.map((message) => message.split('\n')[0]).join(' | ')}`;
    }
  }
  return out;
}

/** The seconds a line says, which are `n.n s` in the one place it is the number being asked about. */
function secondsIn(line: string, after: RegExp): number {
  const match = new RegExp(`${after.source} (\\d+\\.\\d) s`).exec(line);
  expect(match, line).not.toBeNull();
  return Number(match![1]);
}

/**
 * What a figure for a child that exited is at least, given the milliseconds it was
 * told to run. The report counts from when `spawn()` returned to the parent, which
 * is after the child began, and how long after is however long the loaded parent took
 * to get back to its next line: a child of 1.2 s was read as 1.1 s on a macOS runner
 * (SIG-1244). The figure is printed to a tenth, so the 0.3 s allowed is two tenths of
 * lag and the rounding. That makes the checks that use it presence checks with a loose
 * floor: the one that can tell a figure counted from the wrong place is the afterAll
 * check, which compares the report to the fixture's own timing of its child.
 */
function atLeastRunning(ms: number): number {
  return Math.round((ms - 300) / 100) / 10;
}

describe('a test that timed out says how long it really took', () => {
  let stalls: Ran;
  let without: Ran;
  let passing: Ran;
  let last: Ran;
  let idle: Ran;
  let hold: Ran;
  let poll: Ran;
  let retrychain: Ran;
  let leftserver: Ran;

  beforeAll(async () => {
    // the runs that hold a file open for something to finish are given a long hold, which
    // costs nothing once it has finished, so that a loaded machine does not fail them
    [stalls, without, passing, last, idle, hold, poll, retrychain, leftserver] = await Promise.all([
      run([]),
      run([], { SIGIL_NO_TIMEOUT_REPORT: '1' }),
      run(['passes']),
      run(['last'], { SIGIL_TIMEOUT_REPORT_WAIT: '20000' }),
      run(['promise'], { SIGIL_TIMEOUT_REPORT_WAIT: '8000' }),
      // WAIT is longer than the unrelated child, so a hold that waits for it
      // cannot be mistaken for GRACE
      run(['hold'], { SIGIL_TIMEOUT_REPORT_WAIT: '20000' }),
      // twelve process starts after the stop, and the summary has to see them
      // exit. A slow start must not look like the bound failed to engage
      run(['poll'], { SIGIL_TIMEOUT_REPORT_WAIT: '20000' }),
      // the later attempt's chain is 3.8 s of children. The hold has to outlast
      // that, or the worker is gone before the body is seen to finish
      run(['retrychain'], { SIGIL_TIMEOUT_REPORT_WAIT: '20000' }),
      // the server the first test leaves runs 12 s, under a WAIT of 20 s, so a hold
      // that waited for it could not be mistaken for GRACE
      run(['leftserver'], { SIGIL_TIMEOUT_REPORT_WAIT: '20000' }),
    ]);
  }, RUNS_TIMEOUT);

  it('should name a test whose body went on after its limit, and say when it finished', () => {
    const wait = lines(stalls).filter((line) => line.includes('stalls > async wait'));
    expect(wait[0]).toContain('stopped at its limit of 300 ms, and its body is still running');
    // a body that waits 900 ms cannot have finished in less, so this is a floor and
    // not a bet on how loaded the machine was
    expect(secondsIn(wait[1]!, /the body finished/)).toBeGreaterThanOrEqual(0.9);
    expect(wait[1]).toContain('(limit 300 ms)');
  });

  it('should say how long a child process ran that outlived its test, once the file is held for it', () => {
    const child = lines(stalls).filter((line) => line.includes('stalls > async child'));
    // the program by its name and not its path, which is most of a line on its own
    expect(child[0]).toMatch(
      /Child processes running: `node(\.exe)? -e setTimeout\(\(\) => \{\}, 900\)`/
    );
    const exited = child.find((line) => line.includes('exited'))!;
    expect(secondsIn(exited, /exited after running/)).toBeGreaterThanOrEqual(atLeastRunning(900));
  });

  it('should report the time a body that never yielded really took', () => {
    // two blocking children of 400 ms each hold the thread, so the timer cannot fire and
    // vitest finds the test overdue when it returns: the 300 ms limit is long past
    const chain = lines(stalls).filter((line) => line.includes('stalls > sync chain'));
    expect(chain).toHaveLength(1);
    expect(secondsIn(chain[0]!, /the body returned/)).toBeGreaterThanOrEqual(0.8);
    expect(chain[0]).toContain('past its limit of 300 ms');
    // and which of the two the time went into: both, by the command that ran
    expect(chain[0]!.match(/setTimeout\(\(\) => \{\}, 400\)/g)).toHaveLength(2);
  });

  it('should name an execFileSync that made a synchronous body slow', () => {
    const named = lines(stalls).filter((line) => line.includes('stalls > sync execFile'));
    expect(named).toHaveLength(1);
    expect(named[0]).toContain('the body returned');
    expect(named[0]).toContain('sync-execfile');
    expect(secondsIn(named[0]!, /the body returned/)).toBeGreaterThanOrEqual(0.4);
  });

  it('should name a synchronous spawn in a body that goes on to await', () => {
    const mixed = lines(stalls).filter((line) => line.includes('sync then await'));
    const stopped = mixed.find((line) => line.includes('stopped at its limit'));
    expect(stopped).toBeDefined();
    expect(stopped).toContain('mixed-sync');
    expect(secondsIn(stopped!, /mixed-sync` \(pid \d+,/)).toBeGreaterThanOrEqual(0.5);
    // already named on the stopped line, so the finish line does not repeat it
    const done = mixed.find((line) => line.includes('the body finished'));
    expect(done).toBeDefined();
    expect(done).not.toContain('mixed-sync');
  });

  it('should name a synchronous spawn a body makes after it was stopped', () => {
    const later = lines(stalls).filter((line) => line.includes('awaits then sync after the stop'));
    const stopped = later.find((line) => line.includes('stopped at its limit'));
    expect(stopped).toBeDefined();
    expect(stopped).not.toContain('sync-after-stop');
    const done = later.find((line) => line.includes('the body finished'));
    expect(done).toBeDefined();
    expect(done).toContain('sync-after-stop');
    expect(secondsIn(done!, /sync-after-stop` \(pid \d+,/)).toBeGreaterThanOrEqual(0.2);
  });

  it('should name the slowest synchronous children and count the rest', () => {
    const many = lines(stalls).filter((line) => line.includes('stalls > many sync'));
    expect(many).toHaveLength(1);
    expect(many[0]).toContain('the body returned');
    expect(many[0]).toContain('many-slow');
    expect(many[0]).toContain('and 2 more');
    expect(many[0]!.match(/many-/g)).toHaveLength(3);
    const durations = [...many[0]!.matchAll(/pid \d+, (\d+\.\d) s/g)].map((match) =>
      Number(match[1])
    );
    expect(durations).toHaveLength(3);
    expect(durations[0]).toBeGreaterThanOrEqual(durations[1]!);
    expect(durations[1]).toBeGreaterThanOrEqual(durations[2]!);
  });

  it('should charge a child started after a test was stopped to that test', () => {
    const chain = lines(stalls).filter((line) =>
      line.includes('starts the next child after it was stopped')
    );
    const running = chain.find((line) => line.includes('Child processes running'));
    expect(running).toContain('chain-first');
    expect(running).not.toContain('chain-next');
    const next = chain.find((line) => line.includes('exited') && line.includes('chain-next'));
    expect(next).toBeDefined();
    expect(secondsIn(next!, /exited after running/)).toBeGreaterThanOrEqual(atLeastRunning(400));
  });

  it('should bound the exit lines when a stopped body keeps starting children', () => {
    const reported = lines(poll).filter((line) => line.includes('polls with a child'));
    const exits = reported.filter((line) => line.includes('exited after running'));
    // one line per child would be twelve exits plus the stopped line. The three
    // that were started first are named, and the rest are one summary
    expect(exits.length).toBeLessThanOrEqual(3);
    expect(exits.length).toBeGreaterThan(0);
    const summary = reported.find((line) => line.includes('more child processes'));
    expect(summary).toBeDefined();
    expect(summary).toContain('exited after the stop');
    const more = /(\d+) more child processes/.exec(summary ?? '');
    expect(more).not.toBeNull();
    expect(Number(more?.[1])).toBeGreaterThanOrEqual(1);
    expect((summary ?? '').match(/pid/g)?.length ?? 0).toBeLessThanOrEqual(3);
    expect(reported.length).toBeLessThan(12);
    expect(reported.every((line) => (line.match(/poll-child/g) ?? []).length <= 3)).toBe(true);
  });

  it('should not charge a child a finished test spawns from a callback it left behind', () => {
    const reported = lines(stalls).filter((line) =>
      line.includes('finishes and a callback it left behind spawns')
    );
    expect(reported.some((line) => line.includes('the body finished'))).toBe(true);
    // the following test passes only when that child really did exit, so a
    // missing line is the rule and not a process that had not started yet
    const followed = Object.entries(results(stalls)).find(([name]) =>
      name.includes('waits for the leftover child to exit')
    );
    expect(followed?.[1]).toBe('passed: ');
    expect(lines(stalls).some((line) => line.includes('leftover-child'))).toBe(false);
  });

  it('should report each concurrent test with only its own children', () => {
    const alpha = lines(stalls).filter((line) => line.includes('runs alpha'));
    const beta = lines(stalls).filter((line) => line.includes('runs beta'));
    expect(alpha.some((line) => line.includes('child-alpha'))).toBe(true);
    expect(alpha.some((line) => line.includes('child-beta'))).toBe(false);
    expect(beta.some((line) => line.includes('child-beta'))).toBe(true);
    expect(beta.some((line) => line.includes('child-alpha'))).toBe(false);
    const exited = alpha.find((line) => line.includes('exited'));
    expect(exited).toBeDefined();
    expect(secondsIn(exited!, /exited after running/)).toBeGreaterThanOrEqual(atLeastRunning(900));
  });

  it('should hold a file open only for the children of the test that stopped', () => {
    // the unrelated child runs for 12 s. GRACE is 3 s, and WAIT is 20 s, so a
    // hold that waits for that child cannot come out under 8 s
    const reported = lines(hold);
    expect(reported.some((line) => line.includes('unrelated'))).toBe(false);
    const never = reported.filter((line) => line.includes('not seen to finish'));
    expect(never).toHaveLength(1);
    const held = secondsIn(never[0]!, /after it started,/);
    expect(held).toBeGreaterThanOrEqual(2.9);
    expect(held).toBeLessThan(8);
  });

  it('should not hold a file open for a child left by a stopped test whose body finished', () => {
    // the server runs 12 s and is charged to a test that is over. The other test
    // waits on a promise, so the hold is GRACE (3 s) unless that server counts
    const reported = lines(leftserver);
    expect(
      reported.some(
        (line) => line.includes('times out, finishes') && line.includes('the body finished')
      )
    ).toBe(true);
    const never = reported.filter((line) => line.includes('not seen to finish'));
    expect(never).toHaveLength(1);
    expect(never[0]).toContain('stalls on a promise after it');
    expect(secondsIn(never[0]!, /after it started,/)).toBeLessThan(8);
  });

  it('should say how long a body that never finished had run when its file ended', () => {
    const never = lines(stalls).filter((line) => line.includes('stalls > never finishes'));
    expect(never).toHaveLength(2);
    expect(never[1]).toContain('not seen to finish in the');
    expect(never[1]).toContain('after its file ended');
    // and so for a body that throws after its limit, which nothing can see end
    const threw = lines(stalls).filter((line) => line.includes('stalls > throws late'));
    expect(threw.at(-1)).toContain('after its file ended');
  });

  it('should name a suite hook that timed out, and the children that outlasted it', () => {
    const hook = lines(stalls).filter((line) => line.includes('hooks.fixture.ts > a suite hook'));
    expect(hook).toHaveLength(2);
    expect(hook[0]).toContain('a hook timed out at its limit of 300 ms');
    // the file is held open for it, because its worker would be gone before it finished
    expect(secondsIn(hook[1]!, /exited after running/)).toBeGreaterThanOrEqual(atLeastRunning(900));
  });

  it('should name a child a passing test started when the suite afterAll waiting for it times out', () => {
    const hook = lines(stalls).filter((line) => line.includes('afterAll waits for a test'));
    const timed = hook.find((line) => line.includes('a hook timed out'));
    expect(timed).toBeDefined();
    expect(timed).toContain('afterall-child');
    const exited = hook.find((line) => line.includes('exited after running'));
    expect(exited).toBeDefined();
    // the fixture timed the child over an interval inside the report's, so the report
    // cannot be shorter than it, whatever the load, but for the tenth it is printed to.
    // The hook's limit is 0.8 s, so a figure counted from the stop and not from the
    // spawn is 0.8 s short of it
    const own = /\[afterall-child\] ran (\d+) ms/.exec(stalls.stderr);
    expect(own).not.toBeNull();
    expect(secondsIn(exited!, /exited after running/)).toBeGreaterThanOrEqual(
      Number(own![1]) / 1000 - 0.1
    );
  });

  it('should name a hook of a test that timed out', () => {
    const hook = lines(stalls).filter((line) => line.includes('a test hook > is never run either'));
    expect(hook).toHaveLength(1);
    expect(hook[0]).toContain('a hook timed out at its limit of 300 ms');
  });

  it('should hold the file open for a test that is its last, and say when its body finished', () => {
    // the file ends 300 ms in, and the body is two children of 500 ms: only a worker
    // that was held can say when it finished
    const body = lines(last).filter((line) => line.includes('the body finished'));
    expect(body).toHaveLength(1);
    expect(secondsIn(body[0]!, /the body finished/)).toBeGreaterThanOrEqual(1);
  });

  it('should cut a long command line, and name the program and not its path', () => {
    const long = lines(stalls).filter((line) => line.includes('long.fixture.ts'));
    const command = /`(node(?:\.exe)? [^`]*)`/.exec(long[0]!)?.[1];
    expect(command, long[0]).toBeDefined();
    expect(command!.length).toBeLessThanOrEqual(120);
    expect(command!.length).toBeGreaterThan(100);
  });

  it('should hold for only a moment a file whose stopped body has nothing running to wait for', () => {
    // with no child process the hold is GRACE (3 s) and not the whole of WAIT (8 s)
    const never = lines(idle).filter((line) => line.includes('not seen to finish'));
    expect(never).toHaveLength(1);
    const held = secondsIn(never[0]!, /after it started,/);
    expect(held).toBeGreaterThanOrEqual(2.9);
    expect(held).toBeLessThan(7);
  });

  it('should name only the child the current attempt started when a retry stalls twice', () => {
    const retried = lines(stalls).filter((line) => line.includes('stalls on both attempts'));
    const stopped = retried.filter((line) => line.includes('stopped at its limit'));
    expect(stopped).toHaveLength(2);
    expect(stopped[0]).toContain('attempt-1');
    expect(stopped[0]).not.toContain('attempt-2');
    expect(stopped[1]).toContain('attempt-2');
    expect(stopped[1]).not.toContain('attempt-1');
    expect(
      retried.filter((line) => line.includes('exited') && line.includes('attempt-1'))
    ).toHaveLength(1);
    expect(
      retried.filter((line) => line.includes('exited') && line.includes('attempt-2'))
    ).toHaveLength(1);
  });

  it('should name the children a later attempt starts after the earlier attempt ends', () => {
    const reported = lines(retrychain).filter((line) =>
      line.includes('retries a chain after the earlier attempt')
    );
    const stopped = reported.filter((line) => line.includes('stopped at its limit'));
    expect(stopped).toHaveLength(2);
    expect(stopped[0]).toContain('retry-chain-1');
    expect(stopped[1]).toContain('retry-chain-first');
    expect(stopped[1]).not.toContain('retry-chain-second');
    const second = reported.find(
      (line) => line.includes('exited') && line.includes('retry-chain-second')
    );
    const third = reported.find(
      (line) => line.includes('exited') && line.includes('retry-chain-third')
    );
    expect(second).toBeDefined();
    expect(third).toBeDefined();
    expect(secondsIn(second!, /exited after running/)).toBeGreaterThanOrEqual(atLeastRunning(1500));
    expect(secondsIn(third!, /exited after running/)).toBeGreaterThanOrEqual(atLeastRunning(1500));
    // the earlier attempt's end is the short line. Landing it on the later
    // attempt used to finish that record at 0.6 s and leave these children unnamed
    const finished = reported.filter((line) => line.includes('the body finished'));
    expect(finished).toHaveLength(2);
    const durations = finished.map((line) => secondsIn(line, /the body finished/));
    expect(Math.min(...durations)).toBeLessThan(2);
    expect(Math.max(...durations)).toBeGreaterThanOrEqual(3.5);
    expect(reported.some((line) => line.includes('not seen to finish'))).toBe(false);
  });

  it('should name only the synchronous children of the current attempt when a test is retried', () => {
    const retried = lines(stalls).filter((line) => line.includes('retries a synchronous spawn'));
    expect(retried).toHaveLength(2);
    expect(retried.every((line) => line.includes('the body returned'))).toBe(true);
    expect(retried.map((line) => line.match(/retry-sync/g)?.length ?? 0)).toEqual([1, 1]);
  });

  it('should say a retry once, and leave a test alone that times out on purpose', () => {
    // the first attempt did time out, and the second passed without a line of its own
    const retried = lines(stalls).filter((line) => line.includes('passes on its retry'));
    expect(retried.filter((line) => line.includes('stopped at its limit'))).toHaveLength(1);
    expect(retried.some((line) => line.includes('the body returned'))).toBe(false);
    expect(lines(stalls).filter((line) => line.includes('passes by timing out'))).toEqual([]);
  });

  it('should not claim the end of a body that made an assertion vitest tracks', () => {
    const asserting = lines(stalls).filter((line) => line.includes('asserts asynchronously'));
    expect(asserting[0]).toContain('stopped at its limit of 300 ms');
    expect(asserting.at(-1)).toContain('not seen to finish');
    expect(asserting.some((line) => /the body (finished|returned)/.test(line))).toBe(false);
  });

  it('should not report a body as finished when its first tracked assertion came after its limit', () => {
    const late = lines(stalls).filter((line) =>
      line.includes('makes its first tracked assertion after its limit')
    );
    expect(late[0]).toContain('stopped at its limit of 300 ms');
    // the read for the assertion lands at about 0.6 s, and the body goes on to 1.2 s
    expect(late.some((line) => line.includes('the body finished'))).toBe(false);
    expect(late.at(-1)).toContain('not seen to finish');
  });

  it('should not report a body as finished when a retry asserts onto a list the attempt before left', () => {
    const retried = lines(stalls).filter((line) =>
      line.includes('asserts after its limit on the attempt after one that asserted')
    );
    expect(retried.filter((line) => line.includes('stopped at its limit'))).toHaveLength(2);
    // neither attempt's tracked assertion is the end of its body
    expect(retried.some((line) => line.includes('the body finished'))).toBe(false);
    expect(retried.filter((line) => line.includes('not seen to finish'))).toHaveLength(2);
  });

  it('should keep the end of a body that returned late when its own afterEach makes a tracked assertion', () => {
    const returned = lines(stalls).filter((line) =>
      line.includes('returns past its limit before the afterEach asserts')
    );
    expect(returned).toHaveLength(1);
    expect(returned[0]).toContain('the body returned');
    expect(returned[0]).toContain('past its limit of 300 ms');
    expect(secondsIn(returned[0]!, /the body returned/)).toBeGreaterThanOrEqual(0.5);
  });

  it('should keep a line to one line, whatever the command or the name holds', () => {
    // the command line has a newline and an escape in it, and so does the test's name
    const unsafe = lines(stalls).filter((line) => line.includes('unsafe.fixture.ts'));
    expect(unsafe.length).toBeGreaterThanOrEqual(2);
    expect(unsafe.some((line) => /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(line))).toBe(false);
    // each written as the escape for it, an astral one with its braces
    expect(unsafe[0]).toContain('\\u2028');
    expect(unsafe[0]).toContain('\\u{e0041}');
    const continued = stalls.stderr.split(/\r?\n/).filter((line) => line.includes('red'));
    expect(continued.every((line) => line.startsWith('[timed-out test]'))).toBe(true);
  });

  it('should leave every result as it was without the setup file', () => {
    const before = results(without);
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(8);
    expect(results(stalls)).toEqual(before);
    expect(lines(without)).toEqual([]);
  });

  it('should write nothing on a run where nothing times out', () => {
    expect(results(passing)).toEqual({
      'spawns a child and finishes in time': 'passed: ',
    });
    expect(lines(passing)).toEqual([]);
  });
});

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const hello = join(repo, 'examples/hello/test/hello.test.ts');

/**
 * What vitest 5.1.2's `resolveDirectoryConfig` searches a directory for:
 * `vitest.config` and `vite.config`, each with `.ts`, `.mts`, `.cts`, `.js`,
 * `.mjs` and `.cjs`. An inline project does not search. A config under
 * `scripts/`, such as `examples/editor/scripts/vitest.config.ts`, is not in the
 * example directory and is not a project of the root run.
 */
const DIRECTORY_CONFIGS = [
  'vitest.config.ts',
  'vitest.config.mts',
  'vitest.config.cts',
  'vitest.config.js',
  'vitest.config.mjs',
  'vitest.config.cjs',
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.cts',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.cjs',
];

/** What the root config declares for one project, read by importing it in node. */
interface DeclaredProject {
  extends?: boolean | string;
  name?: string;
  root?: string;
  setupFiles?: string[];
}

/**
 * The root config, imported by node rather than by this file: it lives outside
 * the package, and `tsc` will not follow an import that leaves `rootDir`.
 * The specifier is a file URL. A drive-letter path is refused by the ESM
 * loader (`ERR_UNSUPPORTED_ESM_URL_SCHEME`, protocol `d:`).
 */
function declaredProjects(): Promise<Array<string | DeclaredProject>> {
  const script = `
    import config from ${JSON.stringify(pathToFileURL(join(repo, 'vitest.config.ts')).href)};
    const projects = config.test?.projects ?? [];
    process.stdout.write(JSON.stringify(projects.map((project) => {
      if (typeof project !== 'object' || project === null) return project;
      return {
        extends: project.extends,
        name: project.test?.name,
        root: project.test?.root,
        setupFiles: project.test?.setupFiles,
      };
    })));
  `;
  return new Promise((settle, fail) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      cwd: repo,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', (code) => {
      const stderr = Buffer.concat(err).toString('utf-8');
      if (code !== 0) {
        fail(new Error(stderr));
        return;
      }
      settle(JSON.parse(Buffer.concat(out).toString('utf-8')) as Array<string | DeclaredProject>);
    });
  });
}

interface ExampleRun extends Ran {
  code: number | null;
  /** The durations file the nested run was handed, which it must not write. */
  durations: string;
}

/**
 * A vitest of the root config, which is the run an example's tests actually
 * take. The cache and, when `json` is set, the results go to a `tempDir()`
 * for the reason the fixture runs do. `SIGIL_TEST_DURATIONS` is set on the
 * inherited environment, naming a file in that directory, and then dropped.
 * The stalled run passes no `--reporter`, so a variable that survived would
 * add the durations reporter and write the file the outer CI run writes.
 */
function runExample(
  args: readonly string[],
  env: Record<string, string> = {},
  json = false
): Promise<ExampleRun> {
  const dir = tempDir('sigil-timeout-report-example-');
  const output = join(dir, 'results.json');
  const durations = join(dir, 'durations.json');
  const clean = Object.fromEntries(
    Object.entries({ ...process.env, SIGIL_TEST_DURATIONS: durations }).filter(
      ([name]) =>
        !name.toUpperCase().startsWith('VITEST') &&
        name !== 'SIGIL_TEST_DURATIONS' &&
        name !== 'SIGIL_TEST_STALL_DIR'
    )
  );
  return new Promise((settle, fail) => {
    const child = spawn(
      process.execPath,
      [
        vitest,
        'run',
        '--config',
        join(repo, 'vitest.config.ts'),
        '--root',
        repo,
        '--project',
        '@ttylabs/example-hello',
        '--fsModuleCachePath',
        join(dir, 'cache'),
        ...(json ? (['--reporter', 'json', '--outputFile', output] as const) : []),
        ...args,
        hello,
      ],
      {
        cwd: repo,
        env: {
          ...clean,
          SIGIL_TIMEOUT_REPORT_WAIT: '2000',
          ...env,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      }
    );
    const err: Buffer[] = [];
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', (code) =>
      settle({
        code,
        durations,
        json: output,
        stderr: Buffer.concat(err).toString('utf-8'),
      })
    );
  });
}

describe('the root config gives every example the timeout report', () => {
  it('should give every example the one timeout-report setup file', async () => {
    const declared = await declaredProjects();
    const examples = readdirSync(join(repo, 'examples'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
    expect(examples.length).toBeGreaterThan(0);
    const inline = declared.filter(
      (project): project is DeclaredProject => typeof project !== 'string'
    );
    expect(inline).toHaveLength(examples.length);
    const setup = join(repo, 'packages/sigil/test/timeout-report.ts');
    for (const [index, name] of examples.entries()) {
      const dir = join(repo, 'examples', name);
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        name?: unknown;
      };
      const project = inline[index];
      expect(project?.extends, name).toBe(false);
      expect(project?.name, name).toBe(manifest.name);
      expect(project?.root, name).toBe(dir);
      expect(project?.setupFiles, name).toEqual([setup]);
      const configs = readdirSync(dir).filter((file) => DIRECTORY_CONFIGS.includes(file));
      expect(configs, name).toEqual([]);
    }
    expect(declared).toContain('packages/*');
    expect(declared).not.toContain('examples/*');
    expect(declared).not.toContain('!examples/*.md');
  });
});

describe('an example that times out says how long it really took', () => {
  let passingExample: ExampleRun;
  let withoutExample: ExampleRun;
  let stalledExample: ExampleRun;

  beforeAll(async () => {
    // one at a time, so the three runs are not writing hello's vite cache at
    // once. hello's own limit is 5 s, and this nested run pays for a cold vite
    // of its JSX on a machine that may already be busy, so the passing runs are
    // given 30 s. That is not the limit the suite gives hello; it keeps a slow
    // start from looking like the setup file changed a result
    passingExample = await runExample(['--testTimeout', '30000'], {}, true);
    withoutExample = await runExample(
      ['--testTimeout', '30000'],
      { SIGIL_NO_TIMEOUT_REPORT: '1' },
      true
    );
    stalledExample = await runExample(['--testTimeout', '1']);
  }, 180_000);

  it('should leave a passing example as it was without the setup file, and write nothing', () => {
    expect(passingExample.code, passingExample.stderr).toBe(0);
    expect(withoutExample.code, withoutExample.stderr).toBe(0);
    expect(lines(passingExample)).toEqual([]);
    expect(lines(withoutExample)).toEqual([]);
    expect(results(passingExample)).toEqual(results(withoutExample));
    expect(Object.keys(results(passingExample)).length).toBeGreaterThan(0);
  });

  it('should print the lines when an example test is stopped at its limit', () => {
    const reported = lines(stalledExample).filter((line) =>
      line.includes('should count what Enter presses and quit on q')
    );
    expect(reported.length, stalledExample.stderr).toBeGreaterThan(0);
    expect(reported.some((line) => line.includes('limit of 1 ms'))).toBe(true);
    expect(stalledExample.code).not.toBe(0);
  });

  it('should leave the durations file a nested run inherits unwritten', () => {
    // the stalled run passes no `--reporter`, so it is the one that would write
    // the file. The two passing runs replace the reporter list
    expect(stalledExample.code, stalledExample.stderr).not.toBe(0);
    expect(existsSync(stalledExample.durations)).toBe(false);
  });
});
