import { confirm, select, textPrompt } from '../../src/components/index.js';
import { runLinePrompt } from '../../src/components/prompt.js';
import { DISABLE_PASTE } from '../../src/terminal/sequences.js';
import { setup, tick } from './helpers.js';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

/**
 * A prompt whose terminal write fails while it detaches (SIG-692).
 *
 * Giving the input back is a write: the router's `stop()` ends bracketed paste.
 * On a terminal that has gone -- a closed pipe, a revoked tty -- that write
 * throws, and it threw out of `succeed()` ahead of the `try` that resolves the
 * promise, so the caller waited on an answer it had been given and the throw came
 * out of `.catch(report)` as a rejection nobody held.
 */

let stderr: MockInstance<typeof process.stderr.write> | undefined;
let exitCode: typeof process.exitCode;
const rejections: unknown[] = [];
const onRejection = (reason: unknown): void => void rejections.push(reason);

beforeEach(() => {
  exitCode = process.exitCode;
  process.exitCode = undefined;
  rejections.length = 0;
  process.on('unhandledRejection', onRejection);
  stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});

afterEach(() => {
  process.off('unhandledRejection', onRejection);
  stderr?.mockRestore();
  process.exitCode = exitCode;
});

/** What the default report has written so far. */
function written(): string {
  return (stderr?.mock.calls ?? []).map((call) => String(call[0])).join('');
}

/** A terminal whose write of the bracketed-paste reset -- the router's `stop()` -- fails. */
function detachFails() {
  const ui = setup({ columns: 40 });
  const write = ui.stdout.write.bind(ui.stdout);
  ui.stdout.write = (chunk: string): boolean => {
    if (chunk.includes(DISABLE_PASTE)) {
      throw new Error('pipe broke');
    }
    return write(chunk);
  };
  return ui;
}

/** Whether a promise has settled, asked after the microtasks have had their turn. */
async function settledWithin(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true)
  );
  await tick(3);
  return done;
}

describe('a prompt answered on a terminal whose write fails at detach', () => {
  it('should resolve with the answer and report the failure once (SIG-692)', async () => {
    const heard: unknown[] = [];
    const ui = detachFails();
    const answer = textPrompt({
      message: 'name?',
      onError: (error) => void heard.push(error),
      terminal: ui.terminal,
    });
    await tick();
    ui.stdin.send('a');
    await tick();
    ui.stdin.send('\r');

    expect(await settledWithin(answer)).toBe(true);
    await expect(answer).resolves.toBe('a');
    await tick(3);

    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: pipe broke']);
    expect(written()).toBe('');
  });

  it('should still give the screen back, which the throw used to skip (SIG-692)', async () => {
    const ui = detachFails();
    const answer = confirm({ message: 'sure?', terminal: ui.terminal });
    await tick();
    ui.stdin.send('y');
    await expect(answer).resolves.toBe(true);

    // `done()` shows the cursor again; a throw ahead of it left it hidden
    expect(ui.stdout.output).toContain('\u001b[?25h');
  });

  it('should resolve and say nothing when the caller gave no onError (SIG-692)', async () => {
    const ui = detachFails();
    const answer = textPrompt({ message: 'name?', terminal: ui.terminal });
    await tick();
    ui.stdin.send('a');
    await tick();
    ui.stdin.send('\r');

    await expect(answer).resolves.toBe('a');
    await tick(3);
    expect(rejections).toEqual([]);
  });
});

describe('a prompt given up on a terminal whose write fails at detach', () => {
  it('should reject with what ended it, not with the write (SIG-692)', async () => {
    const heard: unknown[] = [];
    const ui = detachFails();
    const answer = textPrompt({
      message: 'name?',
      onError: (error) => void heard.push(error),
      terminal: ui.terminal,
    });
    const caught = answer.catch((error: unknown) => error);
    await tick();
    ui.stdin.send('\u0003');

    const error = await caught;
    expect(String((error as Error).message)).toBe('Cancelled');
    await tick(3);

    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: pipe broke']);
  });

  it('should reject with the abort reason when a signal ends it (SIG-692)', async () => {
    const heard: unknown[] = [];
    const ui = detachFails();
    const controller = new AbortController();
    const answer = textPrompt({
      message: 'name?',
      onError: (error) => void heard.push(error),
      signal: controller.signal,
      terminal: ui.terminal,
    });
    const caught = answer.catch((error: unknown) => error);
    await tick();
    const reason = new Error('stop');
    controller.abort(reason);

    expect(await caught).toBe(reason);
    await tick(3);

    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: pipe broke']);
  });

  it('should reject when the input ends, whatever the write does (SIG-692)', async () => {
    const ui = detachFails();
    const answer = textPrompt({ message: 'name?', terminal: ui.terminal });
    const caught = answer.catch((error: unknown) => error);
    await tick();
    ui.stdin.end();

    expect(String(((await caught) as Error).message)).toBe(
      'Input ended before the prompt was answered'
    );
    await tick(3);
    expect(rejections).toEqual([]);
  });
});

describe('a prompt asked as lines, on a terminal whose write fails at detach', () => {
  it('should resolve with the answer and report the failure once (SIG-692)', async () => {
    const heard: unknown[] = [];
    const ui = detachFails();
    const answer = textPrompt({
      accessible: true,
      message: 'name?',
      onError: (error) => void heard.push(error),
      terminal: ui.terminal,
    });
    await tick();
    ui.stdin.send('a');
    await tick();
    ui.stdin.send('\r');

    expect(await settledWithin(answer)).toBe(true);
    await expect(answer).resolves.toBe('a');
    await tick(3);

    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: pipe broke']);
  });

  it('should reject with what cancelled it, not with the write (SIG-692)', async () => {
    const heard: unknown[] = [];
    const ui = detachFails();
    const answer = textPrompt({
      accessible: true,
      message: 'name?',
      onError: (error) => void heard.push(error),
      terminal: ui.terminal,
    });
    const caught = answer.catch((error: unknown) => error);
    await tick();
    ui.stdin.send('\u0003');

    expect(String(((await caught) as Error).message)).toBe('Cancelled');
    await tick(3);

    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: pipe broke']);
  });

  it('should resolve when the line that says the answer cannot be written (SIG-692)', async () => {
    const ui = setup({ columns: 40 });
    const write = ui.stdout.write.bind(ui.stdout);
    // only what select() says once it has an answer: a failure before that is a
    // prompt that was not answered, and rejects
    ui.stdout.write = (chunk: string): boolean => {
      if (chunk.includes('Chosen:')) {
        throw new Error('pipe broke');
      }
      return write(chunk);
    };
    const heard: unknown[] = [];
    const answer = select({
      accessible: true,
      choices: ['a', 'b'],
      message: 'Pick',
      onError: (error) => void heard.push(error),
      terminal: ui.terminal,
    });
    await tick();
    ui.stdin.send('2\r');

    expect(await settledWithin(answer)).toBe(true);
    await expect(answer).resolves.toBe('b');
    await tick(3);
    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: pipe broke']);
  });

  it('should give the input back and reject when the first question cannot be written (SIG-692)', async () => {
    const ui = setup({ columns: 40 });
    const write = ui.stdout.write.bind(ui.stdout);
    ui.stdout.write = (chunk: string): boolean => {
      if (chunk.includes('name?')) {
        throw new Error('pipe broke');
      }
      return write(chunk);
    };
    const answer = textPrompt({ accessible: true, message: 'name?', terminal: ui.terminal });

    await expect(answer).rejects.toThrow('pipe broke');
    // the router was stopped rather than left reading with a raw stdin
    expect(ui.stdin.rawMode).toBe(false);
    expect(rejections).toEqual([]);
  });
});

describe('a prompt asked as lines whose first() ends it before it returns', () => {
  /** What the form says, so that anything of it on the screen is told from the rest. */
  const form = { ask: 'name? ', echo: true, read: () => ({ value: 'x' }) };

  it('should write no question once the prompt has rejected (SIG-700)', async () => {
    const ui = setup({ columns: 40 });
    const controller = new AbortController();
    const reason = new Error('stop');
    const answer = runLinePrompt<string>(
      { message: 'name?', signal: controller.signal, terminal: ui.terminal },
      () => {
        // the prompt rejects inside this call, before it has a question to write
        controller.abort(reason);
        return form;
      }
    );
    const caught = answer.catch((error: unknown) => error);

    expect(await caught).toBe(reason);
    expect(ui.stdout.text).not.toContain('name?');
    expect(ui.stdin.rawMode).toBe(false);
    expect(rejections).toEqual([]);
  });

  it('should write no lead-in either once the prompt has rejected (SIG-700)', async () => {
    const ui = setup({ columns: 40 });
    const controller = new AbortController();
    const reason = new Error('stop');
    const answer = runLinePrompt<string>(
      { message: 'name?', signal: controller.signal, terminal: ui.terminal },
      () => {
        controller.abort(reason);
        return form;
      },
      ['a lead-in line']
    );

    await expect(answer).rejects.toBe(reason);
    expect(ui.stdout.text).not.toContain('a lead-in line');
    expect(ui.stdout.text).not.toContain('name?');
  });

  it('should hold a promise first() returned after ending the prompt (SIG-700)', async () => {
    const ui = setup({ columns: 40 });
    const controller = new AbortController();
    const reason = new Error('stop');
    const heard: unknown[] = [];
    const answer = runLinePrompt<string>(
      {
        message: 'name?',
        onError: (error) => void heard.push(error),
        signal: controller.signal,
        terminal: ui.terminal,
      },
      () => {
        controller.abort(reason);
        return Promise.reject(new Error('read failed'));
      }
    );

    await expect(answer).rejects.toBe(reason);
    await tick(3);
    expect(rejections).toEqual([]);
    expect(heard.map(String)).toEqual(['Error: read failed']);
    expect(ui.stdout.text).not.toContain('name?');
  });

  it('should report what first() threw after ending the prompt (SIG-700)', async () => {
    const ui = setup({ columns: 40 });
    const controller = new AbortController();
    const reason = new Error('stop');
    const heard: unknown[] = [];
    const answer = runLinePrompt<string>(
      {
        message: 'name?',
        onError: (error) => void heard.push(error),
        signal: controller.signal,
        terminal: ui.terminal,
      },
      () => {
        controller.abort(reason);
        throw new Error('sync boom');
      }
    );

    await expect(answer).rejects.toBe(reason);
    await tick(3);
    expect(heard.map(String)).toEqual(['Error: sync boom']);
    expect(rejections).toEqual([]);
  });

  it('should still write both when first() leaves the prompt alone (SIG-700)', async () => {
    const ui = setup({ columns: 40 });
    const answer = runLinePrompt<string>({ message: 'name?', terminal: ui.terminal }, () => form, [
      'a lead-in line',
    ]);
    await tick();

    expect(ui.stdout.text).toContain('a lead-in line');
    expect(ui.stdout.text).toContain('name?');
    ui.stdin.send('\r');
    await expect(answer).resolves.toBe('x');
  });
});

describe('a prompt asked as lines that ends while its loader is still out', () => {
  /** What the form says, so that anything of it on the screen is told from the rest. */
  const form = { ask: 'name? ', echo: true, read: () => ({ value: 'x' }) };

  /** How a prompt ends while a loader is pending: a Ctrl-C, and an aborted signal. */
  const ways = [
    {
      name: 'Ctrl-C',
      end: (ui: ReturnType<typeof setup>) => ui.stdin.send('\u0003'),
      options: () => ({}),
    },
    {
      name: 'an aborted signal',
      end: (_ui: ReturnType<typeof setup>, controller: AbortController) =>
        controller.abort(new Error('stop')),
      options: (controller: AbortController) => ({ signal: controller.signal }),
    },
  ] as const;

  for (const way of ways) {
    it(`should tell onError once of a loader that rejects after ${way.name} (SIG-708)`, async () => {
      const ui = setup({ columns: 40 });
      const controller = new AbortController();
      const heard: unknown[] = [];
      let reject!: (error: Error) => void;
      const loading = new Promise<typeof form>((_resolve, no) => (reject = no));
      const answer = runLinePrompt<string>(
        {
          message: 'name?',
          onError: (error) => void heard.push(error),
          terminal: ui.terminal,
          ...way.options(controller),
        },
        () => loading,
        ['a lead-in line']
      );
      const caught = answer.catch((error: unknown) => error);
      await tick();

      way.end(ui, controller);
      await caught;
      const before = ui.stdout.text;
      expect(heard).toEqual([]);

      reject(new Error('read failed'));
      await tick(3);

      expect(heard.map(String)).toEqual(['Error: read failed']);
      expect(ui.stdout.text).toBe(before);
      expect(rejections).toEqual([]);
    });

    it(`should write and report nothing of a loader that resolves after ${way.name} (SIG-708)`, async () => {
      const ui = setup({ columns: 40 });
      const controller = new AbortController();
      const heard: unknown[] = [];
      let resolve!: (value: typeof form) => void;
      const loading = new Promise<typeof form>((yes) => (resolve = yes));
      const answer = runLinePrompt<string>(
        {
          message: 'name?',
          onError: (error) => void heard.push(error),
          terminal: ui.terminal,
          ...way.options(controller),
        },
        () => loading
      );
      const caught = answer.catch((error: unknown) => error);
      await tick();

      way.end(ui, controller);
      await caught;
      const before = ui.stdout.text;

      resolve(form);
      await tick(3);

      expect(heard).toEqual([]);
      expect(ui.stdout.text).toBe(before);
      expect(rejections).toEqual([]);
    });
  }

  it('should reject with a loader that fails before anything ended the prompt, and not tell onError (SIG-708)', async () => {
    const ui = setup({ columns: 40 });
    const heard: unknown[] = [];
    const answer = runLinePrompt<string>(
      { message: 'name?', onError: (error) => void heard.push(error), terminal: ui.terminal },
      () => Promise.reject(new Error('read failed'))
    );

    await expect(answer).rejects.toThrow('read failed');
    // the answer is the rejection, so onError is not told of it as well
    expect(heard).toEqual([]);
    expect(rejections).toEqual([]);
  });

  it('should tell onError of a validate that throws after Ctrl-C (SIG-708)', async () => {
    const ui = setup({ columns: 40 });
    const heard: unknown[] = [];
    let reject!: (error: Error) => void;
    const reading = new Promise<never>((_resolve, no) => (reject = no));
    const answer = runLinePrompt<string>(
      { message: 'name?', onError: (error) => void heard.push(error), terminal: ui.terminal },
      { ask: 'name? ', echo: true, read: () => reading }
    );
    const caught = answer.catch((error: unknown) => error);
    await tick();

    // Enter starts a read that does not come back, and Ctrl-C ends the prompt under it
    ui.stdin.send('\r');
    await tick();
    ui.stdin.send('\u0003');
    await caught;
    const before = ui.stdout.text;

    reject(new Error('validate failed'));
    await tick(3);

    expect(heard.map(String)).toEqual(['Error: validate failed']);
    expect(ui.stdout.text).toBe(before);
    expect(rejections).toEqual([]);
  });

  it('should keep a throwing onError from escaping a late loader failure (SIG-708)', async () => {
    const ui = setup({ columns: 40 });
    const controller = new AbortController();
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    let reject!: (error: Error) => void;
    const loading = new Promise<typeof form>((_resolve, no) => (reject = no));
    const answer = runLinePrompt<string>(
      {
        message: 'name?',
        onError: () => {
          throw new Error('handler broke');
        },
        signal: controller.signal,
        terminal: ui.terminal,
      },
      () => loading
    );
    const caught = answer.catch((error: unknown) => error);
    await tick();

    controller.abort(new Error('stop'));
    await caught;
    reject(new Error('read failed'));
    await tick(3);

    expect(rejections).toEqual([]);
    stderr.mockRestore();
  });
});
