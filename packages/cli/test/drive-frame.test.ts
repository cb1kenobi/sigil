import type { Session, WaitOptions } from '../src/drive/session.ts';
import { Sessions } from '../src/drive/sessions.ts';
import type { PtyExit } from '@ttylabs/pty';
import type { Emulator } from '@ttylabs/sigil/vt';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * A wait does not answer in the middle of a frame a program marked with synchronized
 * output (SIG-1445). The pty is a fake, so the test splits a frame where it likes and
 * the clock is its own: no assertion here depends on how fast a machine is, or on
 * whether a platform's console passes the markers on.
 */

const fake = vi.hoisted(() => ({
  emulator: undefined as undefined | Emulator,
  exit: undefined as undefined | ((exit: PtyExit) => void),
}));

vi.mock('@ttylabs/pty', () => ({
  spawnInEmulator: (emulator: Emulator) => {
    fake.emulator = emulator;
    return {
      exited: new Promise<PtyExit>((resolve) => {
        fake.exit = resolve;
      }),
      kill: () => {},
      pty: { kill: () => {}, pid: 4242 },
      resize: () => {},
      write: () => {},
    };
  },
}));

const BEGIN = '\x1b[?2026h';
const END = '\x1b[?2026l';

afterEach(() => {
  vi.useRealTimers();
});

/** A session over the fake, with the clock stopped. */
async function session(): Promise<Session> {
  const started = await new Sessions().start({ command: 'node' });
  vi.useFakeTimers();
  return started;
}

/** What the program writes. */
function draw(data: string): void {
  fake.emulator!.write(data);
}

/** A wait that can be asked whether it has answered. */
function waiting(
  one: Session,
  options: Partial<WaitOptions>
): { answer: () => undefined | { reason: string; screen: string } } {
  let answer: undefined | { reason: string; screen: string };
  void one.wait({ timeoutMs: 60_000, ...options }).then(({ reason }) => {
    answer = { reason, screen: one.emulator.text().join('\n').trimEnd() };
  });
  return { answer: () => answer };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('sigil mcp, a wait and a half-drawn frame (SIG-1445)', () => {
  it.each([
    ['text', { text: 'top' }],
    ['idle', { idleMs: 100 }],
  ] as const)('should not answer a wait for %s inside a frame', async (reason, options) => {
    const one = await session();
    const wait = waiting(one, options);
    draw(`${BEGIN}top\r\n`);
    // longer than either quiet, and short of the second a frame is given
    await pass(900);
    expect(wait.answer()).toBeUndefined();
    draw(`bottom${END}`);
    await pass(100);
    expect(wait.answer()).toStrictEqual({ reason, screen: 'top\nbottom' });
  });

  it.each([
    ['text', { text: 'top' }],
    ['idle', { idleMs: 100 }],
  ] as const)(
    'should answer a wait for %s after a second when the frame is never ended',
    async (reason, options) => {
      const one = await session();
      const wait = waiting(one, options);
      draw(`${BEGIN}top`);
      await pass(999);
      expect(wait.answer()).toBeUndefined();
      await pass(100);
      expect(wait.answer()).toStrictEqual({ reason, screen: 'top' });
    }
  );

  it('should give each frame its own second', async () => {
    const one = await session();
    const wait = waiting(one, { idleMs: 100 });
    draw(`${BEGIN}one`);
    await pass(800);
    // one write ends a frame and begins the next, so the mode is never seen reset
    draw(`${END}${BEGIN} two`);
    await pass(800);
    expect(wait.answer()).toBeUndefined();
    await pass(300);
    expect(wait.answer()).toMatchObject({ screen: 'one two' });
  });

  it('should answer as soon as the program ends inside a frame', async () => {
    const one = await session();
    const wait = waiting(one, { idleMs: 100 });
    draw(`${BEGIN}top`);
    await pass(200);
    fake.exit!({ code: 0, signal: null });
    await pass(0);
    expect(wait.answer()).toStrictEqual({ reason: 'exit', screen: 'top' });
  });

  it('should finish the frame it is in when the deadline falls inside one', async () => {
    const one = await session();
    const wait = waiting(one, { text: 'top', timeoutMs: 100 });
    draw(`${BEGIN}top\r\n`);
    await pass(500);
    expect(wait.answer()).toBeUndefined();
    draw(`bottom${END}`);
    await pass(0);
    expect(wait.answer()).toStrictEqual({ reason: 'text', screen: 'top\nbottom' });
  });

  it('should stop a second past the deadline for a program never seen between frames', async () => {
    const one = await session();
    const wait = waiting(one, { text: 'never', timeoutMs: 500 });
    draw(`${BEGIN}0`);
    for (let frame = 0; frame < 14; frame++) {
      await pass(100);
      draw(`${END}${BEGIN}.`);
    }
    expect(wait.answer()).toBeUndefined();
    await pass(100);
    expect(wait.answer()).toMatchObject({ reason: 'timeout' });
  });

  it('should answer a cancelled wait at once, inside a frame or not', async () => {
    const one = await session();
    const cancel = new AbortController();
    const wait = waiting(one, { idleMs: 100, signal: cancel.signal });
    draw(`${BEGIN}top`);
    cancel.abort();
    await pass(0);
    expect(wait.answer()).toMatchObject({ reason: 'timeout' });
  });
});
