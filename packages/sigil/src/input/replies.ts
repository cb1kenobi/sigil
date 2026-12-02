/**
 * The terminal's replies: the queries waiting on one, and the claiming of what
 * arrives.
 *
 * A reply comes back on the same stream as the keys, byte for byte like one
 * where the shapes overlap -- `CSI 1 ; 2 R` is a cursor position and also Shift-F3,
 * and `ESC ]` is the start of an OSC reply and also Alt-] -- so what decides is
 * whether anybody asked. That is this module's whole subject: the set of
 * outstanding queries, the deadline each one has, and the rule that says whether a
 * decoded sequence is the answer to one of them or a key. It was the middle of
 * `createInput()` (SIG-398), reachable only through a router with a stream behind
 * it, so a rule as particular as "a cursor report is a reply only while a cursor
 * request is outstanding" had no test that did not also build the rest.
 *
 * What it is **not** is the chunk reader. The held tail, the escape timer and the
 * paste markers decide where a read ends, and they stay in the router beside the
 * paste they are interleaved with: this takes a decoded sequence and answers
 * whether it was a reply. The reader asks it two questions -- how to decode right
 * now, and whether any query is outstanding -- and is told one
 * thing back, which is when the last query went.
 *
 * ```js
 * const replies = createReplies({ idle, stopped: () => false, write });
 * const answer = replies.query({ write: DA1, until: (reply) => reply.kind === 'device' });
 * replies.take('\u001b[?62;c'); // true: it was a reply, and not a key
 * ```
 */

import type { DecodeOptions } from '../components/keys.js';
import {
  type CapabilityReply,
  isCapabilityResponse,
  parseCapabilityResponse,
  QUERY_TIMEOUT,
  type QueryOptions,
} from './capabilities.js';

/** What the decoder asks of the router that owns it. */
export interface ReplyContext {
  /**
   * Called when the last outstanding query settles, by whatever means.
   *
   * A control string held on a query's behalf has nothing left to wait for, so
   * the reader puts it back on the key timeout. Told rather than asked, because
   * it is the reader's tail and its timer to touch: flushing from inside the
   * handling of a reply would dispatch keys from there.
   */
  idle(): void;
  /** Whether the router has been stopped: a stopped one writes nothing and waits for nothing. */
  stopped(): boolean;
  /** Writes a query. `false` is the far end gone, which is not an error. */
  write(bytes: string): boolean;
}

/** The queries outstanding, and the rule for what a reply is. */
export interface Replies {
  /** Whether a query is outstanding, which is when a control string is held for it. */
  readonly outstanding: boolean;
  /**
   * How the key decoder should read an OSC or DCS introducer right now.
   *
   * `ESC ]` is both the OSC introducer and Alt-], and only a reader that has
   * asked the terminal a question knows which. So this is on exactly while one is
   * outstanding, which closes a reply whose read split between the introducer and
   * its payload and costs Alt-] only inside that window.
   */
  decoding(): DecodeOptions;
  /**
   * Asks the terminal a question and collects what it says back.
   *
   * @param opts - What to write, how long to wait, and when to stop early.
   * @returns The replies, whatever arrived. A deadline or a far end that is gone resolves; only a
   *   write that throws rejects.
   */
  query(opts: QueryOptions): Promise<CapabilityReply[]>;
  /** Settles every query the chunk just satisfied. */
  settleSatisfied(): void;
  /** Settles every query with what it has, for a router that is going away. */
  settleAll(): void;
  /**
   * Offers a decoded sequence to whatever is waiting for a reply.
   *
   * @param sequence - Exactly what the terminal sent.
   * @returns Whether it was a reply, and so must not be dispatched as a key.
   */
  take(sequence: string): boolean;
}

/**
 * Builds a decoder with nothing outstanding.
 *
 * @param context - What the router lends it.
 * @returns The decoder.
 */
export function createReplies(context: ReplyContext): Replies {
  /**
   * Every query still waiting for its reply.
   *
   * A set rather than one, because a probe and a cursor request may legitimately
   * be outstanding at once and each wants its own deadline. A reply is offered to
   * all of them: matching by shape rather than by which query was written is the
   * rule the batched probe already follows, since a terminal that does not
   * understand one query answers nothing for it and position says nothing.
   */
  interface Pending {
    cursor: boolean;
    replies: CapabilityReply[];
    settle(): void;
    timer: ReturnType<typeof setTimeout> | undefined;
    until: QueryOptions['until'];
  }

  const pending = new Set<Pending>();

  /**
   * Queries whose `until` fired, settled once the whole chunk has been read.
   *
   * Settling inside the routing is what the sentinel made expensive: DA1 is
   * written last, so its reply normally arrives last -- but a terminal that
   * reorders, or a multiplexer that answers for itself first, can put the DA1 in
   * front of a reply in the *same chunk*, and a probe that settled on the spot had
   * already stopped collecting by the time the next key was routed. The reply was
   * then dropped rather than read, since `takeReply()` claims it either way. So a
   * satisfied query waits for the end of the chunk, which costs nothing and is
   * what "matched by shape rather than by position" was supposed to mean.
   */
  const satisfied = new Set<Pending>();

  /** Settles every query the chunk just satisfied. */
  function settleSatisfied(): void {
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const it of [...satisfied]) {
      it.settle();
    }
    satisfied.clear();
  }

  /**
   * How the decoder should read an OSC or DCS introducer right now.
   *
   * `ESC ]` is both the OSC introducer and Alt-], and only a reader that has
   * asked the terminal a question knows which. So this is on exactly while one is
   * outstanding, which closes a reply whose read split between the introducer and
   * its payload and costs Alt-] only inside that window.
   */
  function decoding(): DecodeOptions {
    return { strings: pending.size > 0 };
  }

  /**
   * Offers a decoded sequence to whatever is waiting for a reply.
   *
   * @param sequence - Exactly what the terminal sent.
   * @returns Whether it was a reply, and so must not be dispatched as a key.
   */
  function takeReply(sequence: string): boolean {
    const found = parseCapabilityResponse(sequence);
    if (!found) {
      return false;
    }

    // a cursor position report is byte for byte Shift-F3 under xterm's
    // `modifyFunctionKeys`, so it is a reply only while somebody asked for one.
    // Everything else `isCapabilityResponse()` claims is a shape no keyboard
    // produces and is a reply whether or not it was asked for
    if (!isCapabilityResponse(sequence)) {
      let wanted = false;
      for (const it of pending) {
        if (it.cursor) {
          wanted = true;
          break;
        }
      }
      if (!wanted) {
        return false;
      }
    }

    // over a copy and a membership check, which is the rule every handler set
    // here follows: `until` may settle a query, and settling removes it
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const it of [...pending]) {
      if (!pending.has(it)) {
        continue;
      }
      it.replies.push(found);
      let done: boolean;
      try {
        done = it.until?.(found, it.replies) === true;
      } catch {
        // a predicate that throws ends its own probe rather than the process.
        // This runs inside the stream's `data` listener, so letting it escape is
        // an uncaught exception -- and it would leave the query outstanding with
        // its deadline armed and the decoder still reading an `ESC ]` as an
        // answer. The caller gets what arrived, which is what a deadline would
        // have given it anyway
        done = true;
      }
      if (done) {
        satisfied.add(it);
      }
    }

    // dropped where nobody was waiting, rather than dispatched. A reply that
    // arrived late, or one the terminal sent unasked, is still not a key -- and
    // putting it in somebody's answer is the failure this whole path is for
    return true;
  }

  function query(opts: QueryOptions): Promise<CapabilityReply[]> {
    return new Promise<CapabilityReply[]>((resolve) => {
      // a router that has been stopped writes nothing and waits for nothing:
      // there is nobody left reading stdin, so the reply could only ever be
      // the timeout. Resolved rather than rejected, for the reason the
      // interface gives
      if (context.stopped()) {
        resolve([]);
        return;
      }

      // written before anything is armed, which reads backwards and is the
      // point. `terminal.write()` swallows the far end going away and returns
      // `false`, and it *throws* for a fault that is not that -- so a write
      // inside the arming would reject this promise with a deadline still
      // running and the decoder still reading an `ESC ]` as an answer. Nothing
      // is registered until the question has actually been asked, so the one
      // thing a failed write can cost is the answer. There is no synchronous
      // reply to race: a terminal answers on a later turn of the loop, and a
      // harness that feeds bytes does it after this call returns
      if (!context.write(opts.write)) {
        // the far end is gone, so waiting out the deadline is a frame held up
        // for an answer that cannot arrive
        resolve([]);
        return;
      }

      const it: Pending = {
        cursor: opts.cursor === true,
        replies: [],
        settle(): void {
          // idempotent, because three things settle a query -- the reply, the
          // deadline, and the router stopping -- and two of them can race
          if (!pending.delete(it)) {
            return;
          }
          if (it.timer) {
            clearTimeout(it.timer);
            it.timer = undefined;
          }
          // a control string held on this query's behalf has nothing left to
          // wait for, so it goes back on the key timeout -- where it is
          // re-read with `strings` off and an `ESC ]` becomes the Alt-] it
          // always was. Armed rather than flushed here, because flushing
          // would dispatch keys from inside the handling of a reply
          if (pending.size === 0) {
            context.idle();
          }
          resolve(it.replies);
        },
        timer: undefined,
        until: opts.until,
      };

      pending.add(it);
      it.timer = setTimeout(
        () => {
          it.timer = undefined;
          it.settle();
        },
        Math.max(0, opts.timeout ?? QUERY_TIMEOUT)
      );
      // a timer nothing is waiting for must not be what keeps the process
      // alive: a CLI whose last frame has been painted should exit, and a probe
      // is by construction something nobody is blocking on
      it.timer.unref?.();
    });
  }

  /** Settles every query with what it has, and forgets which were satisfied. */
  function settleAll(): void {
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const it of [...pending]) {
      it.settle();
    }
    satisfied.clear();
  }

  return {
    decoding,
    get outstanding() {
      return pending.size > 0;
    },
    query,
    settleAll,
    settleSatisfied,
    take: takeReply,
  };
}
