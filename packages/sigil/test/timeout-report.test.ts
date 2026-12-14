import { tempDir } from './temp.js';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * `test/timeout-report.ts` is a setup file, so it is only proven by a vitest
 * that has it: each run here is a vitest of its own over the fixtures in
 * `test/fixtures/timeout-report/`, whose limits are 300 ms and all but
 * one of which stall on purpose. See "A test that timed out says how long it really
 * took" in `src/testing/AGENTS.md`.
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
    Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('VITEST'))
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

describe('a test that timed out says how long it really took', () => {
  let stalls: Ran;
  let without: Ran;
  let passing: Ran;
  let last: Ran;
  let idle: Ran;

  beforeAll(async () => {
    // the runs that hold a file open for something to finish are given a long hold, which
    // costs nothing once it has finished, so that a loaded machine does not fail them
    [stalls, without, passing, last, idle] = await Promise.all([
      run([]),
      run([], { SIGIL_NO_TIMEOUT_REPORT: '1' }),
      run(['passes']),
      run(['last'], { SIGIL_TIMEOUT_REPORT_WAIT: '20000' }),
      run(['promise'], { SIGIL_TIMEOUT_REPORT_WAIT: '8000' }),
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
    expect(secondsIn(exited, /exited after running/)).toBeGreaterThanOrEqual(0.9);
  });

  it('should report the time a body that never yielded really took', () => {
    // two blocking children of 400 ms each hold the thread, so the timer cannot fire and
    // vitest finds the test overdue when it returns: the 300 ms limit is long past
    const chain = lines(stalls).filter((line) => line.includes('stalls > sync chain'));
    expect(chain).toHaveLength(1);
    expect(secondsIn(chain[0]!, /the body returned/)).toBeGreaterThanOrEqual(0.8);
    expect(chain[0]).toContain('past its limit of 300 ms');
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
    expect(secondsIn(hook[1]!, /exited after running/)).toBeGreaterThanOrEqual(0.9);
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
