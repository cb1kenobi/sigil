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
 *
 * What a case makes is stopped in `afterEach`: `own()` for the effects, routers, renderers
 * and decrypts, `ownPrompt()` for a prompt, and `resetEffects()` for whatever is left in
 * the default scope, which has to be nothing. The local `EventEmitter`s are not registered,
 * and cannot leak: one is referenced only by its case, its listeners write to a `State` that
 * is the case's too, and nothing global holds either -- the effects those listeners feed are
 * what is owned.
 */

import { createDecrypt, type Decrypt } from '../../src/components/decrypt.js';
import { select, textPrompt as ask } from '../../src/components/index.js';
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
import { createTestTerminal, resetEffects } from '../../src/testing/index.js';
import type { Schema } from '../../src/types.js';
import { setup, tick } from '../components/helpers.js';
import { until } from '../until.js';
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
let cleanups: Array<() => void>;

/**
 * Hands what a case made to `afterEach`, which stops it whichever way the case ended.
 *
 * The default effect scope is shared by every case in the file (and a thing left running
 * in it is reported again by the next case that writes anything it watches), so a case
 * never relies on its own last line to put things back -- it says what it made, here, the
 * moment it makes it, and an assertion that fails halfway leaves nothing behind.
 */
function own<T extends () => void>(stop: T): T {
  cleanups.push(stop);
  return stop;
}

/**
 * A prompt asked in a case, which `afterEach` aborts if the case ended before it was answered.
 *
 * A prompt that is still pending when its case ends holds the `data` and `end` listeners it
 * put on the case's input stream (measured: they are gone after the abort and nothing else
 * is). It holds nothing in the default scope: a renderer builds a scope of its own unless it
 * is handed one, so `resetEffects()` has nothing of a prompt's to find. The abort rejects
 * the promise, which by then nobody is awaiting, so that rejection is taken here rather than
 * left unhandled. A prompt that was answered is not touched by it.
 *
 * @param ask - Starts the prompt, given the signal that ends it.
 * @returns What the prompt resolves with, for the case to await.
 */
function ownPrompt<T>(ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const answer = ask(controller.signal);
  answer.catch(() => {});
  own(() => controller.abort());
  return answer;
}

beforeEach(() => {
  cleanups = [];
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

afterEach(async () => {
  // what the case itself wrote is its own; only what the stops write below is looked at
  const written = stderr.length;
  const errors: unknown[] = [];
  // last made, first stopped, and every one even if an earlier one throws
  for (const stop of cleanups.reverse()) {
    try {
      stop();
    } catch (error) {
      errors.push(error);
    }
  }
  cleanups = [];
  // whatever is still in the default scope is something the case made without saying so,
  // and it is stopped too -- a leak the next case would have been told about
  try {
    const left = resetEffects();
    if (left > 0) {
      errors.push(new Error(`a case left ${left} effects running that it did not own()`));
    }
  } catch (error) {
    errors.push(error);
  }
  setErrorHandler(undefined);
  // a stop that reports instead of throwing writes to stderr, possibly from the microtask
  // its disposal queued. The spy is still installed so that it is caught here, in the case
  // that caused it, rather than on the real stderr or in the next case's expectations
  await settle();
  const noise = stderr.slice(written).join('');
  for (const spy of spies) {
    spy.mockRestore();
  }
  process.exitCode = exitCode;
  if (noise !== '') {
    errors.push(new Error(`a stop wrote to stderr: ${JSON.stringify(noise)}`));
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, 'a case left something that would not stop');
  }
});

/** Lets what was scheduled run, whichever queue it went on. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Waits for the frame a write asked for to have reported what it threw, and then for one more
 * frame timer's worth, so an expectation of the exact text still sees a report written twice.
 *
 * The first half is not a fixed wait, because a loaded runner overruns one (SIG-1172): the report is
 * what is observable, so it is what is waited for. The second half is, because it is the absence
 * half: a repeated report has nothing to wait for, and stopping at the first one would let the
 * exact-text checks pass over a second.
 */
async function reported(text: string): Promise<void> {
  await until(() => expect(stderr.join('')).toContain(text));
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
}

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
        own(() => input.stop());
      }, crashes),
    });
    return { send: () => ui.stdin.send('x') };
  }

  it('should print the generic line where the call said message', async () => {
    const router = await routed('message');
    router.send();
    await tick();

    expect(stderr.join('')).toBe(GENERIC);
    expect(process.exitCode).toBe(1);
  });

  it('should print the generic line for what an end handler threw, too', async () => {
    const ui = setup({ columns: 40 });
    await main({
      argv: ['go'],
      schema: app(() => {
        const input = createInput({ terminal: ui.terminal });
        input.onEnd(() => {
          throw boom();
        });
        own(() => input.stop());
      }, 'message'),
    });
    ui.stdin.end();
    await tick();

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    const router = await routed('stack');
    router.send();
    await tick();

    expect(stderr.join('')).toBe(`Error in input: ${SECRET}\n`);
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
        own(() => view.dispose());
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
    await reported(GENERIC);

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the generic line for a layout that threw, which onError never heard', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 6 });
    const broken = new State(false);
    await main({
      argv: ['go'],
      schema: app(() => {
        const view = render(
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
        own(() => view.dispose());
      }, 'message'),
    });
    broken.set(true);
    await reported(GENERIC);

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the generic line for a teardown that threw while a frame failed', async () => {
    const ui = createTestTerminal({ columns: 30, rows: 6 });
    const broken = new State(false);
    await main({
      argv: ['go'],
      schema: app(() => {
        const view = render(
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
        own(() => view.dispose());
      }, 'message'),
    });
    broken.set(true);
    await reported(GENERIC + GENERIC);

    // one line for what the teardown threw and one for the frame, each the generic one
    expect(stderr.join('')).toBe(GENERIC + GENERIC);
  });

  it('should print the whole message where the call said stack', async () => {
    const { n } = await rendered('stack');
    n.set(1);
    await reported(`Error in frame: ${SECRET}\n`);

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
        answer = ownPrompt((signal) =>
          ask({
            message: 'name?',
            onError: (error) => {
              throw error;
            },
            signal,
            terminal: ui.terminal,
          })
        );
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
        own(
          effect(() => {
            if (count.get() > 0) {
              throw boom();
            }
          })
        );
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
        own(
          effect(() => {
            if (count.get() > 0) {
              throw boom();
            }
          })
        );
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
    await main({
      argv: ['go'],
      schema: app(() => {
        const go = new State(false);
        const a = new State(0);
        const b = new State(0);
        own(
          effect(() => {
            if (go.get()) {
              b.set(a.get() + 1);
            }
          })
        );
        own(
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

describe('a decrypt whose screen fails, started where no call is running', () => {
  /**
   * A screen the test can break: once `fail()` is called every write throws, so the teardown
   * a finished decrypt queues is what fails and the decrypt's own fallback reports it.
   */
  function breakable() {
    const ui = setup({ columns: 40 });
    const write = ui.stdout.write.bind(ui.stdout);
    let failing = false;
    ui.stdout.write = (chunk: string): boolean => {
      if (failing) {
        throw new Error('pipe broke');
      }
      return write(chunk);
    };
    return {
      fail: () => void (failing = true),
      terminal: ui.terminal,
    };
  }

  /**
   * A decrypt over `terminal` whose text is a space, which has nothing to hide, so it finishes
   * on its first frame and queues its teardown. The case stops it after.
   */
  function spaced(terminal: ReturnType<typeof setup>['terminal']): Decrypt {
    const decrypt = createDecrypt({
      onError: (error) => {
        throw error;
      },
      terminal,
      text: ' ',
    });
    own(() => decrypt.cancel());
    return decrypt;
  }

  /**
   * A decrypt started inside an effect body that a listener's write re-runs, over a
   * screen that breaks straight after.
   *
   * The report is written from a microtask, and a decrypt made inside an effect body that a
   * listener re-ran has `bodySlot` and nothing else to go on, which is cleared once the body
   * returns.
   */
  async function decrypted(crashes: 'message' | 'stack') {
    const emitter = new EventEmitter();
    const screen = breakable();
    await main({
      argv: ['go'],
      schema: app(() => {
        const go = new State(false);
        own(
          effect(() => {
            if (go.get()) {
              spaced(screen.terminal).start();
              screen.fail();
            }
          })
        );
        emitter.on('data', () => go.set(true));
      }, crashes),
    });
    emitter.emit('data');
    await settle();
    await tick(3);
  }

  /**
   * A decrypt made in the call and run to the end there, then started again from a listener.
   *
   * Nothing runs in the call when the second run starts, and no effect body is running
   * either, so what `start()` finds is nothing: the decrypt has to have kept the call its
   * first `start()` took (the `??`). A decrypt made and started in one call, awaited or not, passes whether or not it
   * does -- a promise reaction keeps the async context of the `.then()` that made it -- so
   * this is the shape that tells.
   */
  async function restarted(crashes: 'message' | 'stack') {
    const emitter = new EventEmitter();
    const screen = breakable();
    await main({
      argv: ['go'],
      schema: app(async () => {
        const decrypt = spaced(screen.terminal);
        await decrypt.start().done;
        emitter.on('data', () => {
          decrypt.start();
          screen.fail();
        });
      }, crashes),
    });
    emitter.emit('data');
    await settle();
    await tick(3);
  }

  /**
   * A decrypt made before any call and started inside one, which is a call's to answer for
   * from then on: its promise chain was made outside, so nothing in it knows the call.
   */
  async function started(crashes: 'message' | 'stack') {
    const screen = breakable();
    const decrypt = spaced(screen.terminal);
    await main({
      argv: ['go'],
      schema: app(() => {
        decrypt.start();
        screen.fail();
      }, crashes),
    });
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

  /**
   * A decrypt made inside an effect body a listener re-ran, and started by a later listener.
   *
   * The only shape the capture at `createDecrypt()` is for: made with `bodySlot` and no
   * running call, and started with neither, so the creation is the one place the call is known.
   */
  async function remade(crashes: 'message' | 'stack') {
    const emitter = new EventEmitter();
    const screen = breakable();
    await main({
      argv: ['go'],
      schema: app(() => {
        const go = new State(false);
        own(
          effect(() => {
            if (go.get()) {
              const decrypt = spaced(screen.terminal);
              emitter.on('later', () => {
                decrypt.start();
                screen.fail();
              });
            }
          })
        );
        emitter.on('data', () => go.set(true));
      }, crashes),
    });
    emitter.emit('data');
    await settle();
    emitter.emit('later');
    await settle();
    await tick(3);
  }

  it('should keep the call it was made in when a listener starts it again', async () => {
    await restarted('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message of a restart where the call said stack', async () => {
    await restarted('stack');

    expect(stderr.join('')).toBe('Error in decrypt: pipe broke\n');
  });

  it('should keep the call an effect body made it in, when a later listener starts it', async () => {
    await remade('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message of that one where the call said stack', async () => {
    await remade('stack');

    expect(stderr.join('')).toBe('Error in decrypt: pipe broke\n');
  });

  it('should take the call it is started in when it was made outside one', async () => {
    await started('message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should print the whole message of one started in a call that said stack', async () => {
    await started('stack');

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
        const go = new State(false);
        const a = new State(0);
        const b = new State(0);
        // disposing what a stalled scope holds is what lets it settle, so the two are not left
        // stalled behind the case
        own(
          one.effect(() => {
            if (go.get()) {
              a.set(b.get() + 1);
            }
          })
        );
        own(
          two.effect(() => {
            if (go.get()) {
              b.set(a.get() + 1);
            }
          })
        );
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
      /^Error in effect: \[SIGIL_EFFECTS_UNSETTLED\] [^\n]*chained flushes[^\n]*\nSee [^\n]*\n$/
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
        answer = ownPrompt((signal) =>
          select({
            accessible: true,
            choices: ['a', 'b'],
            message: 'pick?',
            onError: (error) => {
              throw error;
            },
            signal,
            terminal: ui.terminal,
          })
        );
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
