import { footer, INCOMPLETE_OUTPUT } from '../src/drive/screen.ts';
import { MAX_SESSIONS, Sessions } from '../src/drive/sessions.ts';
import { driveTools } from '../src/drive/tools.ts';
import type { PtyExit } from '@ttylabs/pty';
import { createEmulator } from '@ttylabs/sigil/vt';
import { describe, expect, it, vi } from 'vitest';

/**
 * What `sigil mcp` says when the pty could not be sure it delivered everything a
 * program wrote (SIG-1321). The flag is `@ttylabs/pty`'s, measured by its own tests on
 * the platform where output is lost; this is what is done with it, so the pty is a fake
 * whose exit is set by the test and the same assertions hold on every platform.
 */

const fake = vi.hoisted(() => ({ exit: undefined as undefined | ((exit: PtyExit) => void) }));

vi.mock('@ttylabs/pty', () => ({
  spawnInEmulator: () => ({
    exited: new Promise<PtyExit>((resolve) => {
      fake.exit = resolve;
    }),
    kill: () => {},
    pty: { kill: () => {}, pid: 4242 },
    resize: () => {},
    write: () => {},
  }),
}));

/** Starts a program that ends as `exit` says, and returns the tools and its session. */
async function ended(exit: PtyExit): Promise<{
  call: (name: string, args: Record<string, unknown>) => Promise<string>;
  data: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}> {
  const sessions = new Sessions();
  const tools = driveTools(sessions);
  const session = await sessions.start({ command: 'node' });
  fake.exit?.(exit);
  await session.wait({ timeoutMs: 1000 });
  const run = async (name: string, args: Record<string, unknown>) => {
    const tool = tools.find((t) => t.name === name);
    const result = await tool!.call(
      { session: session.id, ...args },
      {
        elicit: () => Promise.reject(new Error('not asked')),
        elicits: false,
        progress: () => {},
        reports: false,
        signal: new AbortController().signal,
      }
    );
    return result;
  };
  return {
    call: async (name, args) => {
      const first = (await run(name, args)).content[0];
      return first?.type === 'text' ? first.text : '';
    },
    data: async (name, args) => (await run(name, args)).structuredContent ?? {},
  };
}

describe('sigil mcp, when a program may have lost its output (SIG-1321)', () => {
  it('should say so in what app_wait and app_screen answer, and in the structured result', async () => {
    const run = await ended({ code: 0, signal: null, outputMayBeIncomplete: true });

    for (const answer of [
      await run.call('app_wait', { exit: true }),
      await run.call('app_screen', {}),
    ]) {
      expect(answer).toContain('exited with code 0');
      expect(answer).toContain(INCOMPLETE_OUTPUT);
    }
    expect(await run.data('app_screen', {})).toMatchObject({
      exit: { code: 0, outputMayBeIncomplete: true, signal: null },
    });
  });

  it('should say so when the program is stopped after it ended', async () => {
    const run = await ended({ code: 0, signal: null, outputMayBeIncomplete: true });

    expect(await run.call('app_stop', {})).toContain(`exited with code 0; ${INCOMPLETE_OUTPUT}.`);
  });

  it('should say nothing of it for a program whose exit carries no such flag', async () => {
    const run = await ended({ code: 0, signal: null });

    for (const answer of [
      await run.call('app_wait', { exit: true }),
      await run.call('app_screen', {}),
    ]) {
      expect(answer).toContain('exited with code 0');
      expect(answer).not.toContain('incomplete');
    }
    expect(await run.data('app_screen', {})).toMatchObject({ exit: { code: 0, signal: null } });
    expect(await run.data('app_screen', {})).not.toHaveProperty('exit.outputMayBeIncomplete');
    expect(await run.call('app_stop', {})).not.toContain('incomplete');
  });
});

describe('sigil mcp, at its session cap', () => {
  it('should count the sessions it holds, ended ones included, and say so', async () => {
    const sessions = new Sessions();
    for (let one = 0; one < MAX_SESSIONS; one++) {
      await sessions.start({ command: 'node' });
    }
    // the one started last ends, and holds its slot until app_stop forgets it
    fake.exit?.({ code: 0, signal: null });

    const error = await sessions.start({ command: 'node' }).catch((err: unknown) => err);
    expect(String(error)).toContain(
      `There are already ${MAX_SESSIONS} sessions held, running or ended`
    );
    expect(String(error)).toContain('app_stop');
    expect(String(error)).not.toContain('running;');
  });
});

describe('footer(), for a program that may have lost its output (SIG-1321)', () => {
  it('should add the note beside how the program ended, and only when the flag is there', () => {
    const vt = createEmulator({ cols: 20, rows: 6 });

    expect(footer(vt, { code: 0, outputMayBeIncomplete: true, signal: null })).toBe(
      `-- 20x6 | cursor row 0 col 0 | exited with code 0 | ${INCOMPLETE_OUTPUT}`
    );
    expect(footer(vt, { code: 0, signal: null })).not.toContain('incomplete');
    expect(footer(vt, undefined)).not.toContain('incomplete');
  });
});
