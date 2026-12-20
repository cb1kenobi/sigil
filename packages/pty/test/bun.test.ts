import { fixture } from './helpers.js';
import { strip } from '@ttylabs/sigil/ansi';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * The `bun` to host with. A missing one skips, except on CI, which installs it on all nine
 * jobs and where a test that quietly skipped would be a gate gone quiet. This is not
 * `bunPty()` from `packages/sigil/test/bun-pty.ts`, which skips Windows outright: whether
 * Bun gives a child a terminal on Windows is one of the things this measures.
 */
const bun = whichSync('bun');
const skip = bun === undefined && process.env.CI === undefined;

interface Measured {
  report: { bytes: boolean; exit: unknown; text: string };
  flood: { atExit: number; exit: unknown };
  kill: unknown;
  pid: { at: number | undefined; started: number | undefined };
  term: (string | undefined)[];
  afterExit: string;
  /** Windows only: what cmd.exe printed for a line handed over verbatim. */
  verbatim: string;
  exiting: string[];
  refused: unknown;
  nodePty: string[];
  windows: boolean;
}

/** Runs `bun-host.mjs` once and reads what it measured. */
function measure(): Measured {
  if (bun === undefined) {
    throw new Error(
      'CI has to have a bun: every job installs one, and this would otherwise skip in silence'
    );
  }
  const run = spawnSync(bun, [fixture('bun-host.mjs'), process.execPath], {
    encoding: 'utf-8',
    timeout: 60_000,
  });
  if (run.status !== 0) {
    throw new Error(`bun-host.mjs exited ${run.status}: ${run.stderr}${run.stdout}`);
  }
  return JSON.parse(run.stdout) as Measured;
}

describe.skipIf(skip)('spawn() under Bun', () => {
  // one host for every assertion below, since each run starts a bun and four children
  let m: Measured;
  beforeAll(() => {
    m = measure();
  }, 40_000);

  it('should never load node-pty', () => {
    expect(m.nodePty).toStrictEqual([]);
  });

  it('should give the child a terminal of the size asked for, and tell it about a resize', () => {
    const text = m.report.text;

    expect(text).toContain('"stdin":true');
    expect(text).toContain('"stdout":true');
    expect(text).toContain('"cols":70');
    expect(text).toContain('"rows":20');
    expect(text).toContain('"term":"xterm-256color"');
    expect(text).toContain('{"resized":[100,40]}');
  });

  it('should keep TERM when the caller removes or empties it, as node-pty does', () => {
    expect(m.term).toStrictEqual(['"xterm-256color"', '"xterm-256color"']);
  });

  it('should deliver what is written to the child, and what it writes back, as bytes', () => {
    expect(m.report.text).toContain('{"read":"hé"}');
    expect(m.report.bytes).toBe(true);
    expect(m.report.exit).toStrictEqual({ code: 7, signal: null });
  });

  it('should hand over everything the child wrote before saying it ended', () => {
    expect(m.flood.exit).toStrictEqual({ code: 3, signal: null });
    // ConPTY redraws rather than passing bytes through, as spawn.test.ts says
    if (m.windows) {
      expect(m.flood.atExit).toBeGreaterThan(0);
    } else {
      expect(m.flood.atExit).toBe(300003);
    }
  });

  it('should hang the child up with SIGHUP by default, and ignore what comes after', () => {
    // Windows has no signals, and Bun reports the end it gives a child there as SIGTERM,
    // where node-pty reports the exit code ConPTY's close leaves
    expect(m.kill).toStrictEqual({ code: null, signal: m.windows ? 'SIGTERM' : 'SIGHUP' });
    expect(m.afterExit).toBe('ignored');
  });

  it.runIf(process.platform === 'win32')(
    'should hand cmd.exe a line it was given whole, with its quotes, when asked to',
    () => {
      expect(strip(m.verbatim)).toContain('"C:\\My Dir\\pkg"');
      expect(strip(m.verbatim)).not.toContain('\\"');
    }
  );

  it('should name the pid at the spawn, and `started` should say the same', () => {
    expect(m.pid.at).toBeGreaterThan(0);
    expect(m.pid.started).toBe(m.pid.at);
  });

  it('should not throw from a write or a resize while the child is exiting', () => {
    expect(m.exiting).toStrictEqual([]);
  });

  it('should refuse a command that is not there with the error Node raises for one', () => {
    expect(m.refused).toStrictEqual({
      code: 'ENOENT',
      syscall: 'spawn sigil-pty-no-such-command',
    });
  });

  it('should hang up the session when the host exits without ending the child', async () => {
    const host = spawnSync(bun as string, [fixture('host.mjs'), process.execPath], {
      encoding: 'utf-8',
      timeout: 10_000,
    });
    const pid = Number(host.stdout.trim());

    expect(host.status, host.stderr).toBe(0);
    expect(pid).toBeGreaterThan(0);
    const deadline = Date.now() + 5000;
    let alive = true;
    while (alive && Date.now() < deadline) {
      try {
        process.kill(pid, 0);
        await new Promise((resolve) => setTimeout(resolve, 50));
      } catch {
        alive = false;
      }
    }
    if (alive) {
      process.kill(pid);
    }
    expect(alive).toBe(false);
  });
});
