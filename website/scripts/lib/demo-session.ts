import { pinnedEnvironment, root } from '../../../packages/cli/test/demos.ts';
import { writeCast, type CastEvent } from '../../../packages/cli/test/recordings/cast.ts';
import { StyledScreen } from './styled-screen.ts';
import { strip } from '@ttylabs/sigil/ansi';
import { runOnTerminal, type TerminalRun } from '@ttylabs/sigil/testing';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * A scripted session of a demo that needs a terminal, played back as a recording (SIG-272).
 *
 * A demo that reads keys or the mouse has nothing to show piped but the line that
 * says so, and what a page can do for one is show what it drew. So the **real
 * demo** is run -- `runOnTerminal()` spawns the file itself, over streams that
 * claim to be a terminal, and types the script's keys into it -- and what is kept is
 * the screen it was showing after each key, as asciicast.
 *
 * ## A film of screens, and not of bytes
 *
 * A demo draws on its own clock, so the bytes between two keys are as many frames as
 * the machine had time for, and a recording of them is a different file on every
 * run. The screen **after** a key has settled is the same on every run, so that is
 * what is recorded: one frame per key, each a whole screen, at times the script
 * decides and not times that were measured. A demo that animates and never settles is
 * not one this can record, and the script says what to wait for instead of how long.
 *
 * The screen is the child's output replayed through `StyledScreen`, which is the
 * model the guides' and the components' captures use, with the colour it was drawn in.
 */

/** One thing a script does: press keys, and wait for what they cause. */
export interface Step {
  /** Keys to press, one at a time with a frame after each. */
  readonly keys?: readonly string[];
  /** Text the screen must show before the step is over. A step that does not is a script that is wrong. */
  readonly shows?: string | RegExp;
  /** How long the screen is left up afterwards, in recorded milliseconds. */
  readonly hold?: number;
  /**
   * Keeps every screen this step's output draws on the way, and not only the one it settles on, for
   * a progress bar. The step's output has to be the same bytes on every run, in however many writes.
   */
  readonly film?: boolean;
  /** Marks this step's last frame as the one the card and the player's poster show. */
  readonly poster?: boolean;
  /** Raw bytes to write to stdin, for a report a key cannot say: the mouse. */
  readonly raw?: readonly string[];
}

/** A session: which demo, how big a terminal, and what happens in it. */
export interface Session {
  /** The demo, from the repository's root. */
  readonly demo: string;
  /** What it is run with, for a demo that is a command. */
  readonly argv?: readonly string[];
  /** The terminal's height. */
  readonly rows?: number;
  readonly steps: readonly Step[];
  /** What the demo waits for before the first frame is taken. */
  readonly starts: string | RegExp;
  /**
   * Text on the screen that is a measurement and not a claim, which a comparison with an earlier
   * recording leaves out: a demo that counts the frames it painted says a different number each
   * run, and what it says about the count does not change.
   */
  readonly volatile?: RegExp;
}

/** The width every session is recorded at. */
export const COLUMNS = 80;

/** A key's cost in the recording, a typed character's, and how long a screen is left up when a step says nothing. */
const KEY_MS = 450;
const TYPE_MS = 110;
const HOLD_MS = 900;

/** How long each screen of a filmed step is left up. */
const FILM_MS = 350;

/**
 * Where a filmed step's output is cut into screens: before a return that starts a line over, but not
 * one straight after the line was erased, which is the same redraw.
 */
const REDRAW = new RegExp(String.raw`(?<!\u001b\[0J)(?=\r(?!\n))`, 'u');

/**
 * How long a key is given to make the child write anything, which is what has to happen before
 * the screen is waited on for quiet: quiet right after a key is also what a child that has not
 * got to it yet looks like, and a frame taken then is the screen from before the key. A key
 * that changes nothing costs this long, so a script's keys are ones that do.
 */
const EFFECT_LIMIT_MS = 3000;

/** How long a wait for what a demo starts with, or a step shows, is given: a busy machine is slow, not wrong. */
const WAIT_MS = 20_000;

/** How long the output has to be still before a screen counts as settled. */
const QUIET_MS = 120;

/** The longest a screen may take to settle, in real time. */
const SETTLE_LIMIT_MS = 4000;

/** What a recorded session is: the cast, and the screen to poster it on. */
export interface Recorded {
  readonly cast: string;
  /** The screen at the poster, with its colour. */
  readonly poster: string;
}

/**
 * What a terminal shows of some output: the child's bytes replayed through the screen model.
 *
 * A tty turns the `\n` a program writes into a return and a line feed (`onlcr`), and a pipe does
 * not, so it is done here -- without it a `console.log()` under a full-width line steps down and to
 * the right a line at a time.
 *
 * @param output - What the child wrote.
 * @param rows - The screen's height.
 * @returns The screen.
 */
function modelOf(output: string, rows: number): StyledScreen {
  const model = new StyledScreen(COLUMNS, rows);
  model.write(output.replaceAll(/(?<!\r)\n/gu, '\r\n'));
  return model;
}

/** The question a program asks a terminal for where its cursor is. */
const CURSOR_POSITION = '\u001b[6n';

/**
 * Answers every cursor position report the child has asked for and not been told, as a terminal would.
 *
 * An inline canvas does not know which screen row it is on -- the log above it moves -- so it asks, and
 * a mouse report is translated against the answer. The faked terminal does not reply, so the reply is
 * made here from where the cursor was when the question was written, which is the answer a real one gives.
 *
 * @param run - The run.
 * @param answered - How many questions have been answered already.
 * @returns How many have been answered now.
 */
async function answer(run: TerminalRun, answered: number): Promise<number> {
  const output = run.output;
  let at = -1;
  let asked = 0;

  while ((at = output.indexOf(CURSOR_POSITION, at + 1)) !== -1) {
    if (++asked > answered) {
      const model = modelOf(output.slice(0, at), run.screen.height);
      await run.press(`\u001b[${model.row + 1};${model.column + 1}R`);
    }
  }
  return asked;
}

/** What answering the child's questions keeps: how many there have been, and when to stop. */
interface Answering {
  /** How many questions have been answered. */
  answered: number;
  /** Set once the run is over. */
  done: boolean;
  /**
   * What stopped the answering while the run was still going, which `settled()` throws as soon as it
   * sees it and `recordSession()` throws once the run is over, so a failure in the last window is not
   * lost. One that comes after `done` is the teardown's `kill()` cutting off an answer and is not kept.
   */
  failed?: unknown;
}

/** How often the child is looked at for a question. */
const ANSWER_MS = 10;

/**
 * Answers the child's questions as they are asked, for as long as the run lasts, and stops at the
 * first thing that goes wrong, which `settled()` throws.
 *
 * A canvas that asks where the cursor is waits `QUERY_TIMEOUT` for the reply, 250 ms, and a mouse
 * report is translated against what it learned: one that gave up has to ask again at the first
 * report, and that report is spent on the asking and lost. The reply used to be made when the screen
 * was next settled, a quiet of 120 ms and then the rest of a busy machine's slowness, so the first
 * wheel notch of `08-scroll.js` was lost on a run that was late and kept on one that was not
 * (SIG-1373). It is made here, within one poll of the question, and not by whoever happens
 * to be waiting.
 *
 * @param run - The run.
 * @param state - What has been answered.
 */
async function answering(run: TerminalRun, state: Answering): Promise<void> {
  while (!state.done) {
    try {
      state.answered = await answer(run, state.answered);
    } catch (error) {
      if (!state.done) {
        state.failed = error;
      }
      return;
    }
    await sleep(ANSWER_MS);
  }
}

/**
 * Waits until the child has written nothing, and has not been told anything, for a whole `QUIET_MS`,
 * and, when it is given where the output was before a key, until the child has written something since.
 *
 * The window is the one the file has always used, which starts where the last one found a change and
 * is not measured back from the change itself: a recording waits up to twice `QUIET_MS` for a child
 * that wrote just after it began to look, and `03-animation`'s first frame, which the committed one
 * was taken at, is where that lands. An answer counts as a change, since `press()` is done when the
 * bytes are on the pipe and not when the child has drawn what they let it draw.
 */
async function settled(run: TerminalRun, state: Answering, after?: number): Promise<void> {
  const started = Date.now();
  while (
    after !== undefined &&
    run.output.length === after &&
    Date.now() - started < EFFECT_LIMIT_MS
  ) {
    await sleep(10);
  }
  // the settling is timed from here: how long a key took to show anything is the wait above's,
  // and counting it here too would call a screen that settles in time one that never did
  const quietFrom = Date.now();
  for (;;) {
    if (state.failed !== undefined) {
      throw state.failed;
    }
    const seen = run.output.length;
    const told = state.answered;
    await sleep(QUIET_MS);
    // the pump may have failed during the sleep, and a quiet window would otherwise hide it
    if (state.failed !== undefined) {
      throw state.failed;
    }
    if (run.output.length === seen && state.answered === told) {
      return;
    }
    if (Date.now() - quietFrom > SETTLE_LIMIT_MS) {
      throw new Error('the screen never settled');
    }
  }
}

/** The screen the child has drawn, whole, as the one write that puts it up. */
function frameOf(output: string, rows: number): { frame: string; screen: string } {
  const screen = modelOf(output, rows).toSgr();
  // home, clear, and each row: a frame is a screen and not a difference from the last
  return { frame: `\u001b[H\u001b[2J${screen.split('\n').join('\r\n')}`, screen };
}

/**
 * Plays a session against the real demo and keeps the screens.
 *
 * @param session - What to run and what to do in it.
 * @returns The recording, and the screen its poster is.
 */
export async function recordSession(session: Session): Promise<Recorded> {
  const rows = session.rows ?? 24;
  const env = pinnedEnvironment('1');
  const run = runOnTerminal({
    color: 1,
    columns: COLUMNS,
    cwd: root,
    // the colour is `color`'s, and the width is `columns`'s
    env: { ...env, COLUMNS: undefined, FORCE_COLOR: undefined },
    rows,
    argv: session.argv,
    run: `${root}/${session.demo}`,
    stdin: true,
    timeout: 60_000,
  });
  const state: Answering = { answered: 0, done: false };
  const answerer = answering(run, state);
  const events: CastEvent[] = [];
  let at = 0;
  let poster = '';

  const take = async (after?: number): Promise<string> => {
    await settled(run, state, after);
    const { frame, screen } = frameOf(run.output, rows);
    events.push({ at, text: frame });
    return screen;
  };

  try {
    await run.waitFor(session.starts, { timeout: WAIT_MS });
    events.push({ at, text: '\u001b[?25l' });
    let last = await take();

    for (const step of session.steps) {
      const filmed = run.output.length;
      for (const key of step.keys ?? []) {
        const before = run.output.length;
        await run.press(key);
        at += key.length === 1 ? TYPE_MS : KEY_MS;
        last = await take(before);
      }
      for (const bytes of step.raw ?? []) {
        const before = run.output.length;
        await run.press(bytes);
        at += KEY_MS;
        last = await take(before);
      }
      if (step.shows !== undefined) {
        await run.waitFor(step.shows, { timeout: WAIT_MS });
        await settled(run, state);
        if (step.film) {
          // the frame the key took is of wherever the output had got to, which is the machine's
          events.pop();
          let output = run.output.slice(0, filmed);
          for (const part of run.output.slice(filmed).split(REDRAW)) {
            output += part;
            const { frame } = frameOf(output, rows);
            if (frame !== events.at(-1)?.text) {
              events.push({ at, text: frame });
              at += FILM_MS;
            }
          }
        }
        const { frame, screen } = frameOf(run.output, rows);
        if (frame !== events.at(-1)?.text) {
          events.push({ at, text: frame });
        }
        last = screen;
      }
      at += step.hold ?? HOLD_MS;
      if (step.poster) {
        events.push({ at, kind: 'm', text: 'poster' });
        poster = last;
      }
    }
  } finally {
    state.done = true;
    run.kill();
    await run.catch(() => undefined);
    await answerer.catch(() => undefined);
  }
  // a failure after the last `settled()` has no one else to throw it
  if (state.failed !== undefined) {
    throw state.failed;
  }

  if (poster === '') {
    throw new Error(`${session.demo}: no step marked the poster`);
  }
  // a recording ends at its last event, and the time the last screen is left up is one
  events.push({ at, text: '' });

  return {
    cast: writeCast({ columns: COLUMNS, rows, title: session.demo }, events),
    poster,
  };
}

/**
 * A recording as what it says, for comparing it with another made of the same session.
 *
 * The screens with their styling taken out, and a session's `volatile` text out of them: every
 * run of a demo that measures itself is a different file and the same recording.
 *
 * @param cast - The file's text.
 * @param session - The session it was made from.
 * @returns What to compare.
 */
export function said(cast: string, session: Pick<Session, 'volatile'>): string {
  return cast
    .split('\n')
    .filter((line) => line !== '')
    .map((line, at) => {
      if (at === 0 || session.volatile === undefined) {
        return line;
      }
      const [time, kind, text] = JSON.parse(line) as [number, string, string];
      // the border and the line breaks are what a number can wrap across, so they are one space
      const plain = strip(text)
        .replaceAll(/[\s│]+/gu, ' ')
        .replace(session.volatile, '#');
      return JSON.stringify([time, kind, plain]);
    })
    .join('\n');
}
