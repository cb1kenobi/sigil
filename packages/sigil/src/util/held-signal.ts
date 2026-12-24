import type { ProcessLike } from '../terminal/index.js';

/**
 * The listeners that stay on one process's signals for two turns of the event loop after
 * the last holder's own has come off.
 *
 * Node catches a signal as it arrives and hands it to the listeners on a later turn, and
 * one that has none by then is dropped, with the default action already replaced. So a
 * terminal that stops listening at once loses a Ctrl-C that came during the synchronous
 * work in front of a `spinner.stop()`, and the program carries on (SIG-1447). So does
 * anything else that listens only for as long as it holds something: an editor prompt,
 * an emulator's child, an extension (SIG-1449).
 *
 * Held for the process rather than by what is letting go, so that any number of holders
 * released in one turn leave one listener a signal behind and not one each.
 */
interface Held {
  readonly handlers: Map<string, () => void>;
  wait?: ReturnType<typeof setImmediate>;
}

const held = new WeakMap<ProcessLike, Held>();

/** Raises a signal again when nothing is listening for it, so that its default happens. */
function reraise(proc: ProcessLike, signal: string): void {
  if (proc.listenerCount?.(signal) === 0) {
    proc.kill?.(proc.pid as number, signal);
  }
}

/**
 * Takes the process's held listener off a signal, if there is one.
 *
 * What a listener that has just been handed the signal does before it counts the
 * others, or the one left behind reads as somebody else's.
 */
export function dropHeld(proc: ProcessLike, signal: string): void {
  const handlers = held.get(proc)?.handlers;
  const handler = handlers?.get(signal);
  if (handler) {
    handlers?.delete(signal);
    proc.removeListener(signal, handler);
  }
}

/**
 * Listens for a signal in a holder's place, doing nothing but raising it again.
 *
 * Only called where the holder's listener is the one on the signal, so an entry already
 * here is one something else took off the process, and is written over.
 */
function holdSignal(proc: ProcessLike, signal: string): void {
  let state = held.get(proc);
  if (!state) {
    held.set(proc, (state = { handlers: new Map() }));
  }
  const handlers = state.handlers;
  const handler = (): void => {
    // dropped by a holder that was handed the same signal first, which decided
    if (handlers.get(signal) === handler) {
      dropHeld(proc, signal);
      reraise(proc, signal);
    }
  };
  handlers.set(signal, handler);
  proc.on(signal, handler);
}

/**
 * Starts the two turns over, after which the held listeners come off.
 *
 * Two, because a `setImmediate` set while the loop is reading I/O runs before the loop
 * has read again. Each release starts them over, since a signal may have come since the
 * one before.
 */
function releaseHeld(proc: ProcessLike): void {
  const state = held.get(proc);
  if (!state || state.handlers.size === 0) {
    return;
  }

  const turn = (then: () => void): void => {
    state.wait = setImmediate(then);
    // a referenced one lets a program that is about to run out of work take a last turn,
    // and die of the signal. It would also bring `beforeExit` round again, so a listener
    // there that draws something would never let the process end
    if ((proc.listenerCount?.('beforeExit') ?? 0) > 0) {
      state.wait.unref?.();
    }
  };

  clearImmediate(state.wait);
  turn(() =>
    turn(() => {
      for (const signal of state.handlers.keys()) {
        dropHeld(proc, signal);
      }
    })
  );
}

/**
 * Takes a signal listener off a process without losing a signal that has already arrived.
 *
 * Node catches a signal as it arrives and hands it to the listeners on a later turn of
 * the event loop, and drops it where there are none by then. So where `listener` is
 * the only one on the signal, another is left in its place for two turns, which does
 * nothing but raise the signal again, so that its default action happens. Nothing is
 * added where somebody else listens. A `process.exit()` before those turns still loses
 * the signal. A `listener` that is not on the signal is left alone, so letting go twice
 * is harmless.
 *
 * @param signal - The signal, such as `'SIGTERM'`.
 * @param listener - The listener to take off.
 * @param proc - The process it is on. Defaults to `process`.
 */
export function removeSignalListener(
  signal: string,
  listener: (...args: never[]) => void,
  proc: ProcessLike = process
): void {
  const own = listener as (...args: unknown[]) => void;
  // the replacement goes on before this one comes off: with no listener even for a
  // moment, Node discards what it has caught. Only where the one listener is this one:
  // a second replacement beside the first would leave the first there for good. Not
  // `listenerCount(signal, listener)`, which Bun counts without the listener
  if (proc.listenerCount?.(signal) === 1 && proc.listeners?.(signal).includes(own) !== false) {
    holdSignal(proc, signal);
  }
  proc.removeListener(signal, own);
  releaseHeld(proc);
}

/**
 * Raises a signal again from the listener that was just handed it, once that listener
 * has tidied up and come off.
 *
 * Nothing is raised where somebody else listens for the signal: it is theirs to decide.
 * A listener that `removeSignalListener()` left behind does not count as somebody else,
 * and is taken off. So a holder that ignores a signal calls this as well, after adding
 * its listener: nothing is raised, and nothing is left to raise a late one once that
 * listener has gone.
 *
 * @param signal - The signal the listener was handed.
 * @param proc - The process to raise it on. Defaults to `process`.
 */
export function raiseSignal(signal: string, proc: ProcessLike = process): void {
  dropHeld(proc, signal);
  reraise(proc, signal);
}
