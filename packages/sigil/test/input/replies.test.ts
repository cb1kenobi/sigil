import { CURSOR_POSITION, DA1, QUERY_TIMEOUT } from '../../src/input/capabilities.js';
import { createReplies, type Replies, type ReplyContext } from '../../src/input/replies.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The reply decoder on its own: the queries outstanding, and what is a reply.
 *
 * No router and no stream -- a function that says whether a write landed and a
 * fake clock (SIG-398). The router half, where a held control string meets a
 * query's deadline in a real read, stays in `capabilities.test.ts`, which is the
 * proof the move changed nothing.
 */

const ESC = String.fromCharCode(0x1b);
const CSI = `${ESC}[`;

/** DA1 as a terminal answers it. */
const DA1_REPLY = `${CSI}?62;c`;
/** A cursor position report, which is also Shift-F3 to anybody who did not ask. */
const CURSOR_REPLY = `${CSI}12;40R`;
/** An OSC 11 reply: the background colour. */
const OSC_REPLY = `${ESC}]11;rgb:1111/2222/3333${ESC}\\`;

interface Built {
  idled: number;
  replies: Replies;
  stopped: boolean;
  written: string[];
}

/** A decoder over a context that records what it was asked. */
function build(overrides: Partial<ReplyContext> = {}): Built {
  const built = { idled: 0, stopped: false, written: [] as string[] } as Built;
  built.replies = createReplies({
    idle: () => {
      built.idled++;
    },
    stopped: () => built.stopped,
    write: (bytes) => {
      built.written.push(bytes);
      return true;
    },
    ...overrides,
  });
  return built;
}

/** Whether a promise has settled, without waiting on it. */
function settled(promise: Promise<unknown>): { done: boolean } {
  const state = { done: false };
  void promise.then(() => {
    state.done = true;
  });
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('what is a reply', () => {
  it('should leave an ordinary key alone', () => {
    const { replies } = build();
    void replies.query({ write: DA1 });

    expect(replies.take('a')).to.equal(false);
    expect(replies.take(`${CSI}A`)).to.equal(false);
  });

  // `CSI 1 ; 2 R` is Shift-F3 under xterm's `modifyFunctionKeys`
  it('should claim a cursor report only while somebody asked for one', () => {
    const none = build();
    expect(none.replies.take(CURSOR_REPLY), 'nobody asked').to.equal(false);

    const other = build();
    void other.replies.query({ write: DA1 });
    expect(other.replies.take(CURSOR_REPLY), 'a different question').to.equal(false);

    const asked = build();
    void asked.replies.query({ cursor: true, write: CURSOR_POSITION });
    expect(asked.replies.take(CURSOR_REPLY)).to.equal(true);
  });

  it('should claim a shape no keyboard produces whether or not it was asked for', () => {
    const { replies } = build();

    expect(replies.take(DA1_REPLY)).to.equal(true);
    expect(replies.take(OSC_REPLY)).to.equal(true);
  });

  it('should offer a reply to every query outstanding', async () => {
    const { replies } = build();
    const first = replies.query({ write: DA1 });
    const second = replies.query({ write: DA1 });

    replies.take(DA1_REPLY);
    vi.advanceTimersByTime(QUERY_TIMEOUT);

    expect((await first).map((it) => it.sequence)).to.deep.equal([DA1_REPLY]);
    expect((await second).map((it) => it.sequence)).to.deep.equal([DA1_REPLY]);
  });
});

describe('a query', () => {
  it('should write its question and resolve with nothing at the deadline', async () => {
    const { replies, written } = build();
    const answer = replies.query({ write: DA1 });

    expect(written).to.deep.equal([DA1]);
    vi.advanceTimersByTime(QUERY_TIMEOUT - 1);
    expect(replies.outstanding).to.equal(true);
    vi.advanceTimersByTime(1);

    expect(await answer).to.deep.equal([]);
    expect(replies.outstanding).to.equal(false);
  });

  it('should honour its own timeout', async () => {
    const { replies } = build();
    const answer = replies.query({ timeout: 10, write: DA1 });
    const state = settled(answer);

    vi.advanceTimersByTime(9);
    await Promise.resolve();
    expect(state.done).to.equal(false);
    vi.advanceTimersByTime(1);

    expect(await answer).to.deep.equal([]);
  });

  it('should collect what arrived before the deadline', async () => {
    const { replies } = build();
    const answer = replies.query({ write: DA1 });

    replies.take(OSC_REPLY);
    vi.advanceTimersByTime(QUERY_TIMEOUT);

    const got = await answer;
    expect(got.map((it) => it.kind)).to.deep.equal(['osc']);
  });

  // DA1 is written last, so it normally arrives last -- but a multiplexer can
  // put it in front of a reply in the same chunk, and a probe that settled on
  // the spot had stopped collecting by the next key
  it('should settle a satisfied query at the end of the chunk and not before', async () => {
    const { replies } = build();
    const answer = replies.query({
      until: (reply) => reply.kind === 'device',
      write: DA1,
    });
    const state = settled(answer);

    replies.take(DA1_REPLY);
    replies.take(OSC_REPLY);
    await Promise.resolve();
    expect(state.done, 'settled inside the routing').to.equal(false);
    expect(replies.outstanding).to.equal(true);

    replies.settleSatisfied();

    expect((await answer).map((it) => it.kind)).to.deep.equal(['device', 'osc']);
    expect(replies.outstanding).to.equal(false);
  });

  it('should end its own probe when until() throws, and keep the process alive', async () => {
    const { replies } = build();
    const answer = replies.query({
      until: () => {
        throw new Error('predicate');
      },
      write: DA1,
    });

    expect(replies.take(DA1_REPLY)).to.equal(true);
    replies.settleSatisfied();

    expect((await answer).map((it) => it.kind)).to.deep.equal(['device']);
  });

  it('should not wait on a question the far end could not be asked', async () => {
    const built = build({ write: () => false });

    const answer = built.replies.query({ write: DA1 });

    expect(await answer).to.deep.equal([]);
    expect(built.replies.outstanding).to.equal(false);
    expect(vi.getTimerCount()).to.equal(0);
  });

  it('should write nothing and wait for nothing once the router has stopped', async () => {
    const built = build();
    built.stopped = true;

    expect(await built.replies.query({ write: DA1 })).to.deep.equal([]);
    expect(built.written).to.deep.equal([]);
    expect(built.replies.outstanding).to.equal(false);
  });

  it('should register nothing when the write throws, and reject rather than throw', async () => {
    const built = build({
      write: () => {
        throw new Error('fault');
      },
    });

    // nothing is armed before the question is asked, so a fault costs the answer
    // and not a deadline left running over a decoder reading `ESC ]` as a reply
    await expect(built.replies.query({ write: DA1 })).rejects.toThrow('fault');
    expect(built.replies.outstanding).to.equal(false);
    expect(vi.getTimerCount()).to.equal(0);
  });
});

describe('a query whose predicate reaches back into the decoder', () => {
  // `until` is a callback, so it can settle queries itself -- here every one of
  // them, the way a probe that gives up on the whole batch would. The reply is
  // then offered to a query that is no longer outstanding, and pushing it would
  // hand a settled caller a longer answer than the one it already resolved with
  it('should not offer a reply to a query an earlier predicate settled', async () => {
    const { replies } = build();
    const second = vi.fn(() => false);
    const first = replies.query({
      until: () => {
        replies.settleAll();
        return false;
      },
      write: DA1,
    });
    const other = replies.query({ until: second, write: DA1 });

    replies.take(DA1_REPLY);

    expect(second, 'asked about a reply after it was settled').not.toHaveBeenCalled();
    expect(await first).to.have.length(1);
    expect(await other, 'a settled answer grew').to.deep.equal([]);
  });

  // `until` is typed to return a boolean and a caller that returns something
  // else is not obeyed by accident: only `true` ends a probe early
  // the twin of the rule below: `cursor` is read as `=== true` too, so a truthy
  // value does not make a query one whose reply is a cursor report
  it('should treat only cursor: true as a request for a cursor position', () => {
    const { replies } = build();
    void replies.query({ cursor: 1 as unknown as boolean, write: CURSOR_POSITION });

    expect(replies.take(CURSOR_REPLY)).to.equal(false);
  });

  it('should be satisfied only by a predicate that returns true', async () => {
    const { replies } = build();
    void replies.query({ until: () => 1 as unknown as boolean, write: DA1 });

    replies.take(DA1_REPLY);
    replies.settleSatisfied();

    expect(replies.outstanding, 'a truthy value ended the probe').to.equal(true);
  });
});

describe('the deadline a query arms', () => {
  it('should treat a timeout of zero as zero, not as the default', () => {
    const { replies } = build();
    void replies.query({ timeout: 0, write: DA1 });

    vi.advanceTimersByTime(1);

    expect(replies.outstanding, 'a zero timeout was read as unset').to.equal(false);
  });

  // fake timers read a negative delay as zero themselves, so the clock cannot
  // tell; what can is the delay that was asked for. Node's own `setTimeout()`
  // rounds a negative one up to a millisecond and prints a
  // `TimeoutNegativeWarning` over it, which a caller computing a remaining time
  // would otherwise see on stderr
  it('should floor a negative timeout to zero before it reaches setTimeout()', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    try {
      const { replies } = build();
      void replies.query({ timeout: -5, write: DA1 });

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]?.[1]).to.equal(0);
    } finally {
      spy.mockRestore();
    }
  });

  // a probe is something nobody is blocking on, so its deadline must not be what
  // keeps a CLI whose last frame has been painted from exiting
  it('should not let its deadline keep the process alive', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    try {
      const { replies } = build();
      void replies.query({ write: DA1 });

      const timer = spy.mock.results[0]?.value as { hasRef(): boolean };
      expect(timer.hasRef(), 'the deadline holds the event loop open').to.equal(false);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('how the key decoder should read', () => {
  it('should read a control string as an answer exactly while a query is outstanding', () => {
    const { replies } = build();
    expect(replies.decoding()).to.deep.equal({ strings: false });

    void replies.query({ write: DA1 });
    expect(replies.decoding()).to.deep.equal({ strings: true });

    vi.advanceTimersByTime(QUERY_TIMEOUT);
    expect(replies.decoding()).to.deep.equal({ strings: false });
  });
});

describe('telling the reader the last query went', () => {
  it('should call idle() once, when the last of two queries settles', () => {
    const built = build();
    void built.replies.query({ timeout: 10, write: DA1 });
    void built.replies.query({ timeout: 20, write: DA1 });

    vi.advanceTimersByTime(10);
    expect(built.idled, 'one still outstanding').to.equal(0);
    vi.advanceTimersByTime(10);

    expect(built.idled).to.equal(1);
  });

  // three things settle a query -- the reply, the deadline, and the router
  // stopping -- and two of them can race: here the deadline lands between the
  // reply and the end of the chunk
  it('should settle once when the deadline lands between the reply and the end of the chunk', async () => {
    const built = build();
    const answer = built.replies.query({ until: () => true, write: DA1 });

    built.replies.take(DA1_REPLY);
    vi.advanceTimersByTime(QUERY_TIMEOUT);
    expect(built.idled).to.equal(1);
    built.replies.settleSatisfied();

    expect(built.idled, 'settled a second time').to.equal(1);
    expect((await answer).map((it) => it.kind)).to.deep.equal(['device']);
  });

  it('should not call idle() for a query that never registered', async () => {
    const built = build({ write: () => false });

    await built.replies.query({ write: DA1 });

    expect(built.idled).to.equal(0);
  });
});

describe('settling everything', () => {
  it('should hand every query what it has, and clear the deadlines', async () => {
    const { replies } = build();
    const first = replies.query({ write: DA1 });
    const second = replies.query({ write: DA1 });
    replies.take(DA1_REPLY);

    replies.settleAll();

    expect((await first).map((it) => it.kind)).to.deep.equal(['device']);
    expect((await second).map((it) => it.kind)).to.deep.equal(['device']);
    expect(replies.outstanding).to.equal(false);
    expect(vi.getTimerCount()).to.equal(0);
  });
});

// What no test here pins, and why (SIG-789). Of the mutants a pass over
// `replies.ts` and the router's side of it generated, these were left standing
// after the tests above were added, each the same behaviour spelled another way
// rather than a rule the suite is missing:
//
// - `satisfied.clear()` in `settleSatisfied()` and in `settleAll()`. `settle()` is
//   idempotent -- it returns at once for a query no longer in `pending` -- so an
//   entry left behind is settled a second time to nothing. It is also never
//   released and is walked again on every chunk, which is a cost and not a
//   behaviour: nothing a test can read differs.
// - The `break` in `take()` once a cursor query is found. It stops a scan; the
//   answer is `wanted` either way.
// - `it.timer = undefined` after `clearTimeout()` in `settle()`, the `if (it.timer)`
//   around it, and the same assignment in the timer's own callback.
//   `clearTimeout()` of `undefined` or of a timer that already fired does nothing,
//   and nothing reads `timer` after a query has settled.
// - The `settleSatisfied()` at the end of the router's `expire()`. Its comment says
//   it is unreachable today: a held tail is a read that did not finish, so it cannot
//   hold a whole reply for `until` to have fired on.
//
// Not generated, and not pinned: the `Math.min` and `Math.max` in the router's
// `expiryFor()`. Fake timers cannot fire a timer late, so the elapsed time that
// would make the delay negative cannot be reached from here.
