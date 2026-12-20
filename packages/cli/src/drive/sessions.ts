/**
 * The sessions one `sigil mcp` server holds, and the promise that none of them
 * outlives it (SIG-1268).
 */

import { type Limits, limit } from './limits.ts';
import { type Exit, Session, type StartOptions } from './session.ts';

/** How many programs one server runs at once, ended ones included until they are stopped. */
export const MAX_SESSIONS = 16;

/** What `list()` says of a session. */
export interface SessionInfo {
  readonly args: readonly string[];
  readonly cols: number;
  readonly command: string;
  readonly cwd: string;
  /** How it ended, or `undefined` while it runs. */
  readonly exit: Exit | undefined;
  readonly id: string;
  /** `undefined` until the platform names it, as `Session.pid` is. */
  readonly pid: number | undefined;
  readonly rows: number;
}

/** The table of sessions. */
export class Sessions {
  readonly #all = new Map<string, Session>();
  /** What a session was started with that the session does not keep: its arguments and where it runs. */
  readonly #started = new Map<string, { args: readonly string[]; cwd: string }>();
  /** What this server refuses to start. */
  readonly limits: Limits;
  /** Slots taken by a start that has not finished, so a burst of starts cannot pass the limit. */
  #starting = 0;
  #closing = false;
  #count = 0;

  /**
   * @param limits - What `app_start` may run. Nothing is refused by default.
   */
  constructor(limits: Limits = {}) {
    this.limits = limits;
  }

  /** How many sessions there are. */
  get size(): number {
    return this.#all.size;
  }

  /**
   * Starts a program and names it.
   *
   * @param opts - What to run.
   * @returns The session.
   * @throws Where there are already `MAX_SESSIONS`, the limits refuse it, or the program
   *   cannot start.
   */
  async start(opts: StartOptions): Promise<Session> {
    if (this.#closing) {
      throw new Error('The server is ending, and starts nothing more');
    }
    if (this.#all.size + this.#starting >= MAX_SESSIONS) {
      throw new Error(
        `There are already ${MAX_SESSIONS} sessions held, running or ended; stop one with app_stop first (${[...this.#all.keys()].join(', ')})`
      );
    }
    this.#starting++;
    try {
      const held = await limit(this.limits, opts);
      const session = await Session.start(`s${++this.#count}`, held);
      if (this.#closing) {
        // `closeAll()` has taken its list and will forget what is not on it
        session.kill();
        throw new Error('The server is ending, and starts nothing more');
      }
      this.#all.set(session.id, session);
      this.#started.set(session.id, { args: held.args ?? [], cwd: held.cwd! });
      return session;
    } finally {
      this.#starting--;
    }
  }

  /**
   * Every session, running or ended, until `stop()` forgets it, in the order they started.
   *
   * @returns One entry for each.
   */
  list(): SessionInfo[] {
    return [...this.#all.values()].map((session) => ({
      args: this.#started.get(session.id)?.args ?? [],
      cols: session.emulator.cols,
      command: session.command,
      cwd: this.#started.get(session.id)?.cwd ?? '',
      exit: session.exit,
      id: session.id,
      pid: session.pid,
      rows: session.emulator.rows,
    }));
  }

  /**
   * One session, by the name `start()` gave it.
   *
   * @param id - The name.
   * @returns The session.
   * @throws Where there is none, naming the ones there are.
   */
  get(id: unknown): Session {
    const session = typeof id === 'string' ? this.#all.get(id) : undefined;
    if (session === undefined) {
      const known = [...this.#all.keys()].join(', ') || 'none';
      throw new Error(`There is no session ${JSON.stringify(id)}; the sessions are: ${known}`);
    }
    return session;
  }

  /**
   * Ends a session's program and forgets the session.
   *
   * @param id - The name.
   * @param force - Kill at once rather than hang up first.
   * @returns How the program ended, and the session, for its final screen.
   */
  async stop(id: unknown, force = false): Promise<{ exit: Exit; session: Session }> {
    const session = this.get(id);
    const exit = await session.stop(force);
    this.#all.delete(session.id);
    this.#started.delete(session.id);
    return { exit, session };
  }

  /** Ends every program, hanging each up and killing what has not gone. */
  async closeAll(): Promise<void> {
    this.#closing = true;
    await Promise.allSettled([...this.#all.values()].map((session) => session.stop()));
    this.#all.clear();
    this.#started.clear();
  }

  /**
   * Kills every program that is left, synchronously: what an `exit` listener
   * can do, and the last thing between a server that dies and a program nobody
   * is looking at any more.
   */
  killNow(): void {
    for (const session of this.#all.values()) {
      session.kill();
    }
  }
}
