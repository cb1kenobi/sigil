import { main } from '../src/index.js';
import { runCommand } from '../src/testing/command.js';
import type { Schema } from '../src/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `completion --live` answers a shell script that spawned the app, writes to the
 * real stdout and ends the process -- so run in a process that is somebody else's
 * it ends theirs (SIG-862). The testing helper and a `main()` inside another one
 * are the two places that reached it unmarked; `commandLine()` is covered in
 * `components/command-line.test.ts`.
 *
 * Each test spies on both `process.stdout.write` and `process.exit`, because
 * what the unfixed query does is write the answer and then wait for ever on a
 * promise only the exit would have ended: a run that does not come back is the
 * defect, so it is raced against a clock.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

/** An app with a slot that has a source, which is what the query answers about. */
function app(): Schema {
  return {
    commands: {
      deploy: {
        args: [{ complete: () => ['dev', 'prod'], name: '<env>' }],
        run(): void {},
      },
    },
    name: 'ops',
  };
}

/** Replaces the two things the query reaches for, and says what they were asked. */
function spy() {
  const written: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(((text: unknown, callback?: () => void) => {
    written.push(String(text));
    callback?.();
    return true;
  }) as never);
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  return { exit, written };
}

/**
 * Whatever `body` came to, or this symbol where it did not come back in time.
 *
 * Five seconds and not one: a run that comes back does so in milliseconds, so the bound is only ever
 * waited out by the hang this guards against, and a short one reported a slow runner as that hang
 * (SIG-1172).
 */
const timedOut = Symbol('timed out');
async function within<T>(body: Promise<T>): Promise<T | typeof timedOut> {
  return Promise.race([
    body,
    new Promise<symbol>((resolve) => setTimeout(resolve, 5000, timedOut).unref()),
  ]) as Promise<T | typeof timedOut>;
}

describe('completion --live in a process that is not the script’s spawn', () => {
  it('should refuse it through the testing helper, and neither write nor exit', async () => {
    const seen = spy();

    const ran = await within(runCommand({ argv: ['completion', '--live=deploy '], schema: app() }));

    expect(ran).not.toBe(timedOut);
    expect(ran).toMatchObject({ code: 2 });
    expect((ran as { err: string }).err).toContain('--live');
    expect(seen.exit).not.toHaveBeenCalled();
    expect(seen.written).toEqual([]);
  });

  it("should refuse it in a nested main() over the app's own schema", async () => {
    const seen = spy();
    const schema = app();
    let nested: unknown;
    const outer: Schema = {
      commands: {
        again: {
          async run(): Promise<void> {
            // the shape a command that composes the app takes, with the error handed
            // back so that it can be read
            try {
              await main({
                argv: ['completion', '--live=deploy '],
                schema,
                settings: { errorHandler: false },
              });
            } catch (error) {
              nested = error;
            }
          },
        },
      },
      name: 'outer',
    };

    const ran = await within(main({ argv: ['again'], schema: outer }));

    expect(ran).not.toBe(timedOut);
    expect(nested).toMatchObject({ code: 'unknown-option' });
    expect(seen.exit).not.toHaveBeenCalled();
    expect(seen.written).toEqual([]);
  });

  // last, and it has to stay last: its `main()` never settles, because `process.exit`
  // is mocked, and every `main()` started after it in this file reads as nested
  it('should still answer a script, which is the one main() in its process', async () => {
    const seen = spy();

    // the same call, at the top: not nested, not marked. The exit is the real
    // behaviour and is what a spawned process ends with, so it is the thing seen
    const ran = await within(
      main({
        argv: ['completion', '--live=deploy '],
        schema: app(),
        settings: { errorHandler: false },
      })
    );

    expect(ran).toBe(timedOut);
    expect(seen.written.join('')).toContain('dev');
    expect(seen.exit).toHaveBeenCalledWith(0);
  });
});
