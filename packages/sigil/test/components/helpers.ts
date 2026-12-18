import { type Ansi, createAnsi } from '../../src/ansi/index.js';
import type * as Barrel from '../../src/components/index.js';
import type { runLinePrompt, runPrompt } from '../../src/components/prompt.js';
import {
  createTerminal,
  type InputStream,
  type OutputStream,
  type Terminal,
} from '../../src/terminal/index.js';
import { createLiveRegion, type LiveRegion } from '../../src/terminal/live.js';
import { Screen, screenStream } from '../../src/testing/screen.js';
import { HELD_KEYS } from '../../src/util/held-keys.js';
import { reading } from './reads.js';
import { PassThrough } from 'node:stream';
import { vi } from 'vitest';

/**
 * What is left of a string once the escape sequences are gone.
 *
 * The carriage return goes too: a repaint leads with `CURSOR_HOME`, which moves
 * the cursor without being an escape sequence, so what is left is what shows.
 *
 * @param text - The written output.
 * @returns The text a person would see.
 */
function strip(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\[[\d;?]*[A-Za-z]/g, '').replace(/\r/g, '');
}

export interface FakeStream {
  columns: number | undefined;
  emit(event: string): void;
  /** Only the most recent frame, stripped. */
  readonly frame: string;
  isTTY: boolean;
  on(event: string, listener: (...args: unknown[]) => void): FakeStream;
  /** Everything written, exactly as it was written. */
  readonly output: string;
  removeListener(event: string, listener: (...args: unknown[]) => void): FakeStream;
  /** Everything written, stripped. */
  readonly text: string;
  write(chunk: string): boolean;
  written: string[];
}

/** A stream that records what was written, standing in for stdout. */
export function createStream(opts: { columns?: number; isTTY?: boolean } = {}): FakeStream {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const stream: FakeStream = {
    columns: opts.columns ?? 80,
    isTTY: opts.isTTY ?? true,
    written: [],

    get output(): string {
      return stream.written.join('');
    },

    get text(): string {
      return strip(stream.output);
    },

    /**
     * Frames are separated by the sequences that erase the last one rather than
     * by newlines -- a repaint is `\r ESC[0J <frame>` -- so splitting the output
     * on a newline finds the lines of one frame, not the frames themselves.
     */
    get frame(): string {
      return strip(stream.written.at(-1) ?? '');
    },

    on(event: string, listener: (...args: unknown[]) => void): FakeStream {
      let set = listeners.get(event);
      if (!set) {
        listeners.set(event, (set = new Set()));
      }
      set.add(listener);
      return stream;
    },

    removeListener(event: string, listener: (...args: unknown[]) => void): FakeStream {
      listeners.get(event)?.delete(listener);
      return stream;
    },

    emit(event: string): void {
      // eslint-disable-next-line unicorn/no-useless-spread
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener();
      }
    },

    write(chunk: string): boolean {
      stream.written.push(chunk);
      return true;
    },
  };

  return stream;
}

/**
 * Stdin, as a real `PassThrough` rather than something shaped like one.
 *
 * It has to be real. A hand-written async iterable has no `return()`, and that
 * is exactly the method Node's stream iterator implements by *destroying* the
 * stream -- so a fake one cannot show the bug where finishing a prompt left
 * `process.stdin` destroyed and the next prompt with nothing to read.
 */
export interface FakeInput extends PassThrough {
  isTTY: boolean;
  rawMode: boolean;
  /** Sends a chunk to whatever is reading. */
  send(chunk: string): void;
  setRawMode(mode: boolean): FakeInput;
}

/**
 * Builds the stdin a prompt reads.
 *
 * @param opts - Whether it is a terminal.
 * @returns The input.
 */
export function createInput(opts: { isTTY?: boolean } = {}): FakeInput {
  const input = new PassThrough() as FakeInput;

  input.isTTY = opts.isTTY ?? true;
  input.rawMode = false;
  // where a router over this stream says it holds a key, which `settleKeys()` asks:
  // `createTestTerminal()` does the same for the stream it builds
  (input as unknown as Record<symbol, unknown>)[HELD_KEYS] = new Set();

  input.setRawMode = (mode: boolean): FakeInput => {
    input.rawMode = mode;
    return input;
  };

  input.send = (chunk: string): void => {
    input.write(chunk);
  };

  return input;
}

export interface Harness {
  ansi: Ansi;
  region: LiveRegion;
  stdin: FakeInput;
  stdout: FakeStream;
  terminal: Terminal;
}

/**
 * A terminal, a region, and a recording stream, wired together.
 *
 * @param opts - The size, and whether either end is a terminal.
 * @returns The harness.
 */
export function setup(
  opts: { columns?: number; inputTTY?: boolean; isTTY?: boolean } = {}
): Harness {
  const stdout = createStream(opts);
  const stdin = createInput({ isTTY: opts.inputTTY ?? opts.isTTY ?? true });
  const proc = {
    listenerCount: (): number => 0,
    on: (): void => {},
    removeListener: (): void => {},
  };

  const terminal = createTerminal({
    env: {},
    isTTY: opts.isTTY ?? true,
    proc,
    // the fake stream stands in for both, so that the guard a terminal puts on
    // its streams lands here rather than on the process's own stderr -- a
    // listener per terminal, and a suite builds a great many of them
    stderr: stdout as unknown as OutputStream,
    stdin: stdin as unknown as InputStream,
    stdout: stdout as unknown as OutputStream,
  });

  return {
    // level 0, so what a test reads is the text rather than the styling. The
    // styling has tests of its own
    ansi: createAnsi({ level: 0 }),
    region: createLiveRegion({ terminal }),
    stdin,
    stdout,
    terminal,
  };
}

/** Whether an array is a directory's entries, `{ dir, name }` and nothing else. */
function isEntryList(list: unknown): boolean {
  return (
    Array.isArray(list) &&
    list.length > 0 &&
    list.every(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        'dir' in entry &&
        'name' in entry &&
        Object.keys(entry).length === 2
    )
  );
}

/**
 * Counts how many times a directory's entries are sorted, which is once per
 * `candidatesOf()` that found anything: its last step is a `toSorted()`, and
 * nothing else in the library sorts `{ dir, name }` pairs (SIG-364).
 *
 * Counted from the outside, on `Array.prototype`, because `candidatesOf()` is
 * called from inside its own module and a spy on the export would see none of
 * it. An empty list is not counted, since there is no telling it apart.
 *
 * @returns How many so far, and a way to stop counting.
 */
export function countEntrySorts(): { count(): number; restore(): void } {
  const sorts = vi.spyOn(Array.prototype, 'toSorted');
  return {
    count: () => sorts.mock.contexts.filter(isEntryList).length,
    restore: () => sorts.mockRestore(),
  };
}

/**
 * Lets pending promises settle, so a prompt can act on what was sent.
 *
 * @param times - How many turns of the microtask queue.
 * @returns Settled.
 */
export async function tick(times = 2): Promise<void> {
  // `setImmediate` and not a chain of resolved promises: a real stream delivers
  // `data` on the macrotask queue, so draining microtasks alone would look at
  // the prompt before it had seen the keys
  for (let i = 0; i < times; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Waits until an assertion holds, rather than for a length of time: see `../until.ts`. */
export { until } from '../until.js';

/**
 * Waits for a prompt to have dealt with what it was sent: its output still, and
 * no directory read it is waiting on still out.
 *
 * Still output alone was the rule, in two copies, and it is a guess about a read
 * it cannot see. Four rounds of 5ms with nothing written passed while a `readdir`
 * of a hundred entries was still out, so on a loaded runner a test asserted
 * before the Tab it typed had been answered -- `[ 'File' ]` where the completion
 * and the question belonged (SIG-303). The read is the one thing the output
 * cannot report, so a file that mocks `readdir` with `counted()` from
 * `./reads.ts` is waited for until every read has landed; one that does not
 * costs nothing, since its count never leaves zero.
 *
 * Bounded in wall time rather than in rounds, so a read that never lands is an
 * assertion failing over what was on screen rather than a test that hangs.
 *
 * @param ui - The harness.
 * @returns Once the output has stopped moving and nothing is being read.
 */
export async function settleOutput(ui: ScreenHarness): Promise<void> {
  const deadline = Date.now() + 5000;
  let seen = ui.output;
  for (let still = 0; still < 4 && Date.now() < deadline;) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    still = ui.output === seen && reading.count === 0 ? still + 1 : 0;
    seen = ui.output;
  }
}

export interface ScreenHarness {
  ansi: Ansi;
  /** The last row a frame was drawn on, trailing spaces trimmed. */
  readonly frame: string;
  /** Everything the main buffer has held, trailing blank lines dropped. */
  readonly log: string[];
  /** Everything written, sequences and all, for the few claims that are bytes. */
  readonly output: string;
  screen: Screen;
  stdin: FakeInput;
  terminal: Terminal;
  /** The raw chunks, so a test can ask about only what a frame changed. */
  written: string[];
}

/**
 * A terminal over a screen model, which is what a component test reads.
 *
 * The string harness above records what was *written*, and that stopped being
 * the question the moment components started drawing through a canvas: a frame
 * is a diff against the frame before it, so the last write is a handful of
 * changed cells rather than a picture of anything. Replaying the bytes against a
 * screen asks the question a test means -- after these frames, what is the user
 * looking at.
 *
 * @param opts - The size, and whether either end is a terminal.
 * @returns The harness.
 */
export function screenSetup(
  opts: { columns?: number; inputTTY?: boolean; isTTY?: boolean; rows?: number } = {}
): ScreenHarness {
  const screen = new Screen(opts.columns ?? 40, opts.rows ?? 8);
  const stream = screenStream(screen);
  const written: string[] = [];
  const paint = stream.write.bind(stream);
  stream.write = (chunk: string): boolean => {
    written.push(chunk);
    return paint(chunk);
  };
  const stdin = createInput({ isTTY: opts.inputTTY ?? opts.isTTY ?? true });
  const proc = {
    listenerCount: (): number => 0,
    on: (): void => {},
    removeListener: (): void => {},
  };

  const terminal = createTerminal({
    env: {},
    isTTY: opts.isTTY ?? true,
    proc,
    stderr: stream as unknown as OutputStream,
    stdin: stdin as unknown as InputStream,
    stdout: stream as unknown as OutputStream,
  });

  return {
    ansi: createAnsi({ level: 0 }),

    get frame(): string {
      return trimmed(screen.log).at(-1) ?? '';
    },

    get log(): string[] {
      return trimmed(screen.log);
    },

    get output(): string {
      return written.join('');
    },

    screen,
    stdin,
    terminal,
    written,
  };
}

/** The log with the blank rows below the last written one dropped. */
function trimmed(log: string[]): string[] {
  const lines = [...log];
  while (lines.length > 0 && lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}

/**
 * Whether an argument is an options object that takes an `AbortSignal`.
 *
 * The value's type is asked as well as the key, because `resolveEditor()` takes
 * a `Record<string, string | undefined>` and `'signal'` is a key of that too.
 */
type TakesSignal<P> = P extends object
  ? 'signal' extends keyof P
    ? [AbortSignal] extends [P['signal' & keyof P]]
      ? true
      : never
    : never
  : never;

/**
 * The barrel, and the two prompt engines.
 *
 * `runPrompt()` and `runLinePrompt()` are what every prompt is written on and are not on the
 * barrel -- an app calls a prompt rather than the engine under it (SIG-1266) -- but they are
 * prompts all the same, answer with a promise and take a signal, and the two tables built on
 * `PromptName` ask them directly as well, so they are put back here for the tables to read.
 */
export type Components = typeof Barrel & {
  runLinePrompt: typeof runLinePrompt;
  runPrompt: typeof runPrompt;
};

/**
 * Every export of `@ttylabs/sigil/components` that is a prompt, worked out from
 * the barrel rather than written down: a function that answers with a promise
 * and takes an `AbortSignal` in its options.
 *
 * Derived, so that the list is the one thing nobody can forget to update. A
 * prompt is in this union the moment it is exported, and a table keyed by it --
 * `prompt-signal.test.ts`'s, `prompt-answer.test.ts`'s -- fails the type-check
 * until it has a row there or a reason in its `EXEMPT`. Everything
 * else the barrel exports -- an element, a view, a helper, a type -- answers
 * with no promise or takes no signal, so it is out of the union without anybody
 * having to say so. The guard is `tsc` rather than the runner: `pnpm check`
 * covers `./test`, and a runtime cannot see a type.
 */
export type PromptName = {
  [K in keyof Components]: Components[K] extends (...args: infer A) => Promise<unknown>
    ? [TakesSignal<NonNullable<A[number]>>] extends [never]
      ? never
      : K
    : never;
}[keyof Components];
