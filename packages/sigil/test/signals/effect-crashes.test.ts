/**
 * What the default effect error handler prints in a built app (SIG-905).
 *
 * `main()` and `runApp()` print a crash as one generic line where `Settings.crashes`
 * says `'message'`, which is what `sigil build` bakes in. The default effect error
 * handler lives in `@ttylabs/sigil/signals`, which cannot import the renderer, and
 * printed the error's whole message whether the app was built or not -- and since
 * SIG-534 that message carries a code and a path into `node_modules`. `main()` puts
 * the renderer's answer in the call's slot and the handler asks it.
 *
 * A file of its own, because `DEBUG` is read once at the debug module's own load:
 * the whole error is logged to `DEBUG=sigil:error` and the only way to observe that
 * is to set the variable before the import.
 */

import { main } from '../../src/index.js';
import { effect, setErrorHandler, State } from '../../src/signals/index.js';
import type { Schema } from '../../src/types.js';
import { CLIError } from '../../src/util/cli-error.js';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DEBUG = 'sigil:error';
});

const GENERIC =
  'Error: Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.\n';
const SECRET = '[SIGIL_SECRET] an effect of the app author broke';

let stderr: string[];
let stdout: string[];
let spies: Array<ReturnType<typeof vi.spyOn>>;
let exitCode: typeof process.exitCode;

beforeEach(() => {
  stderr = [];
  stdout = [];
  exitCode = process.exitCode;
  process.exitCode = undefined;
  spies = [
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      stderr.push(String(chunk));
      return true;
    }) as never),
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
      stdout.push(String(chunk));
      return true;
    }) as never),
  ];
});

afterEach(() => {
  setErrorHandler(undefined);
  for (const spy of spies) {
    spy.mockRestore();
  }
  process.exitCode = exitCode;
});

/** An effect that throws `error` on its second run, which is after the call has begun. */
function throwing(error: unknown): void {
  const count = new State(0);
  effect(() => {
    if (count.get() > 0) {
      throw error;
    }
  });
  count.set(1);
}

/** Lets what a call scheduled run, whichever queue it went on. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A schema whose one command runs `body`. */
function app(body: () => void | Promise<void>, settings?: Schema['settings']): Schema {
  return {
    name: 'app',
    ...(settings && { settings }),
    commands: { go: { run: body } },
  };
}

describe('an effect that threw, in a call that prints crashes as one line', () => {
  it('should print the generic line and not the message', async () => {
    await main({
      argv: ['go'],
      schema: app(() => throwing(new TypeError(SECRET)), { crashes: 'message' }),
    });
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
    expect(process.exitCode).toBe(1);
  });

  it('should log the whole error to DEBUG=sigil:error', async () => {
    await main({
      argv: ['go'],
      schema: app(() => throwing(new TypeError(SECRET)), { crashes: 'message' }),
    });
    await settle();

    expect(stdout.join('')).toContain(SECRET);
  });

  it('should print a thrown value that is not an Error as the generic line too', async () => {
    await main({
      argv: ['go'],
      schema: app(() => throwing('a bare string'), { crashes: 'message' }),
    });
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print a CLIError by its message, as main() does', async () => {
    await main({
      argv: ['go'],
      schema: app(() => throwing(new CLIError('No project called "demo"')), {
        crashes: 'message',
      }),
    });
    await settle();

    expect(stderr.join('')).toBe('Error in effect: No project called "demo"\n');
  });

  it('should say the generic line once when a handler threw as well', async () => {
    await main({
      argv: ['go'],
      schema: app(
        () => {
          setErrorHandler(() => {
            throw new TypeError('handler broke');
          });
          throwing(new TypeError(SECRET));
        },
        { crashes: 'message' }
      ),
    });
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should still let a handler of the app take the error', async () => {
    const taken: unknown[] = [];
    await main({
      argv: ['go'],
      schema: app(
        () => {
          setErrorHandler((error) => taken.push(error));
          throwing(new TypeError(SECRET));
        },
        { crashes: 'message' }
      ),
    });
    await settle();

    expect(taken).toHaveLength(1);
    expect(stderr.join('')).toBe('');
    expect(process.exitCode).toBeUndefined();
  });

  it('should give a nested call the answer of the call around it', async () => {
    const inner = app(() => throwing(new TypeError(SECRET)));
    await main({
      argv: ['go'],
      schema: app(
        async () => {
          await main({ argv: ['go'], schema: inner });
        },
        { crashes: 'message' }
      ),
    });
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should let a nested call that says otherwise be answered for', async () => {
    const inner = app(() => throwing(new TypeError(SECRET)), { crashes: 'stack' });
    await main({
      argv: ['go'],
      schema: app(
        async () => {
          await main({ argv: ['go'], schema: inner });
        },
        { crashes: 'message' }
      ),
    });
    await settle();

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });
});

describe('an effect that threw, from source or outside any call', () => {
  it('should print the whole message where crashes is stack', async () => {
    await main({
      argv: ['go'],
      schema: app(() => throwing(new TypeError(SECRET)), { crashes: 'stack' }),
    });
    await settle();

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
    expect(process.exitCode).toBe(1);
  });

  it('should print the whole message where the schema says nothing', async () => {
    await main({ argv: ['go'], schema: app(() => throwing(new TypeError(SECRET))) });
    await settle();

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });

  it('should print the whole message from a script that never called main()', async () => {
    throwing(new TypeError(SECRET));
    await settle();

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
    expect(process.exitCode).toBe(1);
  });

  it('should not print the generic line after a call that wanted it has finished', async () => {
    await main({
      argv: ['go'],
      schema: app(() => {}, { crashes: 'message' }),
    });
    throwing(new TypeError(SECRET));
    await settle();

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });
});

describe('an effect flushed from an event listener, which the call has left behind', () => {
  /** An emitter made outside any call, as a stream or a signal is: its listeners run in its context. */
  function listening(crashes: 'message' | 'stack' | undefined): {
    emitter: EventEmitter;
    ran: Promise<unknown>;
  } {
    const emitter = new EventEmitter();
    const ran = main({
      argv: ['go'],
      schema: app(() => {
        const count = new State(0);
        effect(() => {
          if (count.get() > 0) {
            throw new TypeError(SECRET);
          }
        });
        emitter.on('data', () => count.set(1));
      }, crashes && { crashes }),
    });
    return { emitter, ran };
  }

  it('should print the generic line, from the slot the effect was created in', async () => {
    const { emitter, ran } = listening('message');
    await ran;
    emitter.emit('data');
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
    expect(process.exitCode).toBe(1);
  });

  it('should print the whole message where that call said stack', async () => {
    const { emitter, ran } = listening('stack');
    await ran;
    emitter.emit('data');
    await settle();

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });

  it('should print the generic line for an effect its parent made when the parent re-ran', async () => {
    const emitter = new EventEmitter();
    const regen = new State(0);
    const boom = new State(0);
    await main({
      argv: ['go'],
      schema: app(
        () => {
          effect(() => {
            regen.get();
            effect(() => {
              if (boom.get() > 0) {
                throw new TypeError(SECRET);
              }
            });
          });
          emitter.on('data', () => regen.set(1));
          emitter.on('boom', () => boom.set(1));
        },
        { crashes: 'message' }
      ),
    });
    emitter.emit('data');
    await settle();
    emitter.emit('boom');
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the generic line for a cleanup that threw on a re-run', async () => {
    const emitter = new EventEmitter();
    await main({
      argv: ['go'],
      schema: app(
        () => {
          const count = new State(0);
          effect(() => {
            count.get();
            return () => {
              throw new TypeError(SECRET);
            };
          });
          emitter.on('data', () => count.set(1));
        },
        { crashes: 'message' }
      ),
    });
    emitter.emit('data');
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the generic line for a handler that threw as well', async () => {
    const emitter = new EventEmitter();
    await main({
      argv: ['go'],
      schema: app(
        () => {
          const count = new State(0);
          setErrorHandler(() => {
            throw new TypeError('handler broke');
          });
          effect(() => {
            if (count.get() > 0) {
              throw new TypeError(SECRET);
            }
          });
          emitter.on('data', () => count.set(1));
        },
        { crashes: 'message' }
      ),
    });
    emitter.emit('data');
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });
});

describe('an effect that threw a system error', () => {
  const ESC = String.fromCharCode(0x1b);

  /** What a failed `open()` says: the path is the person's, and it has an escape in it. */
  function missing(): Error {
    return Object.assign(new Error(`ENOENT: no such file or directory, open '/tmp/a${ESC}[31mb'`), {
      code: 'ENOENT',
      syscall: 'open',
    });
  }

  it.each(['message', 'stack'] as const)(
    'should escape its message where crashes is %s',
    async (crashes) => {
      await main({ argv: ['go'], schema: app(() => throwing(missing()), { crashes }) });
      await settle();

      expect(stderr.join('')).toBe(
        "Error in effect: ENOENT: no such file or directory, open '/tmp/a\\x1B[31mb'\n"
      );
    }
  );

  it('should escape it outside any call, too', async () => {
    throwing(missing());
    await settle();

    expect(stderr.join('')).not.toContain(ESC);
    expect(stderr.join('')).toContain('\\x1B[31mb');
  });

  it("should leave a CLIError unescaped, which is the program's own text", async () => {
    await main({ argv: ['go'], schema: app(() => throwing(new CLIError(`bold ${ESC}[1m`))) });
    await settle();

    expect(stderr.join('')).toContain(ESC);
  });
});
