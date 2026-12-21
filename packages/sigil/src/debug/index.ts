import { Console } from 'node:console';
import { Writable } from 'node:stream';

/**
 * The one console every namespace `DEBUG` did not enable shares (SIG-1340).
 *
 * Whether a namespace logs is decided by `DEBUG` as it was at module load and
 * never changes, so a console for a namespace that is off can only ever drop what
 * it is handed -- and every module that logs builds one at import. A `Console` is
 * not cheap to build (it binds every method and wraps two streams): twelve of
 * them cost about 0.4 ms of a process that is trying to print a version, and a
 * built app's `--version` constructs ten before it has read argv. One shared
 * console that writes nowhere is the same answer to every caller, since each
 * only ever reads `log` or `error` off what it was handed.
 */
let silent: Console | undefined;

/** What a disabled logger's methods are: the call, with nothing behind it. */
function drop(): void {}

/**
 * A logger for a namespace.
 *
 * @param ns - The namespace `DEBUG` is matched against.
 * @returns A console that writes `[timestamp] namespace message` where `DEBUG`
 *   enabled the namespace, and one that writes nothing everywhere else.
 */
export default function debug(ns: string | undefined): Console {
  if (!isEnabled(ns)) {
    if (!silent) {
      silent = new Console(new NullStream(), new NullStream());
      // and a call on it is dropped before the `Console` formats it, encodes it into a
      // `Buffer` and pushes it through two streams to be thrown away: that was the cost
      // of every `log()` in the parser -- about two microseconds a call, on a path that
      // makes a dozen (SIG-1337)
      silent.log = silent.info = silent.debug = silent.warn = silent.error = drop;
    }
    return silent;
  }

  return new Console(
    new StdioStream({ ns, stream: process.stdout }),
    new StdioStream({ ns, stream: process.stderr })
  );
}

/** Takes what it is written and keeps none of it. */
class NullStream extends Writable {
  _write(_data: Buffer | string, _enc: BufferEncoding, cb: (error?: Error | null) => void): void {
    cb();
  }
}

interface StdioStreamOptions {
  ns: string | undefined;
  stream: Writable;
}

class StdioStream extends Writable {
  #ns: string | undefined;
  #stream: Writable;

  constructor({ ns, stream }: StdioStreamOptions) {
    super();
    this.#ns = ns;
    this.#stream = stream;
  }

  _write(data: Buffer | string, _enc: BufferEncoding, cb: (error?: Error | null) => void): void {
    if (isEnabled(this.#ns)) {
      const ts = new Date().toISOString();
      const ns = this.#ns ? ` ${this.#ns}` : '';
      const msg = data.toString().replace(/(\r\n|\n)$/, '');
      this.#stream.write(`[${ts}]${ns} ${msg}\n`);
    }
    cb();
  }
}

/**
 * Every character a regular expression reads as syntax except `*`, which this
 * pattern language keeps for itself as the wildcard. Declared above the call
 * below rather than beside `enable()`: the call runs at module load, and a
 * `const` it reads from further down the file is still in its temporal dead
 * zone -- which is the same dead import, one `ReferenceError` instead of one
 * `SyntaxError`.
 */
const metaRE = /[.+?^${}()|[\]\\]/g;

const matchers = enable(process.env.DEBUG);

export interface Matchers {
  allow: RegExp | string | null;
  ignore: RegExp | null;
}

/**
 * Generates regular expressions to match and allow or ignore log namespaces.
 * @param pattern - A pattern or list of patterns to generate matchers from.
 * @returns A map of allow and ignore matchers.
 */
export function enable(pattern: string | RegExp = ''): Matchers {
  let allow: RegExp | string | null = null;
  let ignore: RegExp | null = null;

  if (pattern === '*') {
    allow = '*';
  } else if (pattern instanceof RegExp) {
    allow = pattern;
  } else if (pattern) {
    const a: string[] = [];
    const i: string[] = [];

    for (const p of pattern.split(/[\s,]+/)) {
      const negated = p[0] === '-';
      const ns = negated ? p.slice(1) : p;
      if (ns) {
        // a namespace is a literal with `*` for a wildcard, so everything a
        // regular expression would have read as syntax is escaped before the
        // wildcard becomes one. `DEBUG='sigil.updates'` used to match
        // `sigilXupdates` as well, and `DEBUG='('` did not compile at all
        (negated ? i : a).push(ns.replace(metaRE, '\\$&').replace(/\*/g, '.*?'));
      }
    }

    try {
      if (a.length) {
        allow = new RegExp(`^(${a.join('|')})$`);
      } else if (i.length) {
        // nothing named but something excluded means everything else
        allow = /./;
      }

      if (i.length) {
        ignore = new RegExp(`^(${i.join('|')})$`);
      }
    } catch {
      // this runs at module load and every importer of the library is behind
      // it, so a pattern that will not compile has to end here rather than as a
      // `SyntaxError` thrown before `main()` exists to turn it into a message.
      // Escaping should leave nothing that reaches this; it is kept because
      // escaping is a claim about a grammar, and being wrong about that one
      // costs an import nobody can make rather than a log line nobody gets
      allow = null;
      ignore = null;
    }
  }

  return { allow, ignore };
}

/**
 * Determines whether a namespace should be logged.
 * @param ns - The namespace to test.
 * @param matchers - The allow and ignore matchers to test against; defaults to
 * the ones `DEBUG` produced, and is a parameter so the pattern language can be
 * exercised without reloading the module.
 * @returns `true` if the namespace is enabled.
 */
export function isEnabled(ns: string | undefined, { allow, ignore }: Matchers = matchers): boolean {
  if (allow === null) {
    // all logging is silenced
    return false;
  }

  if (!ns || allow === '*') {
    // nothing to filter
    return true;
  }

  if (allow instanceof RegExp && allow.test(ns) && (!ignore || !ignore.test(ns))) {
    return true;
  }

  return false;
}
