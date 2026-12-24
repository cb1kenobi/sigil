import type { ProcessLike } from '../terminal/index.js';
import { dropHeld, removeSignalListener } from './held-signal.js';

/**
 * Something that has to give the screen back before the process is stopped, and take it
 * again when it is continued (SIG-1448).
 */
export interface Suspendable {
  /** Puts back what is held, writing it at once: the process stops next. */
  suspend(): void;
  /**
   * The process is running again, or was never stopped. Called on every `SIGCONT`, so it
   * does nothing where there is nothing to take back.
   */
  resume(): void;
  /**
   * Whether the stop must be one that cannot be discarded. The extension installer says so
   * while it has stopped a process group of its own, which only a stop of this one keeps
   * in step.
   */
  readonly hard?: boolean;
}

/** One process's holders and the two listeners that serve them all. */
interface State {
  readonly holders: Set<Suspendable>;
  listening: boolean;
  onCont: () => void;
  onStop: () => void;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * How long a stop is waited for before it is taken to have been discarded, which the kernel
 * does with a `SIGTSTP` sent to an orphaned process group. A process that really stopped is
 * continued by `SIGCONT` first, so this only has to outlast the time the stop takes to land.
 */
const DISCARDED_AFTER = 100;

/**
 * The registry, shared by every copy of the runtime in the process: two copies each with a
 * listener of their own would take the other's for a host's, and Ctrl-Z would do nothing.
 * Copies of different versions share what is stored here, so `State` and `Suspendable`
 * only ever gain optional members, or the key is renamed.
 */
const REGISTRY = Symbol.for('@ttylabs/sigil.suspend');

function registry(): WeakMap<ProcessLike, State> {
  const root = globalThis as { [REGISTRY]?: WeakMap<ProcessLike, State> };
  return (root[REGISTRY] ??= new WeakMap());
}

function createState(proc: ProcessLike): State {
  const state: State = {
    holders: new Set(),
    listening: false,
    onCont: () => {
      clearTimeout(state.timer);
      listen(proc, state);
      for (const holder of state.holders) {
        holder.resume();
      }
    },
    onStop: () => {
      // a listener left behind by a holder that has just let go is not a host's
      dropHeld(proc, 'SIGTSTP');
      // somebody else listens: what Ctrl-Z does is theirs to say, and they may carry on,
      // so nothing is given back
      if ((proc.listenerCount?.('SIGTSTP') ?? 0) > 1) {
        return;
      }

      let hard = false;
      for (const holder of state.holders) {
        holder.suspend();
        hard ||= holder.hard === true;
      }

      if (hard) {
        proc.kill?.(proc.pid as number, 'SIGSTOP');
        return;
      }

      // the default action is what stops a program the way a shell expects, so the
      // listener comes off for it. It goes back on `SIGCONT`, or when the timer says the
      // stop was discarded: `kill()` can return before the stop has landed
      state.listening = false;
      proc.removeListener('SIGTSTP', state.onStop);
      proc.kill?.(proc.pid as number, 'SIGTSTP');
      clearTimeout(state.timer);
      state.timer = setTimeout(state.onCont, DISCARDED_AFTER);
    },
  };
  return state;
}

/** Puts the stop listener on, if it is not. */
function listen(proc: ProcessLike, state: State): void {
  if (!state.listening && state.holders.size > 0) {
    state.listening = true;
    proc.on('SIGTSTP', state.onStop);
    // after adding, so that there is never no listener for a moment
    dropHeld(proc, 'SIGTSTP');
  }
}

/**
 * Has `holder` give up the screen when the process is stopped with `SIGTSTP`, and take it
 * again when it is continued.
 *
 * The listeners are on only while something is held, so a program with nothing on screen
 * stops the way it always did. Nothing is registered on Windows, which has no `SIGTSTP`,
 * or on a process that cannot be signalled, since a listener there would leave Ctrl-Z
 * doing nothing.
 *
 * @param holder - What to tell.
 * @param proc - The process to listen on.
 * @returns Lets go. Safe to call twice. The last to let go takes the listeners off as
 *   `removeSignalListener()` does, two turns later, so that a stop which has arrived and
 *   not been delivered still happens. `atOnce` takes them off then and there.
 */
export function holdSuspend(holder: Suspendable, proc: ProcessLike): (atOnce?: boolean) => void {
  if (process.platform === 'win32' || !proc.kill || !proc.listenerCount || proc.pid === undefined) {
    return () => {};
  }

  const all = registry();
  let state = all.get(proc);
  if (!state) {
    all.set(proc, (state = createState(proc)));
  }

  const first = state.holders.size === 0;
  state.holders.add(holder);
  if (first) {
    proc.on('SIGCONT', state.onCont);
    // after adding, as for the stop below
    dropHeld(proc, 'SIGCONT');
  }
  listen(proc, state);

  const held = state;
  return (atOnce = false) => {
    if (!held.holders.delete(holder) || held.holders.size > 0) {
      return;
    }
    clearTimeout(held.timer);
    const remove = (signal: string, listener: () => void): void => {
      if (atOnce) {
        proc.removeListener(signal, listener);
      } else {
        // closing a signal's handle there and then would also bring `beforeExit` round
        // again, for a program that draws from it
        removeSignalListener(signal, listener, proc);
      }
    };
    remove('SIGCONT', held.onCont);
    if (held.listening) {
      held.listening = false;
      remove('SIGTSTP', held.onStop);
    }
  };
}
