/**
 * What a package manager that is running lets the process do about the signals it is sent.
 *
 * The signals are the process's and not an install's: there is one `SIGTERM` listener list,
 * one `SIGTSTP`, and a listener count that says whether somebody **else** is listening. A
 * listener per install made each count the other's as a host's, so two installs at once
 * (SIG-1078) were each told a host had the signal and neither stopped anything. So the
 * listeners are the module's -- one per signal, however many installs are running -- and
 * every one of them is handed every signal; a count above one then means what it always
 * meant, a host.
 */
export interface Live {
  /** Signals the install's group, or the manager alone where there is none. */
  readonly end: (signal: NodeJS.Signals) => void;
  /** Puts away what the install drew, since the process may be about to end. */
  readonly finish: () => void;
  /** Whether the manager leads a group of its own, which is what a stop has to reach. */
  readonly grouped: boolean;
  /** Everything is stopped: the clock the install is given stops, and so does its line. */
  readonly hold: () => void;
  /** What `hold()` stopped is going again. */
  readonly unhold: () => void;
}

const live = new Set<Live>();
const handlers = new Map<string, () => void>();
let attached = new Set<string>();

/** The signals a terminal sends to end a program, as many as the platform has. */
function endings(): NodeJS.Signals[] {
  const signals: NodeJS.Signals[] = ['SIGHUP', 'SIGINT', 'SIGTERM'];

  // Ctrl-backslash (SIG-1063), and Windows has no such signal
  if (process.platform !== 'win32') {
    signals.push('SIGQUIT');
  }

  return signals;
}

/** One function per signal, so that what was attached is what is taken off. */
function handler(signal: NodeJS.Signals): () => void {
  let found = handlers.get(signal);

  if (found === undefined) {
    found =
      signal === 'SIGTSTP' ? suspend : signal === 'SIGCONT' ? resume : (): void => forward(signal);
    handlers.set(signal, found);
  }

  return found;
}

/**
 * A terminal's `^C` does not reach a group of its own, nor does a closed terminal's hangup:
 * what would have gone to it is passed on, and the default for the signal is put back, since
 * this was only listening to see it off.
 */
function forward(signal: NodeJS.Signals): void {
  for (const install of live) {
    // before anything else, since what follows may be the process ending: the cursor
    // and the line are the terminal's, and a spinner is not a reason to leave them
    install.finish();
    install.end(signal);

    // a group stopped with Ctrl-Z holds the signal until it is continued, and a shell's
    // `kill %1` sends one and then `SIGCONT`: the process re-raising it below would be
    // gone before `resume` ran, and the group would stay stopped for good (found in review)
    if (install.grouped) {
      install.end('SIGCONT');
    }
  }

  // somebody else listens: the host handles this signal, and carries on or stops as
  // it chooses. Every listener stays, so the next signal is passed on as well, and each
  // install's `exit` listener ends its group if the host then calls `process.exit()`
  if (process.listenerCount(signal) > 1) {
    return;
  }

  // nobody does: this listener was only there to see it off, so the default is put back.
  // Nothing is tracked after it: the process is ending, and an install that finished before
  // that did would otherwise put the listeners back
  live.clear();
  sync();
  process.kill(process.pid, signal);
}

/**
 * Ctrl-Z (SIG-1070). The terminal stops its foreground group, and the manager is not in it,
 * so the installer stopped and the manager ran on until a `fg` resumed an installer that
 * had never waited. It is `SIGSTOP` the manager's group is sent and not `SIGTSTP`: a group
 * of its own is an orphaned one -- the installer is in another session -- and the kernel
 * discards a `SIGTSTP` whose default action is to stop an orphaned group (measured on
 * macOS: `Ss` after `SIGTSTP`, `Ts` after `SIGSTOP`). The installer then stops itself with
 * the one that cannot be caught, because listening for `SIGTSTP` took the default away.
 */
function suspend(): void {
  // a host that listens for it has its own idea of Ctrl-Z, and what that does to a
  // manager it did not start is its to say: it may carry on, which a stop must not prevent
  if (process.listenerCount('SIGTSTP') > 1) {
    return;
  }

  for (const install of live) {
    // the line is the terminal's, and the shell prints its prompt over it; and the time a
    // stop takes is not time the manager was given to run in (SIG-1078)
    install.hold();

    if (install.grouped) {
      install.end('SIGSTOP');
    }
  }

  process.kill(process.pid, 'SIGSTOP');
}

/**
 * `fg`, or anything else that continues the installer: every group follows, and what was
 * held goes again. A group that was not stopped is not harmed by it, and an install that was
 * not held is not started twice.
 */
function resume(): void {
  for (const install of live) {
    if (install.grouped) {
      install.end('SIGCONT');
    }

    install.unhold();
  }
}

/** Makes the process's listeners be the ones the installs running now need, and no others. */
function sync(): void {
  const wanted = new Set<string>();

  if (live.size > 0) {
    for (const signal of endings()) {
      wanted.add(signal);
    }

    // `grouped` is never so on Windows, which has neither signal
    if ([...live].some((install) => install.grouped)) {
      wanted.add('SIGTSTP');
      wanted.add('SIGCONT');
    }
  }

  for (const signal of attached) {
    if (!wanted.has(signal)) {
      process.off(signal, handler(signal as NodeJS.Signals));
    }
  }

  for (const signal of wanted) {
    if (!attached.has(signal)) {
      process.on(signal, handler(signal as NodeJS.Signals));
    }
  }

  attached = wanted;
}

/**
 * Takes an install into account until the returned function is called.
 *
 * @returns What takes it out again, which is safe to call twice.
 */
export function track(install: Live): () => void {
  live.add(install);
  sync();

  return () => {
    live.delete(install);
    sync();
  };
}
