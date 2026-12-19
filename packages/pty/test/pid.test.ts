import { spawn } from '../src/index.js';
import { pidOf } from '../src/node.js';
import { fixture, read } from './helpers.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * What `spawnNode()` answers when node-pty has not named the pid, which is Windows and
 * cannot be had anywhere else: a backend whose pid is 0 until it is told otherwise.
 */
const unnamed = vi.hoisted(() => ({
  on: false,
  pid: 0,
  started: Promise.resolve<number | undefined>(undefined),
}));

vi.mock('../src/node.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/node.js')>();
  return {
    ...real,
    spawnNode: (...args: Parameters<typeof real.spawnNode>) => {
      if (!unnamed.on) {
        return real.spawnNode(...args);
      }
      return {
        exited: new Promise<never>(() => {}),
        kill() {},
        get pid() {
          return unnamed.pid;
        },
        resize() {},
        started: unnamed.started,
        write() {},
      };
    },
  };
});

/** The part of node-pty's child `pidOf()` reads, with a pid that is named when it is told to. */
function child(): { pid: number; name(pid: number): void } {
  const fake = {
    pid: 0,
    name(pid: number) {
      fake.pid = pid;
    },
  };
  return fake;
}

describe('a pid that is never 0 (SIG-1296)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('pidOf()', () => {
    it('should resolve at once with a pid that is already known', async () => {
      const fake = child();
      fake.name(4242);
      expect(await pidOf(fake, new Promise(() => {}))).toBe(4242);
    });

    it('should wait for a pid that node-pty names after the spawn', async () => {
      vi.useFakeTimers();
      const fake = child();
      let named: number | undefined;
      void pidOf(fake, new Promise(() => {})).then((pid) => {
        named = pid;
      });
      await vi.advanceTimersByTimeAsync(100);
      expect(named).toBeUndefined();
      fake.name(4242);
      await vi.advanceTimersByTimeAsync(100);
      expect(named).toBe(4242);
    });

    it('should resolve undefined, not 0, when the child ends before it was named', async () => {
      vi.useFakeTimers();
      const fake = child();
      let end: () => void = () => {};
      const exited = new Promise<void>((resolve) => {
        end = resolve;
      });
      const answer = pidOf(fake, exited);
      await vi.advanceTimersByTimeAsync(50);
      end();
      // well before the bound
      await vi.advanceTimersByTimeAsync(1);
      expect(await answer).toBeUndefined();
    });

    it('should resolve undefined, not 0, once the bound has passed', async () => {
      vi.useFakeTimers();
      const answer = pidOf(child(), new Promise(() => {}));
      await vi.advanceTimersByTimeAsync(5001);
      expect(await answer).toBeUndefined();
    });

    it('should leave no timer behind once it has answered', async () => {
      vi.useFakeTimers();
      const fake = child();
      const answer = pidOf(fake, new Promise(() => {}));
      fake.name(1);
      await vi.advanceTimersByTimeAsync(10);
      await answer;
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('spawn()', () => {
    it('should answer undefined for a pid its backend has not got, and hand on `started`', async () => {
      unnamed.on = true;
      unnamed.started = Promise.resolve(7);
      try {
        const pty = spawn(process.execPath, [fixture('wait.mjs')]);
        expect(pty.pid).toBeUndefined();
        unnamed.pid = 7;
        expect(pty.pid).toBe(7);
        expect(await pty.started).toBe(7);
      } finally {
        unnamed.on = false;
        unnamed.pid = 0;
      }
    });

    it('should never answer a pid of 0, and name the child by the time `started` resolves', async () => {
      const pty = spawn(process.execPath, [fixture('wait.mjs')]);
      const out = read(pty);
      // straight after the spawn: where node-pty has not named it yet there is none
      expect(pty.pid).not.toBe(0);
      const pid = await pty.started;
      expect(pid).toBeGreaterThan(0);
      expect(pty.pid).toBe(pid);
      await out.until('ready');
      // the child says what its own pid is, which is the one it was named by
      expect(out.text()).toContain(`ready ${pid}`);
      pty.kill();
      await pty.exited;
    });

    it('should settle `started` for a child that ends at once, with a pid or with none but never 0', async () => {
      const pty = spawn(process.execPath, [fixture('flood.mjs'), '1']);
      const pid = await pty.started;
      await pty.exited;
      expect(pid === undefined || pid > 0).toBe(true);
      expect(pty.pid).not.toBe(0);
    });
  });
});
