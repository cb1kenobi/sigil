/**
 * A program running under a pty, with its screen kept by an emulator: what
 * `sigil mcp` hands an agent a name for, and keeps alive between its calls
 * (SIG-1268).
 *
 * `@ttylabs/pty` is loaded on the first `start()` rather than at import, so
 * `sigil mcp` answers `initialize` and lists its tools on a machine whose
 * native addon is missing, and a call that needs it says what to do. It is a
 * dependency of this package all the same -- see "`sigil mcp`" in
 * `packages/cli/AGENTS.md` for why it is not optional.
 */

import type { EmulatorPty } from '@ttylabs/pty';
import { parseKeys } from '@ttylabs/sigil/input';
import { createEmulator, type Emulator, encodeKey, encodePaste } from '@ttylabs/sigil/vt';

/** How a program ended. */
export interface Exit {
  /** Its exit code, or `null` when a signal ended it. */
  readonly code: number | null;
  /** The signal that ended it, or `null`. */
  readonly signal: string | null;
  /**
   * Present, and `true`, when the pty could not be sure it delivered everything the
   * program wrote (SIG-1321): on macOS, a program that ended before its terminal was read
   * may have lost some or all of its output. Absent is not a promise. See `PtyExit`.
   */
  readonly outputMayBeIncomplete?: true;
}

/** What `Session.start()` takes. */
export interface StartOptions {
  readonly args?: readonly string[];
  readonly cols?: number;
  readonly command: string;
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly rows?: number;
}

/** Why a wait ended. */
export type WaitReason = 'exit' | 'idle' | 'text' | 'timeout';

/** What a wait is for: any one of them ends it. */
export interface WaitOptions {
  /** Output has been quiet for this long, in milliseconds. */
  readonly idleMs?: number;
  /** Ends the wait early, as a timeout: a cancelled call, a client that has gone. */
  readonly signal?: AbortSignal;
  /** This text is on the screen. */
  readonly text?: string;
  /** Give up after this long, in milliseconds. */
  readonly timeoutMs: number;
}

/** The size an agent asks for is held to what a screen can be, which is the emulator's own limit. */
const MAX_SIZE = 1000;

/**
 * How long the output has to be quiet after the text a wait was for appears, so the
 * frame it was in has finished arriving.
 */
const TEXT_SETTLE_MS = 50;

/** How long after a program ended its process group is still swept for what it left. */
const SWEEP_WINDOW_MS = 60_000;

/** How long `stop()` waits for the hangup before it kills what is left. */
const GRACE_MS = 1500;

/**
 * How long `start()` waits for Windows to name the program's pid, which comes
 * once the program has started rather than with `spawn()`.
 */
const PID_WAIT_MS = 5000;

/**
 * A size, read as the whole number it has to be.
 *
 * @param value - What was asked for.
 * @param fallback - What to use when nothing was, or `undefined` where the size is
 *   required: a client does not always enforce a schema's `required`, and a
 *   missing size read as a fallback of 0 resized the terminal to nothing.
 * @param name - Which dimension, for the message.
 * @returns The size.
 * @throws Where it is not a whole number from 1 to 1000, or is required and missing.
 */
export function sizeOf(value: unknown, fallback: number | undefined, name: string): number {
  if (value === undefined && fallback !== undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_SIZE) {
    throw new RangeError(`Expected ${name} to be a whole number from 1 to ${MAX_SIZE}`);
  }
  return value;
}

/** One program under a pty, and what it has drawn. */
export class Session {
  /** What the agent calls it by. */
  readonly id: string;
  /** The screen. */
  readonly emulator: Emulator;
  /** The program, as the tool that started it was told it. */
  readonly command: string;
  /** Set once the program has ended. */
  exit: Exit | undefined;
  /** When the screen last changed, which is what idleness is measured from. */
  lastChange: number = Date.now();

  /**
   * Whether there is anything for quiet to be measured from: the program has drawn,
   * or a key was sent to it. A program that has not written a byte yet is not idle,
   * it is starting, and a wait that called it idle returned a blank screen.
   *
   * Drawn means a cell that is not blank, and not merely a change. ConPTY writes a
   * preamble of its own before the program has written anything -- it clears the
   * screen, homes the cursor and sets the title -- and the emulator reports that as
   * a change, so on Windows a wait took it for the program and called a screen
   * quiet that was still starting.
   */
  #started = false;
  #exitedAt = 0;

  readonly #child: EmulatorPty;
  readonly #listeners = new Set<() => void>();

  private constructor(id: string, command: string, emulator: Emulator, child: EmulatorPty) {
    this.id = id;
    this.command = command;
    this.emulator = emulator;
    this.#child = child;
    emulator.on('change', () => {
      // asked only until it is true, so a program that redraws pays for it once
      this.#started ||= emulator.text().some((line) => line.trim() !== '');
      this.lastChange = Date.now();
      this.#notify();
    });
    void child.exited.then((exit) => {
      this.#exitedAt = Date.now();
      this.exit = {
        code: exit.code,
        signal: exit.signal,
        ...(exit.outputMayBeIncomplete === true ? { outputMayBeIncomplete: true } : {}),
      };
      this.#notify();
    });
  }

  /**
   * Starts a program.
   *
   * @param id - The name the agent will use.
   * @param opts - What to run, where, and at what size.
   * @returns The session.
   * @throws Where the program cannot start -- not found, not a directory -- with
   *   Node's own error for it, and where `@ttylabs/pty` cannot be loaded.
   */
  static async start(id: string, opts: StartOptions): Promise<Session> {
    const { spawnInEmulator } = await import('@ttylabs/pty');
    const emulator = createEmulator({
      cols: sizeOf(opts.cols, 80, 'cols'),
      rows: sizeOf(opts.rows, 24, 'rows'),
    });
    const child = spawnInEmulator(emulator, opts.command, opts.args ?? [], {
      cwd: opts.cwd,
      env: opts.env ? { ...opts.env } : undefined,
    });
    const session = new Session(id, opts.command, emulator, child);
    await session.#named();
    return session;
  }

  /**
   * Waits for the program's pid where it is not known yet. node-pty on Windows
   * learns it once the child has started, after `spawn()` has returned, so
   * `app_start` answered `pid 0` there -- and 0 is not a pid to an agent that
   * signals it, but its own process group. Nothing waits anywhere else, where
   * the pid is the spawn's. Ends at the exit as well, and at a bound, after
   * which the answer says the pid is not known rather than naming 0.
   */
  async #named(): Promise<void> {
    const until = Date.now() + PID_WAIT_MS;
    while (this.pid === 0 && this.exit === undefined && Date.now() < until) {
      await new Promise((settle) => setTimeout(settle, 10));
    }
  }

  /** The program's process id. */
  get pid(): number {
    return this.#child.pty.pid;
  }

  #notify(): void {
    for (const listener of this.#listeners) {
      listener();
    }
  }

  /**
   * Presses keys, in the spelling a key binding is written in: `ctrl+c`,
   * `down`, `g g`, `enter`.
   *
   * The same grammar `parseKeys()` reads for an app's own bindings, and the
   * bytes are what a terminal would send for each, given the modes the program
   * has asked for -- application cursor keys, the Kitty keyboard protocol --
   * which is `encodeKey()`'s, the function the terminal element uses.
   *
   * @param spec - The keys, separated by spaces.
   * @throws {KeySpecError} Where the spec is not a key.
   */
  press(spec: string): void {
    // read first: a spec that is refused sent nothing, and is not a key pressed
    const patterns = parseKeys(spec);
    this.#started = true;
    this.lastChange = Date.now();
    for (const pattern of patterns) {
      this.#child.write(encodeKey({ ...pattern, sequence: '' }, this.emulator.modes));
    }
  }

  /**
   * Types text, character by character as a keyboard does, or as a paste where
   * the program has asked for bracketed ones.
   *
   * @param text - What to type. A line break is the Return key.
   * @param paste - Send it as one paste rather than as keys.
   */
  type(text: string, paste = false): void {
    this.#started = true;
    this.lastChange = Date.now();
    if (paste) {
      this.#child.write(encodePaste(text, this.emulator.modes));
      return;
    }
    this.#child.write(text.replaceAll(/\r\n|\n/g, '\r'));
  }

  /**
   * Gives the terminal a new size, which the program is told of by `SIGWINCH`.
   *
   * @param cols - The width in cells.
   * @param rows - The height in cells.
   */
  resize(cols: number, rows: number): void {
    // the emulator reports a resize as a change, which is not the program drawing
    const started = this.#started;
    this.emulator.resize(cols, rows);
    this.#started = started;
    this.#child.resize(cols, rows);
  }

  /**
   * Waits for the screen to show something, to go quiet, or for the program to
   * end -- whichever comes first.
   *
   * Text is asked first, so a program that printed what was waited for and
   * exited reports the text.
   *
   * @param opts - What to wait for, and how long.
   * @returns Why it ended, and how long it took.
   */
  wait(opts: WaitOptions): Promise<{ readonly reason: WaitReason; readonly waitedMs: number }> {
    const started = Date.now();
    return new Promise((resolve) => {
      let idle: NodeJS.Timeout | undefined;
      const finish = (reason: WaitReason): void => {
        clearTimeout(idle);
        clearTimeout(deadline);
        this.#listeners.delete(check);
        opts.signal?.removeEventListener('abort', onAbort);
        resolve({ reason, waitedMs: Date.now() - started });
      };
      // quiet is measured from the last change, so every change moves it
      const arm = (reason: WaitReason, quietMs: number): void => {
        clearTimeout(idle);
        idle = setTimeout(
          () => finish(reason),
          Math.max(0, this.lastChange + quietMs - Date.now())
        );
      };
      const check = (): void => {
        if (opts.text !== undefined && this.emulator.text().join('\n').includes(opts.text)) {
          // a frame arrives in pieces, and the text can be in the first of them:
          // what was waited for is on the screen, and the rest of the frame is
          // not yet, until the output has been quiet for a moment
          arm('text', TEXT_SETTLE_MS);
        } else if (this.exit !== undefined) {
          finish('exit');
        } else if (opts.idleMs !== undefined && this.#started) {
          arm('idle', opts.idleMs);
        } else {
          clearTimeout(idle);
        }
      };
      const onAbort = (): void => finish('timeout');
      // the text on the screen at the deadline is the text found: a program that
      // redraws every few milliseconds never gives the quiet the settle asks for
      const deadline = setTimeout(
        () =>
          finish(
            opts.text !== undefined && this.emulator.text().join('\n').includes(opts.text)
              ? 'text'
              : 'timeout'
          ),
        opts.timeoutMs
      );
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      this.#listeners.add(check);
      check();
    });
  }

  /**
   * Ends the program: a hangup, which is what closing its terminal sends, and
   * a kill for what has not gone within the grace.
   *
   * @param force - Kill at once.
   * @returns How it ended.
   */
  async stop(force = false): Promise<Exit> {
    if (this.exit === undefined) {
      if (force) {
        this.kill();
      } else {
        this.#child.kill();
        const timer = setTimeout(() => this.kill(), GRACE_MS);
        await this.#child.exited;
        clearTimeout(timer);
      }
      await this.#child.exited;
    }
    // a program that ended on the hangup may have left what it started, and what
    // it started may ignore the hangup: the group is still the one to ask
    this.#sweep();
    return this.exit!;
  }

  /**
   * Kills the program and whatever it started in its process group, now. Safe
   * to call from an `exit` listener: it waits for nothing.
   */
  kill(): void {
    if (this.exit !== undefined) {
      this.#sweep();
      return;
    }
    // the pty's own `kill()` is a signal to the child alone, and a program that
    // started others -- `npm start` -- would leave them. The child leads its
    // session and so its group, which is the one thing a negative pid names
    this.#signalGroup();
    // on Windows there are no signals and node-pty refuses one: @ttylabs/pty drops it there
    // and ends what is on the console, which `drive.test.ts` asks of a forced stop
    this.#child.pty.kill('SIGKILL');
  }

  /**
   * Kills what is left in the group of a program that has ended. A group's id
   * is its leader's pid and cannot be given to another while the group has
   * members, but an empty one can: so this is asked only for a minute after the
   * program ended, which is when a stop wants it, and not of a session that
   * ended an hour ago and was never stopped.
   */
  #sweep(): void {
    if (Date.now() - this.#exitedAt < SWEEP_WINDOW_MS) {
      this.#signalGroup();
    }
  }

  #signalGroup(): void {
    if (process.platform !== 'win32') {
      try {
        process.kill(-this.pid, 'SIGKILL');
      } catch {
        // nothing in the group, or never a group of its own
      }
    }
  }
}
