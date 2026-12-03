import type { Key } from '../../src/components/keys.js';
import { DA1, QUERY_TIMEOUT } from '../../src/input/capabilities.js';
import {
  type ChunkReader,
  type ChunkReaderContext,
  createChunkReader,
  ESCAPE_TIMEOUT,
  HELD_LIMIT,
  PASTE_LIMIT,
  PASTE_TIMEOUT,
} from '../../src/input/chunk-reader.js';
import { createReplies, type Replies } from '../../src/input/replies.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The chunk reader on its own: where a read ends, what is held across one, and a
 * bracketed paste.
 *
 * No router and no stream -- a function that records the keys it was asked to
 * route, one that records the pastes it was asked to deliver, the real reply
 * decoder over a function that says whether a write landed, and a fake clock
 * (SIG-786). The router half, where a read meets a handler that feeds or stops the
 * router, stays in `input.test.ts`, `held-limit.test.ts` and `capabilities.test.ts`,
 * which were not edited in the move and are the proof it changed nothing.
 */

const ESC = String.fromCharCode(0x1b);
const CSI = `${ESC}[`;
const START = `${CSI}200~`;
const END = `${CSI}201~`;

interface Built {
  bracketed: boolean;
  /** Keys and pastes in the one order they were handed over, as `key:` and `paste:`. */
  events: string[];
  failures: unknown[];
  pastes: string[];
  reader: ChunkReader;
  replies: Replies;
  routed: string[];
  stopped: boolean;
  timed: number;
  written: string[];
}

/** A reader over a context that records what it was asked. */
function build(overrides: Partial<ChunkReaderContext> = {}): Built {
  const built = {
    bracketed: true,
    events: [] as string[],
    failures: [] as unknown[],
    pastes: [] as string[],
    routed: [] as string[],
    stopped: false,
    timed: 0,
    written: [] as string[],
  } as Built;
  const replies = createReplies({
    idle: () => built.reader.idle(),
    stopped: () => built.stopped,
    write: (bytes) => {
      built.written.push(bytes);
      return true;
    },
  });
  built.replies = replies;
  built.reader = createChunkReader({
    bracketed: () => built.bracketed,
    deliverPaste: (text) => {
      built.pastes.push(text);
      built.events.push(`paste:${text}`);
    },
    failed: (error) => {
      built.failures.push(error);
    },
    replies,
    route: (key: Key) => {
      built.routed.push(key.sequence);
      built.events.push(`key:${key.sequence}`);
    },
    stopped: () => built.stopped,
    timed: (run) => {
      built.timed++;
      return run;
    },
    ...overrides,
  });
  return built;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('where a read ends', () => {
  it('should route every key of a whole read, and hold nothing', () => {
    const { reader, routed } = build();
    reader.consume(`ab${CSI}A`);

    expect(routed).to.deep.equal(['a', 'b', `${CSI}A`]);
    expect(reader.holding).to.equal(false);
  });

  it('should hold the first half of a key until the second arrives', () => {
    const { reader, routed } = build();
    reader.consume(`${CSI}`);
    expect(routed, 'nothing is a key yet').to.deep.equal([]);
    expect(reader.holding).to.equal(true);

    reader.consume('A');
    expect(routed).to.deep.equal([`${CSI}A`]);
    expect(reader.holding).to.equal(false);
  });

  it('should read a held tail as the key it was once the escape timeout passes', () => {
    const { reader, routed } = build();
    reader.consume(ESC);
    expect(routed).to.deep.equal([]);

    vi.advanceTimersByTime(ESCAPE_TIMEOUT - 1);
    expect(routed, 'not yet').to.deep.equal([]);
    vi.advanceTimersByTime(1);
    expect(routed).to.deep.equal([ESC]);
    expect(reader.holding).to.equal(false);
  });

  it('should ask the context to wrap the timer it arms', () => {
    const built = build();
    built.reader.consume(ESC);

    expect(built.timed).to.equal(1);
  });

  it('should wrap the paste timers too', () => {
    const built = build();
    built.reader.consume(`${START}abc`);
    built.reader.consume('d');

    expect(built.timed, 'one at the marker, one for each read').to.equal(3);
  });

  it('should not read a held tail once the router has stopped, when the escape timer fires', () => {
    const built = build();
    built.reader.consume(ESC);
    built.stopped = true;
    vi.advanceTimersByTime(ESCAPE_TIMEOUT);

    expect(built.routed).to.deep.equal([]);
  });

  it('should restart the wait for a tail a later read added to', () => {
    const { reader, routed } = build();
    reader.consume(ESC);
    vi.advanceTimersByTime(ESCAPE_TIMEOUT - 1);
    reader.consume('[');
    vi.advanceTimersByTime(ESCAPE_TIMEOUT - 1);
    expect(routed, 'the first timer was cleared by the second read').to.deep.equal([]);

    vi.advanceTimersByTime(1);
    expect(routed).to.have.length(1);
  });

  it('should read a tail longer than HELD_LIMIT now rather than hold it', () => {
    const { reader, routed } = build();
    reader.consume(ESC.repeat(HELD_LIMIT + 1));

    expect(reader.holding).to.equal(false);
    expect(routed.length).to.be.greaterThan(0);
  });

  it('should read nothing once the router has stopped', () => {
    const built = build();
    built.stopped = true;
    built.reader.consume('abc');

    expect(built.routed).to.deep.equal([]);
    expect(built.reader.holding).to.equal(false);
  });

  it('should stop routing the rest of a chunk the moment a key stops the router', () => {
    const built = build({
      route: (key) => {
        built.routed.push(key.sequence);
        built.stopped = true;
      },
    });
    built.reader.consume('abc');

    expect(built.routed).to.deep.equal(['a']);
  });

  it('should let go of what is held, and its timer, on discard()', () => {
    const { reader, routed } = build();
    reader.consume(ESC);
    reader.discard();

    expect(reader.holding).to.equal(false);
    expect(vi.getTimerCount(), 'the timer went with it').to.equal(0);
    vi.advanceTimersByTime(ESCAPE_TIMEOUT * 2);
    expect(routed).to.deep.equal([]);
  });
});

describe('a bracketed paste', () => {
  it('should deliver what is between the markers whole, as one paste', () => {
    const { pastes, reader, routed } = build();
    reader.consume(`${START}hello\nworld${END}`);

    expect(pastes).to.deep.equal(['hello\nworld']);
    expect(routed, 'content is not keys').to.deep.equal([]);
  });

  it('should read the keys either side of a paste as keys', () => {
    const { pastes, reader, routed } = build();
    reader.consume(`a${START}pasted${END}b`);

    expect(routed).to.deep.equal(['a', 'b']);
    expect(pastes).to.deep.equal(['pasted']);
  });

  it('should find an end marker split across reads', () => {
    const { pastes, reader } = build();
    reader.consume(`${START}pasted${CSI}20`);
    expect(pastes).to.deep.equal([]);

    reader.consume('1~');
    expect(pastes).to.deep.equal(['pasted']);
  });

  it('should find a start marker split across reads', () => {
    const { pastes, reader, routed } = build();
    reader.consume(`${CSI}20`);
    reader.consume(`0~pasted${END}`);

    expect(pastes).to.deep.equal(['pasted']);
    expect(routed, 'the half marker was not typed in as keys').to.deep.equal([]);
  });

  it('should deliver an empty paste', () => {
    const { pastes, reader } = build();
    reader.consume(`${START}${END}`);

    expect(pastes).to.deep.equal(['']);
  });

  it('should read a start marker as a key where the terminal is not bracketing', () => {
    const built = build();
    built.bracketed = false;
    built.reader.consume(`${START}pasted${END}`);

    expect(built.pastes).to.deep.equal([]);
    expect(built.routed.join('')).to.contain('pasted');
  });

  it('should read an Escape held in front of the marker as the key it was', () => {
    const { pastes, reader, routed } = build();
    reader.consume(`${ESC}${START}x${END}`);

    expect(routed).to.deep.equal([ESC]);
    expect(pastes).to.deep.equal(['x']);
  });

  it('should flush the key held in front of a start marker before the paste, not after it', () => {
    const { events, reader } = build();
    reader.consume(`${ESC}${START}x${END}`);

    expect(events).to.deep.equal([`key:${ESC}`, 'paste:x']);
  });

  it('should close a paste a handler fed while the keys before a marker were routed', () => {
    let fed = false;
    const built = build({
      route: (key) => {
        built.routed.push(key.sequence);
        if (!fed) {
          fed = true;
          built.reader.consume(`${START}inner`);
        }
      },
    });
    built.reader.consume(`a${START}outer${END}`);

    expect(built.pastes).to.deep.equal(['inner', 'outer']);
  });

  it('should hold a paste with no end marker until its idle timeout, then deliver it', () => {
    const { pastes, reader, routed } = build();
    reader.consume(`${START}half a paste`);
    vi.advanceTimersByTime(PASTE_TIMEOUT - 1);
    expect(pastes, 'not yet').to.deep.equal([]);

    vi.advanceTimersByTime(1);
    expect(pastes).to.deep.equal(['half a paste']);

    // and what follows is keys again
    reader.consume('k');
    expect(routed).to.deep.equal(['k']);
  });

  it('should restart the idle wait on every read, so a slow paste is not cut', () => {
    const { pastes, reader } = build();
    reader.consume(`${START}a`);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(PASTE_TIMEOUT - 1);
      reader.consume('b');
    }
    expect(pastes).to.deep.equal([]);

    reader.consume(END);
    expect(pastes).to.deep.equal([`a${'b'.repeat(5)}`]);
  });

  it('should arm the idle wait at the marker, before any content has come', () => {
    const { pastes, reader } = build();
    reader.consume(START);
    vi.advanceTimersByTime(PASTE_TIMEOUT);

    expect(pastes).to.deep.equal(['']);
  });

  it('should hand over a paste that reaches PASTE_LIMIT, and read what follows as keys', () => {
    const { pastes, reader, routed } = build();
    reader.consume(START);
    const block = 'x'.repeat(1024 * 1024);
    for (let size = 0; size < PASTE_LIMIT; size += block.length) {
      reader.consume(block);
    }

    expect(pastes).to.have.length(1);
    expect((pastes[0] as string).length).to.equal(PASTE_LIMIT);
    reader.consume('k');
    expect(routed).to.deep.equal(['k']);
  });

  it('should end the paste on endPaste() and drop what it held', () => {
    const { pastes, reader, routed } = build();
    reader.consume(`${START}abc`);
    reader.endPaste();

    expect(vi.getTimerCount(), 'the idle timer went with it').to.equal(0);
    reader.consume('k');
    expect(routed, 'reads as keys again').to.deep.equal(['k']);
    expect(pastes).to.deep.equal([]);
  });

  it('should leave a stopped router with no paste to release', () => {
    const built = build();
    built.reader.consume(`${START}abc`);
    built.stopped = true;
    vi.advanceTimersByTime(PASTE_TIMEOUT);

    expect(built.pastes).to.deep.equal([]);
  });

  it('should hand a throw from the delivery to failed() and carry on', () => {
    const boom = new Error('boom');
    const built = build({
      deliverPaste: () => {
        throw boom;
      },
    });
    built.reader.consume(`${START}a${END}b`);

    expect(built.failures).to.deep.equal([boom]);
    expect(built.routed).to.deep.equal(['b']);
  });

  it('should close a paste a handler fed open before reading past the marker', () => {
    // the delivery feeds the start of another paste, as a handler calling `feed()` would
    let nested = false;
    const built = build({
      deliverPaste: (text) => {
        built.pastes.push(text);
        if (!nested) {
          nested = true;
          built.reader.consume(`${START}inner`);
        }
      },
    });
    built.reader.consume(`${START}outer${END}after`);

    expect(built.pastes).to.deep.equal(['outer', 'inner']);
    expect(built.routed.join(''), 'what follows was keys, not the unfinished paste').to.equal(
      'after'
    );
  });
});

describe('a reply held for a query', () => {
  const OSC = `${ESC}]11;rgb:1111/2222`;

  it('should read an OSC introducer as the reply it is only while a query is outstanding', () => {
    const built = build();
    // nothing outstanding: `ESC ]` is Alt-]
    built.reader.consume(`${ESC}]`);
    vi.advanceTimersByTime(ESCAPE_TIMEOUT);

    expect(built.routed).to.deep.equal([`${ESC}]`]);
  });

  it('should hold a half-arrived reply with no key timer while its query is outstanding', () => {
    const built = build();
    const { reader, replies } = built;
    void replies.query({ write: DA1 });

    reader.consume(OSC);
    expect(reader.holding).to.equal(true);
    expect(vi.getTimerCount(), 'only the query owns the wait').to.equal(1);
    vi.advanceTimersByTime(ESCAPE_TIMEOUT * 4);
    expect(built.routed, 'not flushed on the key deadline').to.deep.equal([]);
  });

  it('should put a held reply on the key timeout when the last query goes', () => {
    const built = build();
    const { reader, replies } = built;
    void replies.query({ write: DA1 });
    reader.consume(OSC);

    // the query's own deadline: nothing came, and `idle()` re-arms the held tail
    vi.advanceTimersByTime(QUERY_TIMEOUT);
    expect(reader.holding, 'waits on the reply deadline, which has not run out').to.equal(true);
    vi.advanceTimersByTime(QUERY_TIMEOUT);
    expect(reader.holding).to.equal(false);
    expect(built.routed.length, 'and is read as keys at last').to.be.greaterThan(0);
  });

  it('should not arm a timer from idle() where nothing is held', () => {
    const { reader } = build();
    reader.idle();

    expect(vi.getTimerCount()).to.equal(0);
  });

  it('should not arm a second timer from idle() where one is already waiting', () => {
    const { reader } = build();
    reader.consume(ESC);
    reader.idle();

    expect(vi.getTimerCount()).to.equal(1);
  });
});
