/**
 * The frame's one timer: when the next frame is due, and who asked for it sooner.
 *
 * Nothing dirty means no frame, and no frame means no timer. This is the other
 * half of that sentence: a request for a frame sets **one** timer, no sooner than
 * the pacing allows and no later than the caller asked, and a request that wants
 * it sooner replaces the one pending. It was the top of `render()` (SIG-788),
 * reachable only through a renderer, so the arithmetic -- the pacing against the
 * last frame, the replacement rule, the clamp -- had no test that did not also
 * build a terminal, a canvas and a tree.
 *
 * What it is **not** is the frame. The frame is what runs when the timer fires and
 * is the renderer's; this says _when_, and is handed one function to call and one
 * question to ask: whether the renderer is still live.
 *
 * ```js
 * const timer = createFrameTimer({ clock: Date.now, frameMs: 33, live: () => true, run });
 * timer.request(); // one timer, no earlier than 33 ms after the last frame
 * ```
 */

/** What `render()` lends it. */
export interface FrameTimerContext {
  /** The one clock the pacing, the transitions and the frame skip all read. */
  clock(): number;
  /** Milliseconds between frames. */
  readonly frameMs: number;
  /** Whether the renderer is still live: neither disposed nor failed. */
  live(): boolean;
  /** Runs a frame. `onTimer` is `true`: the timer's own call has no caller to raise to. */
  run(onTimer: boolean): void;
}

/** The frame timer. */
export interface FrameTimer {
  /** Starts a frame that is running now: whatever was pending is this frame. */
  begin(): void;
  /** Drops the pending timer, which is what unmounting does. */
  cancel(): void;
  /** Asks for a frame, no sooner than the pacing allows and no later than `after` ms from now. */
  request(after?: number): void;
}

/**
 * Builds a frame timer with nothing pending.
 *
 * @param context - What the renderer lends it.
 * @returns The timer.
 */
export function createFrameTimer(context: FrameTimerContext): FrameTimer {
  const { clock, frameMs, live, run } = context;
  let scheduled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** When the pending timer is due, so that an earlier request can replace it. */
  let dueAt = 0;
  let last = 0;

  /**
   * Asks for a frame, no sooner than the pacing allows and no later than `after`.
   *
   * `after` is what the animator's frame skip is spent through: a step animation
   * whose next step is eighty milliseconds away sets one timer for eighty
   * milliseconds rather than waking three times to find nothing quantized
   * differently. A request that wants the frame *sooner* than one already
   * pending replaces it, which is what keeps a keystroke from waiting out an
   * animation's deadline -- so the scheduled time is tracked rather than only
   * the fact of a timer.
   *
   * @param after - The earliest the frame may run, in milliseconds from now.
   */
  function request(after = 0): void {
    if (!live()) {
      return;
    }
    const at = clock() + Math.max(after, Math.max(0, frameMs - (clock() - last)));
    if (scheduled && dueAt <= at) {
      return;
    }
    if (timer) {
      clearTimeout(timer);
    }
    scheduled = true;
    dueAt = at;
    timer = setTimeout(
      () => {
        timer = undefined;
        scheduled = false;
        run(true);
      },
      Math.max(0, at - clock())
    );
    // a frame pending is not a reason for a finished process to stay alive,
    // which is the rule the spinner's own interval already followed. What keeps
    // a real app running is stdin, not the loop that draws for it
    timer.unref?.();
  }

  function cancel(): void {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    scheduled = false;
  }

  return {
    begin() {
      // whatever was pending is this frame: a frame asked for during mount, or by
      // an effect between two `frame()` calls, would otherwise fire again with
      // nothing to do -- and worse, `scheduled` left standing makes the *next*
      // request a no-op, so a mutation made after this frame's `take()` waits for
      // a timer that has already been consumed
      cancel();
      last = clock();
    },
    cancel,
    request,
  };
}
