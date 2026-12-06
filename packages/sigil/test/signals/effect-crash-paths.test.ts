/**
 * Every path that reports an error keeps its call's `crashes` (SIG-918).
 *
 * SIG-906 made an effect take the `main()` call's slot where it is made, so an effect
 * flushed from an event listener still prints a built app's one generic line. Three
 * paths still asked whichever call was running when the error arrived, and from a
 * listener that is none: the fallbacks of the renderer, the input router and the
 * prompts; a handler that wraps what `setErrorHandler()` returned; and the scope's
 * own diagnostics for a flush that never settled. SIG-930 added the decrypt's fallback, the
 * diagnostic for a chain of flushes and the line form of a prompt, which had no case of their own.
 *
 * Each case makes the thing inside a call and drives it from outside one -- a stream
 * or an emitter the test writes to after `main()` has returned, which is what a stdin
 * listener is. A file of its own, since `DEBUG` is read once at the debug module's
 * load.
 */

import { createDecrypt } from '../../src/components/decrypt.js';
import { select, text as ask } from '../../src/components/index.js';
import { box, text as label } from '../../src/element/index.js';
import { main } from '../../src/index.js';
import { createInput } from '../../src/input/index.js';
import {
  captureSlot,
  createEffect,
  handOver,
  onCleanup,
  render,
  trackedRaw,
} from '../../src/renderer/index.js';
import { createEffects, effect, setErrorHandler, State } from '../../src/signals/index.js';
import { createTestTerminal } from '../../src/testing/index.js';
import type { Schema } from '../../src/types.js';
import { setup, tick } from '../components/helpers.js';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DEBUG = 'sigil:error';
});

const GENERIC =
  'Error: Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.\n';
const SECRET = '[SIGIL_SECRET] a thing the app author broke';

let stderr: string[];
let spies: Array<ReturnType<typeof vi.spyOn>>;
let exitCode: typeof process.exitCode;

beforeEach(() => {
  stderr = [];
  exitCode = process.exitCode;
  process.exitCode = undefined;
  spies = [
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      stderr.push(String(chunk));
      return true;
    }) as never),
    // `DEBUG=sigil:error` logs the whole error here
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as never),
  ];
});

afterEach(() => {
  setErrorHandler(undefined);
  for (const spy of spies) {
    spy.mockRestore();
  }
  process.exitCode = exitCode;
});

/** Lets what was scheduled run, whichever queue it went on. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Waits out the frame timer a write asked for. */
const frames = () => new Promise<void>((resolve) => setTimeout(resolve, 100));

/** A schema whose one command runs `body`, and what `crashes` it says. */
function app(body: () => void | Promise<void>, crashes: 'message' | 'stack'): Schema {
  return { name: 'app', settings: { crashes }, commands: { go: { run: body } } };
}

/** The throw every case provokes: not a `CLIError`, so a built app prints it as a crash. */
const boom = () => new TypeError(SECRET);

describe('the input router, whose fallback writes from a stdin listener', () => {
  /** A router made in the call, over a stream the test keeps and writes to afterwards. */
  async function routed(crashes: 'message' | 'stack') {
    const ui = setup({ columns: 40 });
    let stop: (() => void) | undefined;
    await main({
      argv: ['go'],
      schema: app(() => {
        const input = createInput({
          onError: (error) => {
            throw error;
          },
          terminal: ui.terminal,
        });
        input.bind('x', () => {
          throw boom();
        });
        stop = () => input.stop();
      }, crashes),
    });
    return { send: () => ui.stdin.send('x'), stop: () => stop?.() };
  }

  it('should print the generic line where the call said message', async () => {
    const router = await routed('message');
    router.send();
    await tick();

    expect(stderr.join('')).toBe(GENERIC);
    expect(process.exitCode).toBe(1);
    router.stop();
  });

  it('should print the generic line for what an end handler threw, too', async () => {
    const ui = setup({ columns: 40 });
    let stop: (() => void) | undefined;
    await main({
      argv: ['go'],
      schema: app(() => {
        const input = createInput({ terminal: ui.terminal });
        input.onEnd(() => {
          throw boom();
        });
        stop = () => input.stop();
      }, 'message'),
    });
    ui.stdin.end();
    await tick();

    expect(stderr.join('')).toBe(GENERIC);
    stop?.();
  });

  it('should print the whole message where the call said stack', async () => {
    const router = await routed('stack');
    router.send();
    await tick();

    expect(stderr.join('')).toBe(`Error in input: ${SECRET}\n`);
    router.stop();
  });
});

describe('the renderer, whose frame timer writes from a frame a listener asked for', () => {
  /** A renderer made in the call, with a frame handler that throws when `n` is written. */
  async function rendered(crashes: 'message' | 'stack') {
    const ui = createTestTerminal({ columns: 30, rows: 6 });
    const n = new State(0);
    await main({
      argv: ['go'],
      schema: app(() => {
        const view = render(
          () => {
            const line = label('');
            createEffect(() => void line.setText(`n=${n.get()}`));
            return box({}, line);
          },
          {
            onError: (error) => {
              throw error;
            },
            terminal: ui.terminal,
          }
        );
        view.onFrame(() => {
          throw boom();
        });
      }, crashes),
    });
    return { n, ui };
  }

  it('should print the generic line where the call said message', async () => {
    const { n } = await rendered('message');
    n.set(1);
    await frames();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the generic line for a layout that threw, which onError never heard', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 6 });
    const broken = new State(false);
    await main({
      argv: ['go'],
      schema: app(() => {
        render(
          () =>
            box(
              {},
              trackedRaw({
                measure: () => {
                  if (broken.get()) {
                    throw boom();
                  }
                  return { height: 1, width: 4 };
                },
                paint: () => {},
              })
            ),
          {
            onError: (error) => {
              throw error;
            },
            terminal: ui.terminal,
          }
        );
      }, 'message'),
    });
    broken.set(true);
    await frames();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the generic line for a teardown that threw while a frame failed', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 6 });
    const broken = new State(false);
    await main({
      argv: ['go'],
      schema: app(() => {
        render(
          () => {
            onCleanup(() => {
              throw boom();
            });
            return box(
              {},
              trackedRaw({
                measure: () => {
                  if (broken.get()) {
                    throw boom();
                  }
                  return { height: 1, width: 4 };
                },
                paint: () => {},
              })
            );
          },
          {
            onError: (error) => {
              throw error;
            },
            terminal: ui.terminal,
          }
        );
      }, 'message'),
    });
    broken.set(true);
    await frames();

    // one line for what the teardown threw and one for the frame, each the generic one
    expect(stderr.join('')).toBe(GENERIC + GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    const { n } = await rendered('stack');
    n.set(1);
    await frames();

    expect(stderr.join('')).toBe(`Error in frame: ${SECRET}\n`);
  });
});

describe('a prompt, whose late error writes from a stdin listener', () => {
  /** A prompt asked in the call and left running, whose last frame fails after the answer. */
  async function asked(crashes: 'message' | 'stack') {
    const ui = setup({ columns: 40 });
    const write = ui.stdout.write.bind(ui.stdout);
    let breakNext = false;
    ui.stdout.write = (chunk: string): boolean => {
      // the answer's frame, and not the sequences around it
      // eslint-disable-next-line no-control-regex
      if (breakNext && /[a-z]/.test(chunk.replace(/\u001b\[[\d;?]*[A-Za-z]/g, ''))) {
        breakNext = false;
        throw boom();
      }
      return write(chunk);
    };
    let answer: Promise<string> | undefined;
    await main({
      argv: ['go'],
      schema: app(() => {
        answer = ask({
          message: 'name?',
          onError: (error) => {
            throw error;
          },
          terminal: ui.terminal,
        });
      }, crashes),
    });
    await tick();
    ui.stdin.send('a');
    await tick();
    breakNext = true;
    ui.stdin.send('\r');
    await expect(answer).resolves.toBe('a');
    await tick(3);
  }

  it('should print the generic line where the call said message', async () => {
    await asked('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    await asked('stack');

    expect(stderr.join('')).toBe(`Error in prompt: ${SECRET}\n`);
  });
});

describe('a handler that wraps the one setErrorHandler() returned', () => {
  /** An effect made in the call whose flush a listener asks for, behind a wrapping handler. */
  async function wrapped(crashes: 'message' | 'stack', layers = 1) {
    const emitter = new EventEmitter();
    const heard: unknown[] = [];
    let outermost: ((error: unknown) => void) | undefined;
    await main({
      argv: ['go'],
      schema: app(() => {
        for (let layer = 0; layer < layers; layer++) {
          const previous = setErrorHandler((error) => {
            heard.push(error);
            previous(error);
          });
          outermost = previous;
        }
        const count = new State(0);
        effect(() => {
          if (count.get() > 0) {
            throw boom();
          }
        });
        emitter.on('data', () => count.set(1));
      }, crashes),
    });
    emitter.emit('data');
    await settle();
    return Object.assign(heard, { previous: outermost });
  }

  it('should keep the call it was made in, for the default it calls', async () => {
    const heard = await wrapped('message');

    expect(heard).toHaveLength(1);
    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should keep it through two wrappers', async () => {
    const heard = await wrapped('message', 2);

    expect(heard).toHaveLength(2);
    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    await wrapped('stack');

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });

  it('should not leave the slot behind once the handler has returned', async () => {
    // the default report, called by hand after the delivery that set the slot is over,
    // has no call anywhere near it and is answered by the running one, which is none
    const heard = await wrapped('message');
    stderr.length = 0;
    heard.previous?.(boom());

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });

  it('should keep the slot through a handOver() the wrapper makes without one', async () => {
    const emitter = new EventEmitter();
    await main({
      argv: ['go'],
      schema: app(() => {
        const previous = setErrorHandler((error) => handOver(previous, error, 'Error in mine'));
        const count = new State(0);
        effect(() => {
          if (count.get() > 0) {
            throw boom();
          }
        });
        emitter.on('data', () => count.set(1));
      }, 'message'),
    });
    emitter.emit('data');
    await settle();

    expect(stderr.join('')).toBe(GENERIC);
  });
});

describe("the scope's own diagnostics, for a flush that never settled", () => {
  /** Two effects made in the call that write what the other reads once a listener says go. */
  async function cycling(crashes: 'message' | 'stack') {
    const emitter = new EventEmitter();
    const stops: Array<() => void> = [];
    await main({
      argv: ['go'],
      schema: app(() => {
        const go = new State(false);
        const a = new State(0);
        const b = new State(0);
        stops.push(
          effect(() => {
            if (go.get()) {
              b.set(a.get() + 1);
            }
          }),
          effect(() => {
            if (go.get()) {
              a.set(b.get() + 1);
            }
          })
        );
        emitter.on('data', () => go.set(true));
      }, crashes),
    });
    emitter.emit('data');
    await settle();
    // the default scope is shared by every case after this one, and a cycle left in it
    // would be reported again the next time anything in it is written
    for (const stop of stops) {
      stop();
    }
  }

  it('should print the generic line where the call said message', async () => {
    await cycling('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole coded message where the call said stack', async () => {
    await cycling('stack');

    expect(stderr.join('')).toContain('[SIGIL_EFFECTS_UNSETTLED]');
  });
});

describe('captureSlot()', () => {
  it("should be nothing outside a call, and the call's slot inside one", async () => {
    expect(captureSlot()).toBeUndefined();
    let inside: unknown;
    await main({ argv: ['go'], schema: app(() => void (inside = captureSlot()), 'message') });

    expect(inside).toBeDefined();
    expect(captureSlot()).toBeUndefined();
  });
});

describe('a decrypt started by an effect a listener re-ran, whose screen then fails', () => {
  /**
   * A decrypt started inside an effect body that a listener's write re-runs, over a
   * screen that breaks straight after.
   *
   * What is claimed is only the capture in `begin()`: the report is written from a
   * microtask, and a decrypt made inside an effect body that a listener re-ran has
   * `bodySlot` and nothing else to go on, which is cleared once the body returns.
   */
  async function decrypted(crashes: 'message' | 'stack') {
    const emitter = new EventEmitter();
    const ui = setup({ columns: 40 });
    const write = ui.stdout.write.bind(ui.stdout);
    let failing = false;
    ui.stdout.write = (chunk: string): boolean => {
      if (failing) {
        throw new Error('pipe broke');
      }
      return write(chunk);
    };
    await main({
      argv: ['go'],
      schema: app(() => {
        const go = new State(false);
        effect(() => {
          if (go.get()) {
            // nothing to hide, so it finishes on its first frame and queues its teardown
            createDecrypt({
              onError: (error) => {
                throw error;
              },
              terminal: ui.terminal,
              text: ' ',
            }).start();
            failing = true;
          }
        });
        emitter.on('data', () => go.set(true));
      }, crashes),
    });
    emitter.emit('data');
    await settle();
    await tick(3);
  }

  it('should print the generic line where the call said message', async () => {
    await decrypted('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    await decrypted('stack');

    expect(stderr.join('')).toBe('Error in decrypt: pipe broke\n');
  });
});

describe('a chain of flushes between two scopes that never ended', () => {
  /**
   * Two scopes made in the call, each writing what the other reads once a listener says go.
   *
   * Their effects are the ones the chain runs, so `lastSlot` is the only thing that knows
   * the call: the give-up belongs to neither scope's effect and is raised from a microtask
   * the listener's write queued, which the call's async context is gone from.
   */
  async function chaining(crashes: 'message' | 'stack') {
    const emitter = new EventEmitter();
    await main({
      argv: ['go'],
      schema: app(() => {
        const one = createEffects();
        const two = createEffects();
        // nothing runs while the two are being made, which a scope's own scheduler decides
        one.setScheduler(() => {});
        two.setScheduler(() => {});
        const go = new State(false);
        const a = new State(0);
        const b = new State(0);
        one.effect(() => {
          if (go.get()) {
            a.set(b.get() + 1);
          }
        });
        two.effect(() => {
          if (go.get()) {
            b.set(a.get() + 1);
          }
        });
        // the default scheduler: each flush finishes before the next starts, which is what
        // makes it a chain and not a nest
        one.setScheduler(undefined);
        two.setScheduler(undefined);
        emitter.on('data', () => go.set(true));
      }, crashes),
    });
    emitter.emit('data');
    await settle();
  }

  it('should print the generic line where the call said message', async () => {
    await chaining('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole coded message where the call said stack', async () => {
    await chaining('stack');

    expect(stderr.join('')).toMatch(
      /^Error in effect: .*\[SIGIL_EFFECTS_UNSETTLED\].*chained flushes/
    );
  });
});

describe('a prompt asked as lines, whose last line fails after the answer', () => {
  /** A `select()` asked as lines in the call, whose "Chosen" line is written to a pipe that broke. */
  async function asked(crashes: 'message' | 'stack') {
    const ui = setup({ columns: 40 });
    const write = ui.stdout.write.bind(ui.stdout);
    ui.stdout.write = (chunk: string): boolean => {
      if (chunk.includes('Chosen')) {
        throw boom();
      }
      return write(chunk);
    };
    let answer: Promise<string> | undefined;
    await main({
      argv: ['go'],
      schema: app(() => {
        answer = select({
          accessible: true,
          choices: ['a', 'b'],
          message: 'pick?',
          onError: (error) => {
            throw error;
          },
          terminal: ui.terminal,
        });
      }, crashes),
    });
    await tick();
    ui.stdin.send('1');
    await tick();
    ui.stdin.send('\r');
    await expect(answer).resolves.toBe('a');
    await tick(3);
  }

  it('should print the generic line where the call said message', async () => {
    await asked('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    await asked('stack');

    expect(stderr.join('')).toBe(`Error in prompt: ${SECRET}\n`);
  });
});
