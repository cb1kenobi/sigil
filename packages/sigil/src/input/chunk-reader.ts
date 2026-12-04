/**
 * The chunk reader: where a read ends, what is held across one, and the paste
 * markers that interleave with it.
 *
 * A terminal writes bytes, and a read is whatever the stream happened to hand
 * over -- half of `ESC [ A`, the first byte of a paste, the middle of a reply.
 * This is the part of the router that decides what to do with that: decode what
 * is certainly whole, hold what might not be, wait `ESCAPE_TIMEOUT` for the rest
 * of it, and between a paste's markers hold everything as content. It was nine
 * inner functions and nine `let`s of `createInput()` (SIG-786), and the two halves
 * -- the reader and the paste -- come out as one piece because they cannot be
 * separated: the start marker flushes the key held in front of it, the end
 * marker hands control to handlers before the bytes after it are read, and
 * `closeOut()` is what keeps either from reading past the other.
 *
 * What it needs from the router is seven things and nothing else, and they are
 * the whole of its context: whether the router has stopped, whether the terminal
 * is bracketing a paste, the wrapper a timer's callback goes through, where a
 * throw from a paste goes, what routes a decoded key, what delivers a whole
 * paste, and the reply decoder it asks how to read and tells when a read is
 * done. It is handed them rather than reading them off a closure, which is what
 * makes a reader buildable with a function that records its keys and a fake
 * timer.
 *
 * ```js
 * const reader = createChunkReader({ bracketed: () => true, deliverPaste, failed, replies, route, stopped: () => false, timed: (run) => run });
 * reader.consume('hello \u001b[200~pasted\u001b[201~'); // route() for each key, deliverPaste('pasted')
 * ```
 */

import {
  decodeKeys,
  hasStringEnd,
  type Key,
  isReplyOnItsFace,
  pendingTail,
} from '../components/keys.js';
import { PASTE_END, PASTE_START } from '../terminal/index.js';
import { QUERY_TIMEOUT } from './capabilities.js';
import type { Replies } from './replies.js';

/**
 * How long a partial sequence waits for the rest of itself.
 *
 * The same number, for the same reason, as the one the prompt already uses: a
 * lone Escape is a key rather than a wait with no end, because nothing follows
 * it and so nothing can complete it. Fifty milliseconds because the two failures
 * are not symmetric -- too short types a stray character into somebody's answer,
 * too long makes Escape feel late.
 */
export const ESCAPE_TIMEOUT: number = 50;

/**
 * How long a paste whose end marker has not come waits for its next byte.
 *
 * A bracketed paste is held until `ESC [ 201 ~`, and an end marker can be lost --
 * a tmux detach or a dropped ssh session mid-paste -- which left every later byte,
 * Ctrl-C included, held as content for the life of the process. Past this long
 * with nothing arriving, what was held is handed over as the paste it was and
 * what follows is read as keys again.
 *
 * **Idle time, not a deadline from the start**, because a large paste over a slow
 * link arrives for longer than any fixed figure while its reads stay close
 * together: each read restarts the wait, so a paste is cut only by a stall inside
 * it. A second because the failures are not symmetric, the way `ESCAPE_TIMEOUT`'s
 * are not: too short cuts a real paste and types the rest of it in as keys,
 * where a newline is Enter, and too long only delays getting out of a paste that
 * is already broken. The router already assumes a terminal never stalls
 * `ESCAPE_TIMEOUT` inside one of its own sequences, and this is twenty times
 * that. What it cannot tell apart is a human: a Ctrl-C pressed inside the wait is
 * a byte like any other, so it is held with the paste and restarts the wait, and
 * the way out is the first key pressed after a second of quiet.
 */
export const PASTE_TIMEOUT: number = 1000;

/**
 * How much of a paste whose end marker has not come is held, in UTF-16 code units.
 *
 * The other bound, and the one the timeout cannot be: bytes that keep arriving
 * never go idle, so a stream with no end marker in it would be held without
 * limit. Reaching it hands over what was held, the read that reached it
 * included, and reads what follows as keys.
 *
 * Thirty-two mebibytes, twice the 16 MB paste the router is pinned to hold whole
 * and in linear time, because the figure has to sit well above anything anybody
 * pastes on purpose -- Windows Terminal asks before pasting more than 5 KiB --
 * while still putting a ceiling on memory: 32 MB held as one-byte strings, twice
 * that as two-byte ones, and the join at the end doubles it for a moment.
 */
export const PASTE_LIMIT: number = 32 * 1024 * 1024;

/**
 * How much of an unfinished key sequence is held, in UTF-16 code units.
 *
 * A read that ends where a longer key could still continue is held and joined to
 * the next one, and each read then measures the whole of `held + input` again --
 * so a sequence that stays unfinished across many reads costs time quadratic in
 * its length, with the event loop blocked for all of it: 100,000 `ESC` bytes in
 * 1 KiB reads took 86ms and 1,000,000 took 8s, and a held `ESC [` followed by a
 * million `1`s was 664ms. Only garbage on stdin reaches it, such as binary data
 * written into a raw-mode terminal. Past this many, what was held is read as
 * `ESCAPE_TIMEOUT` would have read it -- the keys it decodes to with nothing
 * more coming, an Alt-Escape for a run of `ESC` and an `unknown` for a CSI --
 * and what follows starts fresh. A held control string is not
 * cut: a reply to a query can be as long as a clipboard, and its search for an
 * end resumes rather than starting again, so it is linear without a bound. That is a bound on the *per-read* cost rather
 * than on the total: no read measures more than this plus what it brought, so a
 * stream of any length is linear in its size.
 *
 * Sixteen kibibytes, far above any key a terminal writes, while a read at the
 * cap measures it in about a tenth of a millisecond. Not `PASTE_LIMIT`'s figure, because a paste is held in a list and
 * never re-read, and this one is read again from its start by every read that is not an unterminated control string.
 */
export const HELD_LIMIT: number = 16 * 1024;

/** What the reader asks of the router that owns it. */
export interface ChunkReaderContext {
  /**
   * Whether the terminal is bracketing a paste: asked of the terminal rather than of the router,
   * on every chunk, because a router built with `paste: false` under an app that turned the mode
   * on still reads a paste.
   */
  bracketed(): boolean;
  /**
   * Hands a whole paste to the router's handlers, the focused element's first.
   *
   * @param text - What was between the markers.
   */
  deliverPaste(text: string): void;
  /** Hands a throw from a paste's delivery to the router's `onError`, or lets it go on as it was. */
  failed(error: unknown): void;
  /**
   * The decoder of the terminal's replies. The reader asks it how to read an OSC or DCS
   * introducer right now and whether a query is outstanding, and tells it when a read is done.
   */
  replies: Replies;
  /** Routes a decoded key: a reply or a mouse report is claimed there, anything else dispatched. */
  route(key: Key): void;
  /** Whether the router has been stopped, which is asked between keys and between chunks. */
  stopped(): boolean;
  /** Wraps the callback a timer will run, so a throw nothing awaits has somewhere to go. */
  timed(run: () => void): () => void;
}

/** The reader, and the handful of things the router asks of it. */
export interface ChunkReader {
  /**
   * Reads a chunk: decodes what is whole, holds what might not be, and holds a paste whole.
   *
   * @param input - The bytes.
   */
  consume(input: string): void;
  /** Drops what is held and the timer waiting on it, which is what `stop()` does to it, after the listeners come off. */
  discard(): void;
  /** Ends the paste being held, without a flush: what it held is the caller's. */
  endPaste(): void;
  /** Whether a partial key or reply is held, for the probe that asks whether keys are in flight. */
  readonly holding: boolean;
  /**
   * Called when the last outstanding query settles, by whatever means: a control string held
   * on its behalf goes back on the key timeout.
   */
  idle(): void;
}

/**
 * Builds a reader with nothing held and no paste open.
 *
 * @param context - What the router lends it.
 * @returns The reader.
 */
export function createChunkReader(context: ChunkReaderContext): ChunkReader {
  const { failed, replies, timed } = context;

  /** Reads a chunk, holding a partial sequence or a partial paste. */
  let held = '';
  /**
   * The last few characters of `held`, which is all a paste marker or a string
   * terminator can straddle. Kept beside it so that neither has to read `held`
   * to find them, which for a long held tail is the cost this exists to avoid.
   */
  let heldEdge = '';
  /**
   * Whether `held` is a control string with no end yet, and how it was read: the
   * `strings` option it was read with, since a different one is a different reading.
   */
  let heldString: { strings: boolean } | undefined;
  /** When `held` began waiting on `QUERY_TIMEOUT` with no query outstanding, if it is. */
  let replyHeldAt: number | undefined;
  /** The paste being held, as the reads it arrived in, joined once at the end. */
  let pasting: string[] | undefined;
  /** The last few characters of `pasting`, which is all an end marker can straddle. */
  let pasteTail = '';
  /** How many characters `pasting` holds, which is what `PASTE_LIMIT` is asked of. */
  let pastedLength = 0;
  /** Releases a paste nothing has added to for `PASTE_TIMEOUT`. */
  let pasteTimer: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flushPaste(text: string): void {
    try {
      context.deliverPaste(text);
    } catch (error) {
      failed(error);
    }
  }

  /**
   * Ends the paste being held, without a flush: what it held is the caller's.
   *
   * Every path in and out of a paste goes through this, so the timer, the tail and
   * the length are reset together or not at all: a path that reset two of them left
   * the third to the next paste.
   */
  function endPaste(): void {
    clearTimeout(pasteTimer);
    pasteTimer = undefined;
    pasting = undefined;
    pasteTail = '';
    pastedLength = 0;
  }

  /**
   * Hands over a paste whose end marker has not come, and reads what follows as keys.
   *
   * Reached from the idle timeout, the size cap, and `closeOut()`. What was held
   * is delivered as the paste it was -- it was bracketed, so it is content however
   * it ended -- and the paste is over *before* it is flushed, so a handler that
   * feeds a key reaches the keys rather than the paste. An end marker that turns up
   * late is then a key sequence like any other, and decodes as an inert `unknown`.
   */
  function releasePaste(): void {
    // unreachable today, and kept rather than dropped: `stop()` clears the timer
    // through `endPaste()` and every synchronous caller has asked already. A timer
    // that outlived its paste is the defect review round 1 found, and the day one
    // does again this is what keeps it from flushing into a stopped router
    if (context.stopped()) {
      return;
    }
    const text = pasting?.join('') ?? '';
    endPaste();
    flushPaste(text);
  }

  /**
   * Closes whatever is still open before the router reads past a paste marker.
   *
   * Both markers hand control to handlers before the bytes after them are read:
   * the start marker flushes the key held in front of it, and the end marker
   * delivers the paste. Any of those handlers can `feed()`, which is read on the
   * spot, so what the bytes after the marker meet is whatever the feed left open:
   * an unfinished paste took them as its content -- Ctrl-C included -- and a held
   * partial key joined them into a key nobody pressed. So both markers ask this,
   * and it closes both, over and over, because closing one runs handlers too: a
   * paste left open is released as its own paste, since held text is delivered,
   * and a held key is flushed as `ESCAPE_TIMEOUT` would flush it, since the bytes
   * after the marker are not its continuation. One function rather than a guard
   * per site, because two review rounds found this shape at four (SIG-402).
   */
  function closeOut(): void {
    while (!context.stopped()) {
      if (pasting !== undefined) {
        releasePaste();
      } else if (held !== '') {
        clearTimeout(timer);
        expire();
      } else {
        return;
      }
    }
  }

  function consume(input: string): void {
    // a stopped router reads nothing, which was not true and had a cost: `stop()`
    // clears the held tail and the escape timer, and then `consume()` carried on
    // through the rest of the chunk it was part way through and armed a new one.
    // A Ctrl-C binding that stops the router is the ordinary way to reach it, and
    // what it left behind was a timer firing into a router with no listeners,
    // dispatching to the bindings `stop()` does not remove
    if (context.stopped()) {
      return;
    }

    let rest = input;

    // and the loop asks again, because the chunk it is part way through may be
    // what stops it: a Ctrl-C binding that calls `stop()` is the ordinary way
    while (!context.stopped() && rest !== '') {
      if (pasting !== undefined) {
        // looked for across the join *and* in this chunk, because a marker
        // splits like anything else: a read that ends `ESC [ 20` and one that
        // starts `1 ~` is a paste that ends, and asking each chunk on its own
        // made it a paste that never did -- every later key, Ctrl-C included,
        // became content for the life of the process. Only the held tail is
        // searched rather than the whole paste, and the reads are kept as a list
        // rather than a string: `pasting + rest` followed by `indexOf` makes V8
        // flatten the whole paste on every read, so a paste arriving in many
        // reads cost the square of its size -- 8 MB in 1022-byte reads was 2.3s
        const window = pasteTail + rest;
        const end = window.indexOf(PASTE_END);
        if (end === -1) {
          pasting.push(rest);
          pasteTail = window.slice(-(PASTE_END.length - 1));
          pastedLength += rest.length;
          // and the paste is bounded twice, because an end marker can be lost: a
          // tmux detach or a dropped ssh session mid-paste, or a stray start
          // marker with no paste behind it. Without either bound every later
          // byte, Ctrl-C included, was content for the life of the process. The
          // cap is for bytes that keep coming, which never go idle; the timeout
          // is for bytes that stopped, and it is idle time rather than a
          // deadline, so a paste arriving slowly in many reads is not cut.
          // `PASTE_TIMEOUT` and `PASTE_LIMIT` have the figures
          if (pastedLength >= PASTE_LIMIT) {
            releasePaste();
            return;
          }
          clearTimeout(pasteTimer);
          pasteTimer = setTimeout(timed(releasePaste), PASTE_TIMEOUT);
          return;
        }
        // the marker cannot lie wholly inside the tail, which is shorter than it,
        // so it ends in this chunk and what follows it is this chunk's
        // and over before it is handed over, as a release is, so what a handler
        // feeds is read as keys rather than added to a paste already delivered
        const content = pasting.join('') + rest;
        endPaste();
        flushPaste(content.slice(0, content.length - (window.length - end)));
        closeOut();
        rest = window.slice(end + PASTE_END.length);
        continue;
      }

      // only a terminal that was asked to bracket a paste brackets one, so a
      // start marker on a stdin nobody asked is a key sequence like any other --
      // it decodes as `unknown` -- rather than an instruction to hold every byte
      // after it. Asked of the terminal rather than of this router, because the
      // question is whether the terminal is bracketing: a router built with
      // `paste: false` under an app that turned the mode on still reads a paste
      if (!context.bracketed()) {
        break;
      }

      // and the opening marker's first half is in `held`, since every prefix of
      // `ESC [ 200 ~` is a key that might not be whole and `keys()` keeps it for
      // the next read. Searching the chunk alone typed the marker in as keys and
      // the paste after it, which is what bracketing exists to prevent. Taken
      // out of `held` only when a marker really is there, so a tail that starts
      // nothing goes back through `keys()` exactly as it would have
      //
      // Looked for in the last few characters of `held` and the chunk, rather than
      // in all of them: a marker that was whole inside `held` was found by the read
      // that brought it, so only one that straddles the join is new. Searching the
      // lot flattened the held string and read it again on every read, which for a
      // control string that never ends is the square of its length (SIG-550)
      const lead = held === '' ? '' : heldEdge;
      const found = (lead + rest).indexOf(PASTE_START);
      if (found === -1) {
        break;
      }
      const joined = held + rest;
      const start = held.length - lead.length + found;

      held = '';
      // and read as final: an unfinished tail before the marker is not the start
      // of anything any more. A terminal writes a paste whole and between its
      // own sequences, so the marker is the proof that nothing more of the key is
      // coming -- the answer `ESCAPE_TIMEOUT` would have reached, reached early.
      // Held across the paste instead, it joined what followed it, so `ESC [ [`,
      // a paste and `A` read as an F1 nobody pressed, after the paste. Read
      // rather than dropped, because it is a key somebody pressed: an Escape
      // just before a paste is still an Escape, in front of the paste
      keys(joined.slice(0, start), true);
      // and whatever a handler fed while those keys were routed is closed too
      closeOut();
      // any of that may have reached a handler that stopped the router, and a
      // paste begun after that would arm a timer into a router with no listeners
      if (context.stopped()) {
        return;
      }
      pasting = [];
      rest = joined.slice(start + PASTE_START.length);
      // the wait starts at the marker rather than at the first content, because a
      // read that ends on the marker brings nothing else to start it
      pasteTimer = setTimeout(timed(releasePaste), PASTE_TIMEOUT);
    }

    if (!context.stopped() && pasting === undefined && rest !== '') {
      keys(rest);
    }
  }

  /**
   * Decodes what is certainly whole and holds what might not be.
   *
   * `pendingTail()` says how much of a chunk's tail could still be the start
   * of a longer key, measured by the same reader `decodeKeys()` uses so the two
   * cannot disagree about where the last key begins. Held here rather than
   * inside the dispatch, because a second chunk landing while the first is being
   * handled would otherwise be joined to a stale remainder.
   *
   * @param input - The bytes.
   * @param final - Whether these bytes are known to be whole, which a paste's
   *   start marker after them in the same read proves: then nothing is held, and
   *   an unfinished tail is read now the way `ESCAPE_TIMEOUT` would read it.
   */
  function keys(input: string, final = false): void {
    clearTimeout(timer);
    timer = undefined;
    // nothing held, so no reply is being waited on: the next one's wait is its own
    if (held === '') {
      replyHeldAt = undefined;
    }

    // the same options to both, which is the whole reason `pendingLength()`
    // exists: two readers of one chunk that disagree about where the last key
    // starts is the bug it was written against, and `strings` is a second way
    // for them to disagree
    let opts = final ? { ...replies.decoding(), final: true } : replies.decoding();
    const joined = held + input;
    // and decided before anything is routed, because a handler among these keys
    // can `feed()`: a tail held while it ran was joined to what it fed, so the
    // bytes before a start marker, which the marker proves complete, made `ESC`
    // and a fed `A` into Alt-A, and `ESC [` and a fed `200~` into a paste nobody
    // bracketed (review round 3)
    let length = 0;
    let isString = false;
    if (final) {
      // nothing is held, so there is nothing to measure
    } else if (
      heldString !== undefined &&
      held !== '' &&
      heldString.strings === (opts.strings === true) &&
      !hasStringEnd(heldEdge.slice(-1) + input, 0)
    ) {
      // a control string that was unterminated and still is. Measured again from
      // its start, a payload that never ends costs the square of its length, so
      // only what arrived since is asked about -- with the last byte of what was
      // held in front, because an `ESC \` can split between reads. The reading is
      // the one `pendingTail()` would give: the walk over a held string is one
      // pending read from its first byte to its last, so the same bytes under the
      // same `strings` read the same, and the answer is the whole of `joined`
      length = joined.length;
      isString = true;
    } else {
      ({ length, string: isString } = pendingTail(joined, opts));
    }
    // and a tail longer than `HELD_LIMIT` is not held. Every read measures what
    // is held again from its start -- a control string excepted, below -- so one
    // that never finishes costs the square of its length. It is read as final, which is the reading `expire()` gives
    // a tail nothing followed: the whole of `joined` again, because only its
    // last read differs, and the bytes after the cut start a key of their own.
    // Not a control string, though: a reply to a query can be long -- an OSC 52
    // clipboard read is the size of the clipboard -- and cutting one types its
    // payload into the focused field, which is the route `armExpiry()` refuses
    // to give a held reply. Those are left held, and the search for their end
    // resumes where it stopped rather than starting again (SIG-550)
    if (length > HELD_LIMIT && !isString) {
      length = 0;
      opts = { ...replies.decoding(), final: true };
    }
    const ready = length === 0 ? joined : joined.slice(0, joined.length - length);
    const tail = length === 0 ? '' : joined.slice(joined.length - length);
    // the end of what is held, taken from the end of the old edge and the chunk
    // rather than from `tail`, which would read the whole of a long one
    heldEdge =
      length === 0
        ? ''
        : ((held === '' ? '' : heldEdge) + input).slice(-Math.min(length, PASTE_START.length - 1));
    // a read that decoded anything ended whatever was being waited on, so the tail
    // it leaves is a new reply's and not the old one's continuation
    if (ready !== '') {
      replyHeldAt = undefined;
    }
    held = tail;
    heldString = length > 0 && isString ? { strings: opts.strings === true } : undefined;

    for (const key of decodeKeys(ready, opts)) {
      // asked between keys as well as at the entry, because one of them may be
      // the Ctrl-C that stops the router: `feed('\u0003hello')` went on routing
      // `hello` to bindings `stop()` does not remove
      if (context.stopped()) {
        return;
      }
      context.route(key);
    }

    // and `held` has to still be the tail *this* call computed. A handler reached
    // from the routing above can call `feed()`, which runs this whole function
    // again and leaves its own remainder behind -- so arming from `joined` there
    // arms a second timer over bytes this call never saw. Measured, before any of
    // it was true on purpose: a binding that feeds a trailing `ESC` mid-chunk
    // left **two** timers armed where one is correct, which is what the comment
    // in `armExpiry()` called unreachable. The wasted timer is the lesser half.
    // The one that matters is a held control *string*: where the inner remainder
    // is one and this chunk's was not, `pendingIsString(joined)` is false and the
    // second timer is the key deadline over a held reply, which is the one thing
    // `armExpiry()` exists to refuse. Where the two differ the inner call has
    // already armed for what is really held, or correctly declined to
    if (held !== '' && held === tail) {
      armExpiry(isString);
    }
    replies.settleSatisfied();
  }

  /**
   * Arms the wait for the rest of what is held, unless a reply owns the wait.
   *
   * `ESCAPE_TIMEOUT` is fifty milliseconds because what follows a half-arrived
   * `ESC [` may be the Ctrl-C somebody is pressing to get out, and a key held
   * longer than that is a key that feels lost. None of that is true of a
   * half-arrived *reply*: it is not a key, nobody is waiting on it, and the thing
   * that should end the wait is the query's own deadline. Flushing one on the key
   * timeout instead leaves its payload to arrive as a chunk with no introducer in
   * front of it -- `11;rgb:1111/2222/3333` typed into somebody's answer, by the
   * one route the framing does not close.
   *
   * So a held control string with a query outstanding is not put on a timer at
   * all, and the decoder's `idle()` flushes whatever is left when the last query
   * goes. A held *key* is untouched, which is what keeps that Ctrl-C at fifty milliseconds.
   * With no query outstanding a tail that is a reply on its face still waits
   * `QUERY_TIMEOUT` rather than `ESCAPE_TIMEOUT` (`expiryFor()`).
   *
   * @param isString - Whether what is held is a control string, which `keys()`
   *   already knows from the read that held it.
   */
  function armExpiry(isString: boolean): void {
    // there is never a timer already armed to clear here, and the three things
    // that make that true are the deferred settle, `keys()` clearing on the way
    // in, and `idle()` arming only where nothing is armed. The fourth was a
    // **false** claim until it was measured: this comment said nothing at all
    // could arm one before this runs, and a handler that calls `feed()` from
    // inside the routing does -- so the guard for that is in `keys()`, which
    // declines to arm where `held` is no longer the tail it computed, and its
    // comment has what that cost. A `clearTimeout()` was written
    // here first, for the order this had before -- settling inside the routing
    // armed a timer that this one then assigned over, orphaning it -- and it is
    // gone because nothing can reach it, which is a thing to know before somebody
    // moves the settle back
    if (replies.outstanding && isString) {
      return;
    }
    timer = setTimeout(timed(expire), expiryFor(held));
  }

  /**
   * How long to wait for the rest of what is held, with no query to wait on.
   *
   * `QUERY_TIMEOUT` for a tail that is a reply on its face, `ESCAPE_TIMEOUT` for
   * anything else. The query that would have owned the wait is gone -- its
   * deadline passed, which a slow link can exceed -- but a reply can still be
   * half way along the wire, and flushing one on the key deadline types the other
   * half into somebody's answer (SIG-403). What qualifies is what the decoder
   * claims as a control string with nothing outstanding: `ESC ]` and a digit, or
   * `ESC P` and `>` or a digit, behind any run of `ESC`. Nobody types those, so
   * the longer wait is no Escape held back, bar `ESC ]` or `ESC P` and a digit
   * typed straight after an Alt key, which waits the one deadline. `ESC ]` alone, or followed by
   * anything else, is Alt-] and keeps fifty milliseconds, which is the recorded
   * refusal of a grace period after a probe still standing for keys.
   *
   * @param tail - What is held.
   */
  function expiryFor(tail: string): number {
    if (!isReplyOnItsFace(tail)) {
      return ESCAPE_TIMEOUT;
    }
    // counted from when the tail was first waited on and not from the last read,
    // which `keys()` restarts: an unterminated string absorbs every byte after it
    // and is exempt from `HELD_LIMIT`, so a deadline renewed by each read would be
    // held open by ordinary typing and swallow it, Ctrl-C included, until a pause
    // of the full deadline. The wait is bounded; what arrives meanwhile is in the
    // flushed string, which is the cost of a reply that never ended
    // `performance.now()` because it only moves forward: a wall clock stepped back
    // would make the elapsed time negative and the wait longer than the deadline,
    // which is the unbounded hold this exists to remove
    const now = performance.now();
    replyHeldAt ??= now;
    return Math.min(QUERY_TIMEOUT, Math.max(0, QUERY_TIMEOUT - (now - replyHeldAt)));
  }

  /** Nothing followed it, so what is held is a key rather than a beginning. */
  function expire(): void {
    timer = undefined;
    const rest = held;
    held = '';
    // `final`, because this is the one reading that knows nothing followed: a
    // held `ESC [` or `ESC O` is the Alt key it was rather than `unknown`. Only
    // here -- `keys()` reads with more possibly on its way, which is what holds
    // a split arrow key long enough to become one
    for (const key of decodeKeys(rest, { ...replies.decoding(), final: true })) {
      if (context.stopped()) {
        return;
      }
      context.route(key);
    }
    // unreachable today, and kept rather than dropped. A held tail is by
    // definition a read that did not finish, so a *whole* reply cannot be in one
    // -- and the day that stops being true, the alternative to this line is a
    // query that waits out its deadline over an answer it was already handed
    replies.settleSatisfied();
  }

  return {
    consume,

    discard(): void {
      clearTimeout(timer);
      timer = undefined;
      held = '';
    },

    endPaste,

    get holding(): boolean {
      return held !== '';
    },

    // the last query going is what puts a control string held on its behalf back
    // on the key timeout, where it is re-read with `strings` off and an `ESC ]`
    // becomes the Alt-] it always was. Armed rather than flushed, because flushing
    // would dispatch keys from inside the handling of a reply
    idle(): void {
      if (held !== '' && timer === undefined) {
        // the wait on a reply starts when nothing else was waiting on it
        replyHeldAt = undefined;
        timer = setTimeout(timed(expire), expiryFor(held));
      }
    },
  };
}
