/**
 * A terminal both sides draw on: one output stream that claims to be a TTY and
 * counts what it is given, and one input stream a script types into.
 *
 * It is the same stream for every contender, and it does the least that is
 * honest. `@ttylabs/sigil/testing` has a `Screen` that replays frames into a
 * model of the screen, and that is the right thing to *read* a result with -- the
 * correctness tests do, for both sides -- but a timed run through it would put
 * the cost of the model into every contender's number and make the bytes harder
 * to count. So a timed run writes to a sink, and a check replays the chunks the
 * same stream kept.
 *
 * The methods ora, cli-progress and `readline` call on a real `tty.WriteStream`
 * (`cursorTo`, `moveCursor`, `clearLine`, `clearScreenDown`) write the escape
 * sequence that a real one writes, through `node:readline`, which is what
 * `tty.WriteStream` does too.
 */
import { createTerminal } from '@ttylabs/sigil/terminal';
import { clearLine, clearScreenDown, cursorTo, moveCursor } from 'node:readline';
import { PassThrough, Writable } from 'node:stream';

/**
 * Lets the event loop run, once, the way a keystroke arriving from a real
 * terminal does: after whatever was listening has had its turn.
 *
 * @returns {Promise<void>}
 */
export function turn() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Where output goes. It writes nowhere and counts everything.
 */
export class FakeOutput extends Writable {
  /**
   * @param {object} [options]
   * @param {boolean} [options.isTTY] - Whether it claims to be a terminal. Default true.
   * @param {number} [options.columns] - Default 80.
   * @param {number} [options.rows] - Default 24.
   * @param {boolean} [options.retain] - Keep every chunk, for a check to replay.
   *   A timed run does not, so that keeping them is not part of the time.
   */
  constructor({ isTTY = true, columns = 80, rows = 24, retain = false } = {}) {
    super({ decodeStrings: false });
    this.isTTY = isTTY;
    if (isTTY) {
      this.columns = columns;
      this.rows = rows;
    }
    /** Bytes written, as UTF-8. */
    this.bytes = 0;
    /** Calls to `write()`. */
    this.writes = 0;
    /** @type {string[] | undefined} */
    this.chunks = retain ? [] : undefined;
    /** @type {{ needle: string, resolve: () => void }[]} */
    this.watchers = [];
  }

  /**
   * @param {string | Uint8Array} chunk
   * @param {unknown} [encoding]
   * @param {unknown} [callback]
   * @returns {boolean} Always true: nothing here is ever full.
   */
  write(chunk, encoding, callback) {
    this.bytes += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
    this.writes++;
    const written = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    this.chunks?.push(written);
    if (this.watchers.length > 0) {
      this.watchers = this.watchers.filter((watcher) => {
        if (written.includes(watcher.needle)) {
          watcher.resolve();
          return false;
        }
        return true;
      });
    }
    const done = typeof encoding === 'function' ? encoding : callback;
    if (typeof done === 'function') {
      queueMicrotask(() => done());
    }
    return true;
  }

  _write(chunk, encoding, callback) {
    this.write(chunk);
    callback();
  }

  /** @returns {string} Everything written, when `retain` was on. */
  get text() {
    if (this.chunks === undefined) {
      throw new Error('This output was built without `retain`, so it kept nothing to read');
    }
    return this.chunks.join('');
  }

  /**
   * Resolves at the first write that holds `needle`, which is how "the question
   * is on screen" is asked: a prompt may write a cursor escape first, and that is
   * not a frame. The needle has to arrive inside one write, which is true of a
   * word on a line. Rejects after five seconds, naming what it waited for.
   *
   * @param {string} needle
   * @returns {Promise<void>}
   */
  waitForText(needle) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.watchers = this.watchers.filter((watcher) => watcher.resolve !== done);
        reject(new Error(`Nothing was written holding ${JSON.stringify(needle)} in five seconds`));
      }, 5000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      this.watchers.push({ needle, resolve: done });
    });
  }

  getWindowSize() {
    return [this.columns ?? 80, this.rows ?? 24];
  }

  hasColors() {
    return true;
  }

  getColorDepth() {
    return 24;
  }

  cursorTo(x, y, callback) {
    return cursorTo(this, x, y, callback);
  }

  moveCursor(dx, dy, callback) {
    return moveCursor(this, dx, dy, callback);
  }

  clearLine(dir, callback) {
    return clearLine(this, dir, callback);
  }

  clearScreenDown(callback) {
    return clearScreenDown(this, callback);
  }
}

/**
 * Where keys come from: a stream a script writes to, that claims to be a TTY
 * in raw mode the way `process.stdin` does.
 */
export class FakeInput extends PassThrough {
  constructor({ isTTY = true } = {}) {
    super();
    this.isTTY = isTTY;
    this.isRaw = false;
  }

  setRawMode(mode) {
    this.isRaw = mode;
    return this;
  }

  // a PassThrough is not a `ReadStream`, and a few libraries call these
  ref() {
    return this;
  }

  unref() {
    return this;
  }
}

/**
 * Types keys, one read each, giving the event loop turns between them.
 *
 * One chunk per key is what a terminal delivers, and `turns` is how many turns
 * the receiver gets before the next one. It is the same for every contender, so
 * what differs is only how long each takes to act on the key.
 *
 * @param {FakeInput} input
 * @param {string[]} keys
 * @param {number} [turns] - Default 2.
 * @returns {Promise<void>}
 */
export async function type(input, keys, turns = 2) {
  for (const key of keys) {
    input.write(key);
    for (let i = 0; i < turns; i++) {
      await turn();
    }
  }
}

/** A terminal and what stands behind it, for one run of one contender. */
/**
 * @typedef {object} Rig
 * @property {FakeOutput} output
 * @property {FakeInput} input
 * @property {import('@ttylabs/sigil/terminal').Terminal} terminal - sigil's, over the same two streams.
 */

/**
 * Builds the streams and a sigil terminal over them. `proc` is a stub, for the
 * reason `createTestTerminal()` records: a terminal installs `exit` and signal
 * handlers and an `EPIPE` guard, and a benchmark that builds one per call
 * must not leave them on the real process.
 *
 * @param {object} [options] - What `FakeOutput` takes, plus `colorLevel`.
 * @param {0 | 1 | 2 | 3} [options.colorLevel] - What sigil is told. Default 3.
 * @returns {Rig}
 */
export function createRig({ colorLevel = 3, ...outputOptions } = {}) {
  const output = new FakeOutput(outputOptions);
  const input = new FakeInput({ isTTY: output.isTTY });
  const terminal = createTerminal({
    colorLevel,
    env: {},
    isTTY: output.isTTY,
    proc: { listenerCount: () => 0, on: () => {}, removeListener: () => {} },
    stderr: output,
    stdin: input,
    stdout: output,
  });
  return { output, input, terminal };
}
