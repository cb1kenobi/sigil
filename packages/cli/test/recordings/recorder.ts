import { type CastEvent, POSTER, writeCast } from './cast.ts';
import { type App, type AppOptions, runApp } from '@ttylabs/sigil/app';
import type { Element } from '@ttylabs/sigil/element';
import { createTestTerminal, KEYS, tick, type TestTerminal } from '@ttylabs/sigil/testing';
import { vi } from 'vitest';

/**
 * Records a scripted session of an app as an asciicast.
 *
 * Everything the app writes to its terminal goes in, in order, so a recording is
 * what a terminal would have been sent and not a picture of it: the colour is
 * the app's own, and `asciinema-player` replays it the way a terminal would.
 * `createTestTerminal()` is the terminal, and its `Screen` is what a script asks
 * "is this on screen" of, so a script that no longer does what it says fails
 * loudly instead of recording a screen nobody meant to show.
 *
 * ## The clock is virtual, which is what makes the file the same every time
 *
 * A recording's times are not measured. The timer functions and `Date` are the
 * fake ones, started at a fixed instant, and the recorder is the only thing that
 * moves them: a key costs `KEY_MS`, a typed character `TYPE_MS`, and a pause is
 * the length the script says. The app's own frame timer, its toasts, its live
 * data and its animations run on that clock, so they draw as they would on a
 * real one -- about thirty frames a second -- and at the same virtual times on
 * every run. `setImmediate` stays real, because it is what a test waits on for
 * what a key caused, and so does everything that reads the disk.
 *
 * An app that talks to something slower than a tick -- `git`, a directory walk --
 * is waited on in real time **with the virtual clock held**, through `waitsFor()`.
 * Held, so that no frame is drawn while the answer is on its way: an intermediate
 * frame that a slow machine drew and a fast one did not would be a different
 * recording. An app that loads something as it starts says when it has, with
 * `App.ready()`, and a script that sets `waitsForReady` is waited on the same way.
 */

/** The terminal a recording is made on, which is also what the website's player is given. */
export interface Size {
  readonly columns: number;
  readonly rows: number;
}

/** What a recorder is made with. */
export interface RecorderOptions extends Size {
  /** How many colours the terminal has: 1 is sixteen, 2 is 256 and 3 is truecolor. */
  readonly colorLevel?: 1 | 2 | 3;
  /** The environment the terminal and the app read, in place of the process's. */
  readonly env?: Record<string, string | undefined>;
  readonly title: string;
}

/** A key's cost in virtual milliseconds: the time between a press and its frame being seen. */
export const KEY_MS = 140;

/** A character typed into a field, in virtual milliseconds. */
export const TYPE_MS = 65;

/** How often the recorder looks for output while the clock moves: under a frame, so none is late. */
const SLICE_MS = 16;

/**
 * 9:41 on the day the gallery was written, in UTC. Not read from anywhere, and
 * the same instant `website/scripts/lib/run-example.mjs` starts its clock at, so
 * a screen that shows the time shows the same one in both.
 */
export const EPOCH: number = Date.UTC(2026, 10, 4, 9, 41, 0);

/** The real timers, taken before the clock is faked: the one wait a script may make in real time. */
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

/** How long a script waits in real time for an app to say it is ready, before it is called broken. */
const READY_TIMEOUT_MS = 20_000;

/**
 * The environment a recording runs in, which is not the machine's.
 *
 * `createTestTerminal({ env })` pins what the terminal detects from, and an app
 * reads more than that: a component asks `unicodeSupported()` with the process's
 * own environment and platform, so on Windows with no `TERM` every border was
 * drawn in ASCII, and `COLORFGBG` on a light terminal chose the light scheme.
 * Every variable is dropped but the few a child process needs to be found and to
 * make a temp directory, and `TERM` is the one a terminal that draws Unicode
 * has -- which is also what makes Windows answer yes.
 */
const KEPT_VARIABLES = new Set([
  'COMSPEC',
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'WINDIR',
]);

function pinEnvironment(): void {
  for (const name of Object.keys(process.env)) {
    if (!KEPT_VARIABLES.has(name.toUpperCase())) {
      vi.stubEnv(name, undefined);
    }
  }
  vi.stubEnv('TERM', 'xterm-256color');
}

/** The clock's functions that a recording moves. `setImmediate` is left real, deliberately. */
const FAKED = [
  'clearInterval',
  'clearTimeout',
  'Date',
  'performance',
  'setInterval',
  'setTimeout',
] as const;

export class Recorder {
  readonly #events: CastEvent[] = [];
  /** How much of the terminal's output is already an event. */
  #read = 0;
  /** Virtual milliseconds since the start. */
  #at = 0;
  #app: App | undefined;
  /** Puts away what the script started: the app, or an inline session. */
  #end: (() => Promise<void>) | undefined;
  #stopped = false;
  /**
   * Waits, in real time and with the virtual clock held, until what the app asked
   * of something slower than a tick has been answered. Set by a script whose app
   * talks to `git` or to the disk, and called before every slice of virtual time,
   * so that the frame which shows an answer is drawn once, on the clock, and not
   * once for each stage a slow machine happened to reach it in.
   */
  idle: (() => Promise<void>) | undefined;
  /** Whether `start()` waits for the app's `ready()`, in real time and with the virtual clock held. */
  waitsForReady = false;
  readonly term: TestTerminal;
  readonly title: string;
  readonly size: Size;

  constructor(opts: RecorderOptions) {
    this.title = opts.title;
    this.size = { columns: opts.columns, rows: opts.rows };
    this.term = createTestTerminal({
      colorLevel: opts.colorLevel ?? 3,
      columns: opts.columns,
      env: opts.env ?? {},
      rows: opts.rows,
    });
  }

  /** The running app. */
  get app(): App {
    if (this.#app === undefined) {
      throw new Error('start() the app before using it');
    }
    return this.#app;
  }

  /** The virtual time, in milliseconds. */
  get now(): number {
    return this.#at;
  }

  /** The screen, a row a line, trailing spaces gone. */
  screen(): string {
    return this.term.viewport.join('\n');
  }

  /**
   * Starts the app on this terminal, as an entry's `runApp()` does.
   *
   * @param root - The root component.
   * @param opts - What the entry passes: its sheets, `settings`, and the rest.
   */
  async start(
    root: () => Element,
    opts: Omit<AppOptions, 'detect' | 'terminal'> = {}
  ): Promise<App> {
    const app = runApp(root, { ...opts, detect: false, terminal: this.term.terminal });
    this.#app = app;
    this.#end = async () => {
      app.exit(0);
      await app.exited;
    };
    await this.#boot();
    return app;
  }

  /**
   * Starts something that draws inline rather than taking the screen -- a REPL --
   * on this terminal.
   *
   * @param begin - Starts it on the terminal it is handed, and returns a function
   * that puts it away, which is called after the recording has stopped.
   */
  async startInline(
    begin: (terminal: TestTerminal['terminal']) => () => Promise<void>
  ): Promise<void> {
    this.#end = begin(this.term.terminal);
    await this.#boot();
  }

  /** Puts away what the script started. Not recorded: call it after `stop()`. */
  async end(): Promise<void> {
    if (this.#end === undefined) {
      throw new Error('start() the app before using it');
    }
    await this.#end();
  }

  /** What `waitsForReady` asks for, then the first slice of time. */
  async #boot(): Promise<void> {
    if (this.waitsForReady) {
      await this.#ready();
    }
    await this.advance(100);
  }

  /**
   * Waits for the app to call `ready()`, in real time, without moving the clock.
   *
   * The first frame is drawn at once and the load lands whenever the disk says, so
   * a recording is only the same file if it has landed before the first slice of
   * virtual time -- and the app is asked, which a timer cannot do. Nothing here
   * touches the virtual clock, so no frame is drawn while the answer is on its way.
   * An app that ended first answers `false`, and a script that said it waits for
   * one that never calls it is a script that is wrong: it fails with the screen
   * rather than waiting for ever.
   */
  async #ready(): Promise<void> {
    if (this.#app === undefined) {
      throw new Error(
        `${this.title}: waitsForReady needs start(): an inline session has no App to ask`
      );
    }
    let timer: ReturnType<typeof realSetTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = realSetTimeout(() => resolve('late'), READY_TIMEOUT_MS);
    });
    try {
      const answer = await Promise.race([this.app.whenReady, late]);
      if (answer === 'late') {
        throw new Error(
          `${this.title}: the app did not call ready() within 20 s\n${this.screen()}`
        );
      }
      if (!answer) {
        throw new Error(`${this.title}: the app ended before it called ready()\n${this.screen()}`);
      }
    } finally {
      realClearTimeout(timer);
    }
  }

  /** Moves the virtual clock on by `ms`, writing an event for each slice that drew something. */
  async advance(ms: number): Promise<void> {
    for (let left = ms; left > 0;) {
      const slice = Math.min(SLICE_MS, left);
      await this.idle?.();
      await vi.advanceTimersByTimeAsync(slice);
      // what the slice's timers started, and what they resolved
      await tick(1);
      this.#at += slice;
      left -= slice;
      this.#flush();
    }
  }

  /**
   * Marks the screen as it is now as the recording's poster: the frame the
   * website shows before it plays, which is the one the script says is worth
   * stopping on. Written into the recording as a marker, so a script that is
   * re-recorded with different timing moves it along with the screen it marks
   * and not to whatever second happened to be written down.
   */
  poster(): void {
    if (this.#stopped) {
      throw new Error(`${this.title}: poster() was called after stop()`);
    }
    if (this.#events.some((event) => event.kind === 'm')) {
      throw new Error(`${this.title}: poster() was called twice`);
    }
    // the output up to now is an event already, so the marker follows the screen it marks
    this.#flush();
    this.#events.push({ at: this.#at, kind: 'm', text: POSTER });
  }

  /** Lets the screen sit, which is what a reader needs to read it. */
  hold(ms: number): Promise<void> {
    return this.advance(ms);
  }

  /** Presses each key, with `KEY_MS` after it. */
  async press(...keys: string[]): Promise<void> {
    for (const key of keys) {
      await this.term.press(key);
      await this.advance(KEY_MS);
    }
  }

  /** Types `text` a character at a time. */
  async type(text: string): Promise<void> {
    for (const char of text) {
      await this.term.press(char);
      await this.advance(TYPE_MS);
    }
  }

  /** Presses a lone Escape, which the router holds until nothing follows it. */
  async escape(): Promise<void> {
    await this.term.press(KEYS.escape);
    await this.advance(120 + KEY_MS);
  }

  /**
   * Makes `idle` wait until `busy()` has been false for several turns running.
   *
   * Several, because an answer that lands queues the next question within a turn,
   * and one quiet turn is a gap between the two. It waits on real turns of the
   * event loop and never moves the virtual clock, so no frame is drawn while it
   * waits.
   *
   * @param busy - Whether something the app asked of the outside is still out.
   * @param what - What the app is waiting for, for the failure.
   */
  waitsFor(busy: () => boolean, what: string): void {
    this.idle = async () => {
      const started = process.hrtime.bigint();
      for (let quiet = 0; quiet < 4;) {
        if (process.hrtime.bigint() - started > 20_000_000_000n) {
          throw new Error(`${this.title}: ${what} still running after 20 s\n${this.screen()}`);
        }
        quiet = busy() ? 0 : quiet + 1;
        await tick(1);
      }
    };
  }

  /**
   * Makes `idle` wait until no file system request is outstanding.
   *
   * For an app that reads the disk through `node:fs/promises` and has nothing to
   * be asked whether it has finished -- a directory tree reads a branch when it is
   * opened, and its answer lands in real time on a thread pool the virtual clock
   * knows nothing of. Without it a slow disk is a script that has run a second of
   * virtual time before the first listing arrived, and the key it presses next is
   * pressed on a tree with nothing in it. The node process is asked rather than
   * the app: `process.getActiveResourcesInfo()` names a request while the thread
   * pool has it and until its promise has settled, which is what an app that is
   * not instrumented has to be asked.
   *
   * Not for a script that is also waiting on something else: it replaces `idle`,
   * as `waitsFor()` does.
   */
  waitsForDisk(): void {
    this.waitsFor(
      () => process.getActiveResourcesInfo().some((resource) => resource.startsWith('FSReq')),
      'a file system read'
    );
  }

  /** Fails, with the screen, unless `text` is on it. A script that stopped doing what it says. */
  expect(text: string | RegExp): void {
    const screen = this.screen();
    const found = typeof text === 'string' ? screen.includes(text) : text.test(screen);
    if (!found) {
      throw new Error(
        `${this.title}: expected ${String(text)} on screen at ${this.#at} ms\n${screen}`
      );
    }
  }

  /** Fails, with the screen, if `text` is on it. */
  expectNot(text: string | RegExp): void {
    const screen = this.screen();
    const found = typeof text === 'string' ? screen.includes(text) : text.test(screen);
    if (found) {
      throw new Error(
        `${this.title}: did not expect ${String(text)} on screen at ${this.#at} ms\n${screen}`
      );
    }
  }

  /** What the terminal was sent since the last event, as one. */
  #flush(): void {
    if (this.#stopped) {
      return;
    }
    const output = this.term.output;
    if (output.length > this.#read) {
      this.#events.push({ at: this.#at, text: output.slice(this.#read) });
      this.#read = output.length;
    }
  }

  /** Ends the recording: whatever happens to the app after this is not in it. */
  stop(): void {
    this.#flush();
    // a recording ends at its last event, so the time the screen was left up for
    // is an event that writes nothing, or the player would cut it off -- and a
    // marker is not one, since it says nothing of what the screen holds
    if ((this.#events.findLast((event) => event.kind !== 'm')?.at ?? 0) < this.#at) {
      this.#events.push({ at: this.#at, text: '' });
    }
    this.#stopped = true;
  }

  /** The cast, as it is now. */
  cast(): string {
    return writeCast({ ...this.size, title: this.title }, this.#events);
  }
}

/** A clock over the timers a recording moves, for an app that is handed one. */
export const clock = {
  every(ms: number, fn: () => void): () => void {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  },
};

/** One scripted session. */
export interface Script {
  /** The example's directory name, which is also the recording's. */
  readonly name: string;
  /** What the website's page calls it. */
  readonly title: string;
  /** What the script does. The app is quit afterwards, and what that draws is not recorded. */
  run(rec: Recorder): Promise<void>;
  readonly columns: number;
  readonly rows: number;
  /**
   * Whether the script is run once and thrown away first.
   *
   * For an app that loads something with a dynamic `import()` as it starts: the
   * first time takes as long as the disk takes, and a recording that depends on
   * whether the first frame came before or after it is not the same file twice.
   * Run again, the module is already there and resolves in the same turn every
   * time.
   */
  readonly warm?: boolean;
  /**
   * Whether the recording starts once the app has called `ready()`, waited for in
   * real time with the virtual clock held.
   *
   * For an app that loads something as it starts: the first frame is drawn at once
   * and the load lands in real time, and a recording is only the same file if it
   * has landed before the first slice of virtual time. The app says when, so this
   * is a guarantee where a number of milliseconds was a bound. Only for `start()`:
   * an inline session has no `App` to ask.
   */
  readonly waitsForReady?: boolean;
  /** How many colours the terminal has: 1 is sixteen, 2 is 256 and 3 is truecolor. Truecolor unless said. */
  readonly colorLevel?: 1 | 2 | 3;
  /** Whether it draws inline, in the scrollback, rather than on the alternate screen: the REPL. */
  readonly inline?: boolean;
  /** Variables the app reads, in place of the process's. */
  readonly env?: Record<string, string | undefined>;
}

/** Runs a script once on a clock of its own and returns the cast. */
async function once(script: Script): Promise<string> {
  const rec = new Recorder({
    colorLevel: script.colorLevel,
    columns: script.columns,
    env: script.env,
    rows: script.rows,
    title: script.title,
  });
  rec.waitsForReady = script.waitsForReady ?? false;
  pinEnvironment();
  vi.useFakeTimers({ now: EPOCH, toFake: [...FAKED] });
  try {
    await script.run(rec);
    rec.stop();
    // not recorded: the app is put away so that nothing it started outlives the recording
    await rec.end();
    return rec.cast();
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
}

/**
 * Records a script and returns the cast.
 *
 * @param script - The session.
 * @returns The file's text.
 */
export async function record(script: Script): Promise<string> {
  if (script.warm) {
    await once(script);
  }
  return once(script);
}
