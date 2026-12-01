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

  it('should settle once however many things settle it', () => {
    const built = build();
    const answer = built.replies.query({
      until: () => true,
      write: DA1,
    });
    void answer;

    built.replies.take(DA1_REPLY);
    built.replies.settleSatisfied();
    built.replies.settleAll();
    vi.advanceTimersByTime(QUERY_TIMEOUT * 2);

    expect(built.idled).to.equal(1);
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

  it('should forget the queries a chunk satisfied rather than settling them later', () => {
    const built = build();
    void built.replies.query({ until: () => true, write: DA1 });
    built.replies.take(DA1_REPLY);

    built.replies.settleAll();
    built.replies.settleSatisfied();

    expect(built.idled).to.equal(1);
  });
});
