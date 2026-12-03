import {
  createInput,
  detectCapabilities,
  type KeyEvent,
  KEYBOARD_QUERY,
  parseCapabilityResponse,
  isCapabilityResponse,
  queryKeyboard,
  QUERY_TIMEOUT,
  readCapabilities,
} from '../../src/input/index.js';
import {
  createTerminal,
  POP_KEYBOARD_FLAGS,
  PUSH_KEYBOARD_FLAGS,
  type Terminal,
} from '../../src/terminal/index.js';
import { describe, expect, it, vi } from 'vitest';

/**
 * Reading the Kitty keyboard protocol and asking for it (SIG-854).
 *
 * The decoding is `components/keys-coded.test.ts`'s. This is the other half: the
 * query and its reply, what the router does with the answer, and that what it
 * pushed is what it pops.
 */

const ESC = '\u001b';
const CSI = `${ESC}[`;

interface Harness {
  feed: (chunk: string) => void;
  /** Everything written to the terminal, which for a probe is the query. */
  out: string[];
  terminal: Terminal;
  /** Fires the stream's own `end`, which is how a probe finds out it is over. */
  end: () => void;
}

/** A terminal whose stdin is a TTY nothing is typing on. Copied from `capabilities.test.ts`. */
function harness(): Harness {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const out: string[] = [];

  const stdin = {
    isTTY: true,
    off(event: string, fn: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(fn);
      return this;
    },
    on(event: string, fn: (...args: unknown[]) => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn);
      return this;
    },
    pause() {
      return this;
    },
    resume() {
      return this;
    },
    setEncoding() {
      return this;
    },
    raw: false,
    setRawMode(mode: boolean) {
      this.raw = mode;
      return this;
    },
  };

  const terminal = createTerminal({
    env: {},
    isTTY: true,
    proc: { on() {}, pid: 1, removeListener() {} } as never,
    stderr: { isTTY: true, write: (chunk: string) => void out.push(chunk) } as never,
    stdin: stdin as never,
    stdout: { isTTY: true, write: (chunk: string) => void out.push(chunk) } as never,
  });

  return {
    end() {
      for (const fn of listeners.get('end') ?? []) {
        fn();
      }
    },
    feed(chunk: string) {
      for (const fn of listeners.get('data') ?? []) {
        fn(chunk);
      }
    },
    out,
    terminal,
  };
}

/** What is written for the push, and what is written for the pop. */
const pushes = (h: Harness): number => h.out.filter((it) => it === PUSH_KEYBOARD_FLAGS).length;
const pops = (h: Harness): number => h.out.filter((it) => it === POP_KEYBOARD_FLAGS).length;

describe('the reply to the keyboard query', () => {
  it('should read the flags in effect', () => {
    expect(parseCapabilityResponse(`${CSI}?0u`)).toMatchObject({ kind: 'keyboard', params: [0] });
    expect(parseCapabilityResponse(`${CSI}?31u`)).toMatchObject({ kind: 'keyboard', params: [31] });
  });

  it('should claim it as a reply, so it is never typed into an answer', () => {
    expect(isCapabilityResponse(`${CSI}?1u`)).toBe(true);
  });

  // the two differ by one `?`, and the `?` is the whole of what says which is a key
  it('should not claim a key that ends on the same byte', () => {
    expect(isCapabilityResponse(`${CSI}97;5u`)).toBe(false);
    expect(isCapabilityResponse(`${CSI}13;2u`)).toBe(false);
    expect(parseCapabilityResponse(`${CSI}13;2u`)).toBeUndefined();
  });

  it('should be recorded as a capability only where something answered', () => {
    const answered = readCapabilities([parseCapabilityResponse(`${CSI}?0u`)!]);
    // zero is an answer: the protocol is there and has not been asked for
    expect(answered.keyboard).to.equal(0);
    expect(readCapabilities([]).keyboard).toBeUndefined();
  });
});

describe('queryKeyboard()', () => {
  it('should write the query alone, with no sentinel', async () => {
    const h = harness();
    const router = createInput({ paste: false, terminal: h.terminal });

    const promise = queryKeyboard(router, { timeout: 50 });
    expect(h.out.join('')).to.equal(KEYBOARD_QUERY);

    h.feed(`${CSI}?1u`);
    expect(await promise).to.equal(1);
    router.stop();
  });

  it('should answer undefined for a terminal that said nothing', async () => {
    const h = harness();
    const router = createInput({ paste: false, terminal: h.terminal });
    expect(await queryKeyboard(router, { timeout: 5 })).toBeUndefined();
    router.stop();
  });

  it('should ride along in the batched probe when asked, and not otherwise', async () => {
    const h = harness();
    const router = createInput({ paste: false, terminal: h.terminal });

    const asked = detectCapabilities(router, { keyboard: true, timeout: 50, version: false });
    expect(h.out.join('')).to.equal(`${KEYBOARD_QUERY}${CSI}c`);
    h.feed(`${CSI}?7u${CSI}?62;c`);
    expect((await asked).keyboard).to.equal(7);

    const quiet = detectCapabilities(router, { timeout: 50, version: false });
    expect(h.out.join('')).to.not.contain(`${KEYBOARD_QUERY}${CSI}c${KEYBOARD_QUERY}`);
    h.feed(`${CSI}?62;c`);
    expect((await quiet).keyboard).toBeUndefined();
    router.stop();
  });
});

describe('InputOptions.keyboard', () => {
  it('should ask nothing, and push nothing, unless it was asked to', async () => {
    const h = harness();
    const router = createInput({ paste: false, terminal: h.terminal });
    await Promise.resolve();
    expect(h.out.join('')).to.equal('');
    router.stop();
  });

  it('should push only once the terminal has said it understands', async () => {
    const h = harness();
    const router = createInput({ keyboard: true, paste: false, terminal: h.terminal });

    // the question is out and nothing else is: a terminal that does not know
    // `CSI > 1 u` is not guaranteed to ignore it
    expect(h.out.join('')).to.equal(KEYBOARD_QUERY);
    expect(h.terminal.keyboardProtocol).toBe(false);

    h.feed(`${CSI}?0u`);
    await vi.waitFor(() => expect(h.terminal.keyboardProtocol).toBe(true));
    expect(pushes(h)).to.equal(1);

    router.stop();
    expect(h.terminal.keyboardProtocol).toBe(false);
    expect(pops(h)).to.equal(1);
  });

  it('should push nothing for a terminal that answers nothing, and wait no longer than a probe', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      const router = createInput({ keyboard: true, paste: false, terminal: h.terminal });
      await vi.advanceTimersByTimeAsync(QUERY_TIMEOUT + 1);
      expect(pushes(h)).to.equal(0);
      expect(h.terminal.keyboardProtocol).toBe(false);

      router.stop();
      expect(pops(h), 'popped a mode nobody pushed').to.equal(0);
    } finally {
      vi.useRealTimers();
    }
  });

  // a stopped router is not reading the answer, and a mode pushed after its stop()
  // would be nobody's to pop
  it('should not push after it has been stopped', async () => {
    const h = harness();
    const router = createInput({ keyboard: true, paste: false, terminal: h.terminal });
    router.stop();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(pushes(h)).to.equal(0);
    expect(h.terminal.keyboardProtocol).toBe(false);
  });

  // the case the guard is for: the reply and a key that stops the router arrive in one
  // read, so the query is answered before `stop()` and the push would come after it.
  // The test above stops first, which settles the query with nothing and never reaches
  // the guard
  it('should not push for a reply that arrived in the read that stopped it', async () => {
    const h = harness();
    const router = createInput({ keyboard: true, paste: false, terminal: h.terminal });
    router.bind('q', () => router.stop());
    h.feed(`${CSI}?0uq`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(pushes(h), 'pushed a mode after stop(), which nobody pops').to.equal(0);
    expect(h.terminal.keyboardProtocol).toBe(false);
  });

  it('should pop what a signal or a crash reaches, through the terminal', async () => {
    const h = harness();
    createInput({ keyboard: true, paste: false, terminal: h.terminal });
    h.feed(`${CSI}?0u`);
    await vi.waitFor(() => expect(h.terminal.keyboardProtocol).toBe(true));

    // the router was never stopped: this is the exit handler's path
    h.terminal.restore();
    expect(pops(h)).to.equal(1);
  });

  it('should not pop a mode somebody else pushed', async () => {
    const h = harness();
    h.terminal.enableKeyboardProtocol();
    const router = createInput({ keyboard: true, paste: false, terminal: h.terminal });
    h.feed(`${CSI}?1u`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    router.stop();
    expect(pushes(h)).to.equal(1);
    expect(pops(h), 'the router popped what it did not push').to.equal(0);
    expect(h.terminal.keyboardProtocol).toBe(true);
  });

  it('should keep the reply out of the keys', async () => {
    const h = harness();
    const seen: string[] = [];
    const router = createInput({ keyboard: true, paste: false, terminal: h.terminal });
    router.bind((event: KeyEvent) => void seen.push(event.key.sequence));
    h.feed(`${CSI}?0u`);
    await vi.waitFor(() => expect(h.terminal.keyboardProtocol).toBe(true));
    expect(seen).toEqual([]);
    router.stop();
  });
});

describe('binding Shift-Enter', () => {
  it('should fire on both encodings, and not on a plain Enter', () => {
    const h = harness();
    const router = createInput({ paste: false, terminal: h.terminal });
    const fired: string[] = [];
    router.bind('shift+enter', () => void fired.push('shift+enter'));
    router.bind('enter', () => void fired.push('enter'));

    h.feed(`${CSI}13;2u`);
    h.feed(`${CSI}27;2;13~`);
    h.feed('\r');
    expect(fired).toEqual(['shift+enter', 'shift+enter', 'enter']);
    router.stop();
  });

  it('should fire a Ctrl-C binding from the protocol spelling', () => {
    const h = harness();
    const router = createInput({ paste: false, terminal: h.terminal });
    const fired: string[] = [];
    router.bind('ctrl+c', () => void fired.push('ctrl+c'));
    h.feed(`${CSI}99;5u`);
    h.feed('\u0003');
    expect(fired).toEqual(['ctrl+c', 'ctrl+c']);
    router.stop();
  });
});
