/**
 * What a reply streaming into a long conversation costs: the time of each piece
 * that lands, with a transcript of 30, 300 or 1,000 earlier replies behind it.
 *
 *   pnpm build && node examples/chat/scripts/benchmark.js
 *   node examples/chat/scripts/benchmark.js --replies 30,300,1000 --pieces 300
 *
 * The workload is the chat itself, `src/root.ui.ts`, run by `runApp()` over a terminal
 * that only counts -- `measureFrames()` of the system monitor's stress benchmark, which
 * is the harness SIG-290 wrote and the one this reuses. What is the chat's own is how it
 * is brought to a long conversation and how a piece is made to arrive:
 *
 * - **The conversation is typed.** Each earlier reply is a message sent through the line
 *   editor and answered by the real `streamReply()`, with the canned Markdown the example
 *   ships (a code block, a shell snippet, a JSON block, a table, a list, a quote), so every
 *   bubble is built the way a live one is and nothing is a stand-in.
 * - **A piece arrives when it is told to.** `streamReply()` waits `pace` milliseconds
 *   between pieces by `setTimeout()`. Here the pace is one number nothing else uses, and
 *   a timer of exactly that length is the harness's: while the conversation is being built
 *   it fires at once, so 1,000 replies take seconds and not minutes, and while it is being
 *   measured it is held until the loop asks for the next piece. So a measured piece is one
 *   `step()` and one `frame()`, with no clock in between.
 * - **A piece costs `step()` plus `frame()`.** `streamReply()`'s piece is appended to the
 *   reply's `State`, and the effect that draws the Markdown again may run when it is set
 *   or in the frame, so the time is both, added: from the moment the piece is let go to
 *   the moment the frame that shows it has been written.
 *
 * Imports `@ttylabs/sigil` by name, so it measures `dist/` -- what ships.
 */

import { measureFrames, percentile } from '../../system-monitor/stress/measure.js';
import { EnvironmentContext } from '../src/chat.ts';
import { App, stylesheet } from '../src/root.ui.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { cpus, totalmem } from 'node:os';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    columns: { default: '100', type: 'string' },
    pieces: { default: '300', type: 'string' },
    replies: { default: '0,30,300,1000', type: 'string' },
    rows: { default: '40', type: 'string' },
  },
});

/**
 * The pace the assistant is given. A timer of exactly this many milliseconds is the
 * harness's, so it has to be a number no other timer in the app asks for.
 */
const PACE = 7777;

/** What is asked, in turn: each of the assistant's canned replies, and the two generic ones. */
const ASKS = [
  'hello',
  'show me some code',
  'how do I install it from a shell',
  'what does a json config look like',
  'compare the three in a table',
  'tell me something',
  'tell me something else',
];

/** Milliseconds, to two places. */
const ms = (n) => n.toFixed(2);

/** The share of the pieces that took longer than a frame at 60 a second, as a percentage. */
const over = (pieces) =>
  `${((pieces.filter((piece) => piece > 1000 / 60).length / pieces.length) * 100).toFixed(0)}%`;

/** One turn of the event loop, after every microtask has had its go. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Takes over the timers that are `PACE` long, until `restore()`.
 *
 * @returns {{ held: (() => void) | undefined, immediate: boolean, outstanding: number,
 *   restore: () => void, scheduled: number }}
 */
function takeOver() {
  const real = globalThis.setTimeout;
  const gate = {
    held: undefined,
    immediate: true,
    outstanding: 0,
    restore: () => {
      globalThis.setTimeout = real;
    },
    scheduled: 0,
  };
  // a handle `clearTimeout()` accepts and that does nothing, which the assistant's own
  // `sleep()` calls when it is done waiting
  const handle = () => ({ hasRef: () => false, ref() {}, unref() {} });
  globalThis.setTimeout = Object.assign((fn, delay, ...args) => {
    if (delay !== PACE) {
      return real(fn, delay, ...args);
    }
    gate.scheduled++;
    gate.outstanding++;
    const fire = () => {
      gate.outstanding--;
      fn();
    };
    if (gate.immediate) {
      setImmediate(fire);
    } else {
      gate.held = fire;
    }
    return handle();
  }, real);
  return gate;
}

/**
 * The chat with `replies` earlier replies behind it, and a way to let one piece of the next
 * through.
 *
 * @param {number} replies
 */
function createWorkload(replies) {
  const gate = takeOver();
  const env = { directory: process.cwd(), historyFile: undefined, pace: PACE };
  /** @type {import('node:stream').PassThrough} */
  let stdin;
  let asked = 0;
  /** How long each `step()` took to let a piece through, which the frame's own time is added to. */
  const steps = [];

  /** Types the next question and Enter. */
  const ask = async () => {
    stdin.write(ASKS[asked++ % ASKS.length]);
    await tick();
    stdin.write('\r');
  };

  /** Waits for `test`, a turn of the loop at a time, and says so if it never comes. */
  const until = async (test, what) => {
    for (let i = 0; i < 100_000; i++) {
      if (test()) {
        return;
      }
      await tick();
    }
    throw new Error(`Timed out waiting for ${what}`);
  };

  return {
    restore: gate.restore,
    steps,
    App: () => provideContext(EnvironmentContext, env, App),
    sheets: [stylesheet],

    async ready(handle) {
      stdin = handle.stdin;
      for (let i = 0; i < replies; i++) {
        const before = gate.scheduled;
        await ask();
        // a reply has started, and then no timer is waiting: all of it has been appended
        await until(() => gate.scheduled > before, `reply ${i + 1} to start`);
        await until(() => gate.outstanding === 0, `reply ${i + 1} to finish`);
      }
      gate.immediate = false;
    },

    async step() {
      if (gate.held === undefined) {
        // the reply that was arriving is finished: a message starts the next one, and its
        // first piece is what this step lets through, so a new bubble is in the number
        await ask();
        await until(() => gate.held !== undefined, 'a reply to start');
      }
      const release = gate.held;
      gate.held = undefined;
      const t0 = performance.now();
      release?.();
      // the piece is appended, and the effect that draws it again may run, in the turns
      // this lets go by
      await tick();
      steps.push(performance.now() - t0);
    },
  };
}

console.log(
  `node ${process.version}, ${process.platform} ${process.arch}, ${cpus()[0]?.model ?? 'unknown cpu'}, ` +
    `${cpus().length} cores, ${(totalmem() / 1024 ** 3).toFixed(0)} GiB`
);
console.log(`${values.columns}x${values.rows}, ${values.pieces} pieces after 30 to warm up\n`);
console.log(
  'earlier   elements   piece p50   p95     max     over 16.7   frame p50   step p50   bytes p50   changed p50   resolved p50'
);

for (const replies of values.replies.split(',').map(Number)) {
  const workload = createWorkload(replies);
  let frames;
  try {
    ({ frames } = await measureFrames(workload, {
      columns: Number(values.columns),
      frames: Number(values.pieces),
      rows: Number(values.rows),
    }));
  } finally {
    workload.restore();
  }
  const steps = workload.steps.slice(-frames.length);
  const pieces = frames.map((frame, i) => frame.ms + (steps[i] ?? 0));
  const stat = (pick) =>
    percentile(
      frames.map((frame) => pick(frame)),
      50
    );
  console.log(
    `${String(replies).padStart(7)}   ${String(frames.at(-1)?.stats?.elements).padStart(8)}   ` +
      `${ms(percentile(pieces, 50)).padStart(9)}   ${ms(percentile(pieces, 95)).padStart(5)}   ` +
      `${ms(Math.max(...pieces)).padStart(5)}   ` +
      `${over(pieces).padStart(9)}   ${ms(
        percentile(
          frames.map((f) => f.ms),
          50
        )
      ).padStart(9)}   ` +
      `${ms(percentile(steps, 50)).padStart(8)}   ${String(Math.round(stat((f) => f.bytes))).padStart(9)}   ` +
      `${String(stat((f) => f.stats?.changed)).padStart(11)}   ${String(stat((f) => f.stats?.resolved)).padStart(12)}`
  );
}
