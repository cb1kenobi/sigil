import type { ChildProcess } from 'node:child_process';

/** One thing `retryStalled()` did, as it happened. */
export interface Step {
  /** Which attempt, from 1. */
  attempt: number;
  /**
   * `spawned`: an attempt was started. `heard`: it said something, so it is no longer timed.
   * `stalled`: it said nothing for the window and is being ended. `ended`: an attempt that was ended
   * is seen to be gone, which may be after the next one began. `left`: it was not gone `END_WAIT`
   * after it was ended.
   */
  event: 'ended' | 'heard' | 'left' | 'spawned' | 'stalled';
  pid: number | undefined;
}

/** What `retryStalled()` is asked to do. */
export interface Options {
  /** How many attempts there are, the first included. */
  attempts: number;
  /** How many ms the whole run may take, every attempt included. None, for a program meant to go on. */
  deadline?: number;
  /** Whether attempt `attempt` has said anything. */
  heard: (attempt: number) => boolean;
  /** Told of each step as it happens. */
  onStep?: (step: Step) => void;
  /** How many ms of silence end an attempt. */
  stall: number;
  /** Starts attempt `attempt`, from 1, and answers the child. */
  start: (attempt: number) => ChildProcess;
}

/** What came of it. */
export interface Result {
  /** How many attempts were started. */
  attempts: number;
  /** The attempt that decided it, from 1; none if the deadline came before the first was started. */
  attempt?: number;
  child?: ChildProcess;
  /** `exited`'s exit code. */
  code?: number | null;
  /** The pids of the attempts that were ended and seen to go. */
  ended: number[];
  /** `failed`'s error. */
  error?: unknown;
  /** The pids of the attempts that were not gone `END_WAIT` after they were ended. */
  left: number[];
  /**
   * `exited`: an attempt ended on its own, whatever it said. `stalled`: every attempt was silent
   * for the window. `deadline`: the whole run ran out. `failed`: an attempt could not be started.
   */
  outcome: 'deadline' | 'exited' | 'failed' | 'stalled';
  signal?: NodeJS.Signals | null;
}

/** How long an attempt that was ended is given to be gone before the next one is started anyway. */
export const END_WAIT: number;

/** Runs a program, and ends it and starts it again when it says nothing for `stall` ms. */
export function retryStalled(options: Options): Promise<Result>;

/** The longest `retryStalled()` takes to give up on a program that says nothing. */
export function worstCase(stall: number, attempts: number): number;
