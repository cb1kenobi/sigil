import { decodeKeys, type Key } from '../../src/components/keys.js';
import {
  createSequenceMatcher,
  SEQUENCE_TIMEOUT,
  type SequenceContext,
  type SequenceMatcher,
} from '../../src/input/sequence-matcher.js';
import { parseKeys } from '../../src/input/sequence.js';
import { MAX_TIMER_DELAY } from '../../src/util/timer.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The matcher on its own: a pending sequence, its deadline, and the step.
 *
 * No router, no stream, no terminal -- a literal key and a fake clock, which is
 * what pulling the matcher out of `createInput()` was for (SIG-398). The same
 * behaviour is pinned through a whole router in `sequence.test.ts`, which is
 * deliberately left as it was: that file is the proof the move changed nothing,
 * and this one is the proof the unit holds its own contract.
 */

const ESC = String.fromCharCode(0x1b);

/** One decoded key, from the bytes a terminal would send for it. */
function key(bytes: string): Key {
  const [first, ...rest] = decodeKeys(bytes);
  if (first === undefined || rest.length > 0) {
    throw new Error(`${JSON.stringify(bytes)} is not one key`);
  }
  return first;
}

interface Built {
  context: SequenceContext;
  failures: unknown[];
  matcher: SequenceMatcher;
  /** Callbacks `timed()` was handed, which is every timer the matcher armed. */
  wrapped: number;
}

/** A matcher over a context that records what it was asked. */
function build(overrides: Partial<SequenceContext> = {}): Built {
  const built = { failures: [] as unknown[], wrapped: 0 } as Built;
  built.context = {
    failed: (error) => {
      built.failures.push(error);
    },
    stopped: () => false,
    timed: (run) => {
      built.wrapped++;
      return run;
    },
    ...overrides,
  };
  built.matcher = createSequenceMatcher(built.context);
  return built;
}

/** Binds a spec and records every completion of it under a label. */
function record(matcher: SequenceMatcher, spec: string, seen: string[], label = spec): () => void {
  return matcher.bind(parseKeys(spec), () => void seen.push(label));
}

const spelled = (keys: readonly Key[]): string => keys.map((it) => it.name).join(' ');

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('what a pending sequence claims', () => {
  it('should leave a key nobody bound unclaimed', () => {
    const { matcher } = build();
    expect(matcher.step(key('x'))).to.equal(false);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should fire a one-key binding at once, with no timer', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'ctrl+s', seen);

    expect(matcher.step(key('\u0013'))).to.equal(true);
    expect(seen).to.deep.equal(['ctrl+s']);
    expect(vi.getTimerCount()).to.equal(0);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should hand a handler every key that completed it, frozen', () => {
    const { matcher } = build();
    let got: readonly Key[] = [];
    matcher.bind(parseKeys('g d'), (keys) => {
      got = keys;
    });

    matcher.step(key('g'));
    expect(spelled(matcher.sequence.get())).to.equal('g');
    matcher.step(key('d'));

    expect(spelled(got)).to.equal('g d');
    expect(Object.isFrozen(got)).to.equal(true);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should claim a key a pending sequence did not bind only to end it', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    // `g` is a pure prefix, so `x` cancels it and is then offered from the root,
    // where nothing is bound -- unclaimed, so it reaches the focused element
    expect(matcher.step(key('x'))).to.equal(false);
    expect(matcher.sequence.get()).to.deep.equal([]);
    expect(seen).to.deep.equal([]);
  });

  it('should claim ctrl-c only where the app bound it as a continuation', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g g', seen);
    record(matcher, 'g ctrl+c', seen);

    matcher.step(key('g'));
    expect(matcher.step(key('\u0003'))).to.equal(true);
    expect(seen).to.deep.equal(['g ctrl+c']);

    // and where it was not bound, the same key ends the sequence and is left alone
    const other = build().matcher;
    record(other, 'g g', []);
    other.step(key('g'));
    expect(other.step(key('\u0003'))).to.equal(false);
  });
});

describe('the deadline', () => {
  // the shape that waits: a node that is both a binding and a prefix
  it('should fire the shorter binding once the deadline passes', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT - 1);
    expect(seen).to.deep.equal([]);
    expect(spelled(matcher.sequence.get())).to.equal('g');

    vi.advanceTimersByTime(1);
    expect(seen).to.deep.equal(['g']);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should fire the longer binding for a second key inside the deadline', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT - 1);
    matcher.step(key('g'));
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT * 4);

    expect(seen).to.deep.equal(['g g']);
  });

  it('should wait with no timer at all on a node that is only a prefix', () => {
    const built = build();
    const { matcher } = built;
    record(matcher, 'g g', []);

    matcher.step(key('g'));

    expect(vi.getTimerCount()).to.equal(0);
    expect(built.wrapped).to.equal(0);
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT * 100);
    expect(spelled(matcher.sequence.get())).to.equal('g');
  });

  it('should take the deadline from the context, and fall back for a value that is no delay', () => {
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, '10' as unknown as number]) {
      const { matcher } = build({ sequenceTimeout: bad });
      const seen: string[] = [];
      record(matcher, 'g', seen);
      record(matcher, 'g g', seen);

      matcher.step(key('g'));
      vi.advanceTimersByTime(SEQUENCE_TIMEOUT - 1);
      expect(seen, `${String(bad)} fired early`).to.deep.equal([]);
      vi.advanceTimersByTime(1);
      expect(seen, `${String(bad)} did not fall back`).to.deep.equal(['g']);
    }

    const { matcher } = build({ sequenceTimeout: 20 });
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g g', seen);
    matcher.step(key('g'));
    vi.advanceTimersByTime(20);
    expect(seen).to.deep.equal(['g']);
  });

  // node stores a delay as a signed 32-bit integer and reads a larger one as 1
  it('should clamp a finite deadline past the timer ceiling rather than fire at once', () => {
    const { matcher } = build({ sequenceTimeout: MAX_TIMER_DELAY + 1 });
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT * 10);
    expect(seen).to.deep.equal([]);

    vi.advanceTimersByTime(MAX_TIMER_DELAY);
    expect(seen).to.deep.equal(['g']);
  });

  it('should ask the context to wrap the timer it arms', () => {
    const built = build();
    const { matcher } = built;
    record(matcher, 'g', []);
    record(matcher, 'g g', []);
    expect(built.wrapped).to.equal(0);

    matcher.step(key('g'));

    expect(built.wrapped).to.equal(1);
  });

  it('should hand what a handler throws at the deadline to failed()', () => {
    const { failures, matcher } = build();
    const boom = new Error('boom');
    matcher.bind(parseKeys('g'), () => {
      throw boom;
    });
    record(matcher, 'g g', []);

    matcher.step(key('g'));
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(failures).to.deep.equal([boom]);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  // a disposer edits the trie under a timer that was armed for the node
  it('should leave a sequence pending when the deadline finds the handler gone', () => {
    const { matcher } = build();
    const seen: string[] = [];
    const off = record(matcher, 'g', seen);
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    off();
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT * 4);

    expect(seen).to.deep.equal([]);
    expect(spelled(matcher.sequence.get())).to.equal('g');
    matcher.step(key('g'));
    expect(seen).to.deep.equal(['g g']);
  });
});

describe('a key that does not continue the sequence', () => {
  // the first version discarded the pending `g`, so a bound `g` fired only if
  // nothing was pressed for half a second
  it('should answer the question the deadline was waiting on, at the node reached', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    const claimed = matcher.step(key('x'));

    expect(seen).to.deep.equal(['g']);
    expect(claimed, 'x is bound nowhere, so it is left to the tree').to.equal(false);
    expect(vi.getTimerCount()).to.equal(0);
  });

  it('should commit no ancestor of the node reached', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g a b', seen);

    matcher.step(key('g'));
    matcher.step(key('a'));
    matcher.step(key('x'));

    expect(seen).to.deep.equal([]);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should begin another sequence from the root with the key that ended this one', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g g', seen);
    record(matcher, 'd d', seen);

    matcher.step(key('g'));
    expect(matcher.step(key('d'))).to.equal(true);
    expect(spelled(matcher.sequence.get())).to.equal('d');
    matcher.step(key('d'));

    expect(seen).to.deep.equal(['d d']);
  });

  // `g` committed, its handler fed a `d`, and the outer `d` was taken with the
  // inner one still in the trail: one keystroke left a pending `d d`, and the
  // binding fired with three keys
  it('should take the key from the root with an empty trail whatever a handler fed', () => {
    const { matcher } = build();
    const dd: (readonly Key[])[] = [];
    matcher.bind(parseKeys('g'), () => {
      matcher.step(key('d'));
    });
    record(matcher, 'g g', []);
    matcher.bind(parseKeys('d d'), (keys) => void dd.push(keys));

    matcher.step(key('g'));
    matcher.step(key('d'));

    expect(spelled(matcher.sequence.get()), 'the trail grew').to.equal('d');
    expect(dd).to.deep.equal([]);
  });

  it('should stop at a handler that stopped the router, and claim the key', () => {
    let stopped = false;
    const { matcher } = build({ stopped: () => stopped });
    const seen: string[] = [];
    matcher.bind(parseKeys('g'), () => {
      stopped = true;
      seen.push('g');
    });
    record(matcher, 'g g', seen);
    record(matcher, 'x', seen);

    matcher.step(key('g'));
    // `x` ended the sequence, committed `g`, which stopped the router, so `x`
    // is not then started from the root
    expect(matcher.step(key('x'))).to.equal(true);
    expect(seen).to.deep.equal(['g']);
  });

  it('should skip the handlers after one that stopped the router', () => {
    let stopped = false;
    const { matcher } = build({ stopped: () => stopped });
    const seen: string[] = [];
    matcher.bind(parseKeys('q'), () => {
      stopped = true;
      seen.push('first');
    });
    matcher.bind(parseKeys('q'), () => void seen.push('second'));

    matcher.step(key('q'));

    expect(seen).to.deep.equal(['first']);
  });
});

describe('forgetting a sequence', () => {
  it('should clear on Escape, and claim it', () => {
    const { matcher } = build();
    record(matcher, 'g g', []);

    matcher.step(key('g'));
    expect(matcher.step(key(ESC))).to.equal(true);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should treat Alt-Escape as a different key, which ends the sequence and is left alone', () => {
    const { matcher } = build();
    record(matcher, 'g g', []);

    matcher.step(key('g'));

    expect(matcher.step(key(`${ESC}${ESC}`))).to.equal(false);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should pop one key on Backspace, and not re-arm the shorter binding', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g a', seen);
    record(matcher, 'g a b', seen);

    matcher.step(key('g'));
    vi.advanceTimersByTime(1);
    matcher.step(key('a'));
    expect(spelled(matcher.sequence.get())).to.equal('g a');

    expect(matcher.step(key('\u007f'))).to.equal(true);
    expect(spelled(matcher.sequence.get())).to.equal('g');
    // popped back to `g`, which is a binding as well as a prefix: an explicit undo
    // does not commit it on a deadline
    expect(vi.getTimerCount()).to.equal(0);
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT * 4);
    expect(seen).to.deep.equal([]);
  });

  it('should clear on Backspace when one key is all there is', () => {
    const { matcher } = build();
    record(matcher, 'g g', []);

    matcher.step(key('g'));
    matcher.step(key('\u007f'));

    expect(matcher.sequence.get()).to.deep.equal([]);
  });

  it('should let a continuation the app bound on Escape win over forgetting', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g escape', seen);

    matcher.step(key('g'));
    matcher.step(key(ESC));

    expect(seen).to.deep.equal(['g escape']);
  });

  it('should drop the timer and the keys when cleared', () => {
    const { matcher } = build();
    const seen: string[] = [];
    record(matcher, 'g', seen);
    record(matcher, 'g g', seen);

    matcher.step(key('g'));
    expect(vi.getTimerCount()).to.equal(1);
    matcher.clear();

    expect(vi.getTimerCount()).to.equal(0);
    expect(matcher.sequence.get()).to.deep.equal([]);
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT * 4);
    expect(seen).to.deep.equal([]);
  });

  it('should not publish a change for clearing what is already clear', () => {
    const { matcher } = build();
    const before = matcher.sequence.get();

    matcher.clear();

    expect(matcher.sequence.get()).to.equal(before);
  });

  // `parent` is never cleared by a prune, so a walk to the root cannot say
  it('should treat a pending node whose path was unbound as nothing pending', () => {
    const { matcher } = build();
    const seen: string[] = [];
    const off = record(matcher, 'g g', seen);
    record(matcher, 'd d', seen);

    matcher.step(key('g'));
    off();

    // not claimed by a ghost: Escape is left for whoever wants it
    expect(matcher.step(key(ESC))).to.equal(false);
    expect(matcher.sequence.get()).to.deep.equal([]);
  });
});

describe('bindings', () => {
  it('should stop matching a binding once its disposer ran, and prune what it leaves empty', () => {
    const { matcher } = build();
    const seen: string[] = [];
    const off = record(matcher, 'g g', seen);

    off();
    off();

    expect(matcher.step(key('g'))).to.equal(false);
    expect(seen).to.deep.equal([]);
  });

  it('should not hand a sequence its own completion when it rebinds itself', () => {
    const { matcher } = build();
    const seen: string[] = [];
    matcher.bind(parseKeys('q'), () => {
      seen.push('first');
      record(matcher, 'q', seen, 'late');
    });

    matcher.step(key('q'));

    expect(seen).to.deep.equal(['first']);
  });

  it('should not call a handler twice that unbound itself while the others ran', () => {
    const { matcher } = build();
    const seen: string[] = [];
    let off: () => void = () => {};
    matcher.bind(parseKeys('q'), () => {
      seen.push('first');
      off();
    });
    off = record(matcher, 'q', seen, 'second');

    matcher.step(key('q'));

    expect(seen).to.deep.equal(['first']);
  });
});
