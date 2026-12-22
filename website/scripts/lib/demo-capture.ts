import {
  demos,
  pinnedEnvironment,
  relocated,
  root,
  scripts,
} from '../../../packages/cli/test/demos.ts';
import { run } from '../../../packages/cli/test/spawned.ts';
import type { DemoCapture } from '../../src/lib/demo-data.ts';
import { isDemoPath } from '../../src/lib/demos.ts';
import { inParallel, screenOf } from './capture.ts';
import { recordSession, type Recorded } from './demo-session.ts';
import { SESSIONS } from './demo-sessions.ts';
import { tmpdir } from 'node:os';
import { relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * What the Examples pages draw, produced by running each demo.
 *
 * Every file under `demos/` is run as `packages/cli/test/demos.test.ts` runs it:
 * the same spawn (`spawned.ts`), the same list (`demos.ts`), the same pinned
 * environment -- only with the basic sixteen colours on, which is what the
 * site's terminal blocks have tokens for and what the guides' and the
 * components' captures are made with. A demo piped writes what it writes
 * without a terminal, and that is the claim: `demos/README.md` documents it,
 * and the demos test holds each one to its exit code and an empty stderr.
 *
 * A demo that needs a terminal prints a line saying so, and what a page shows of one is a recording
 * of it (`demo-session.ts`), whose poster is what its card previews.
 *
 * What is kept is the **screen** the bytes leave and not the bytes: a canvas
 * parked at the bottom of a log repaints in place with cursor moves, and a page
 * that drew the moves would show every frame at once.
 *
 * The checkout's own address is `/home/you/sigil` and the machine's temporary
 * directory is `/tmp`, so the same demo is the same capture on every machine and
 * a reader is not shown a path of somebody else's.
 *
 * `capture-transcripts.ts` writes the result to `src/transcripts/demos/` and
 * `test/demo-captures.test.ts` runs this again and fails when they are not the
 * same.
 */

/** Where the checkout is, as a page says it. */
export const CHECKOUT = '/home/you/sigil';

/**
 * Every demo, by its path from the repository root.
 *
 * @returns Paths like `demos/parser/01-hello.js`, sorted.
 */
export function demoFiles(): string[] {
  return scripts(demos)
    .map((file) => relative(root, file).split(sep).join('/'))
    .filter(isDemoPath);
}

/** The tallest screen an output may need before it is called a runaway. */
const MAX_ROWS = 20_000;

/**
 * What a demo prints that is a number about the machine it ran on, written as it would be on every
 * machine, so that a capture is the same file wherever it is made and the page is not given one
 * machine's figure as though it were the demo's.
 *
 * `canvas/03-links` counts the bytes of a frame that holds a `file://` link to its own file, so
 * the count is the length of the checkout's address and is put at `CHECKOUT`'s, which is what
 * every other line of the capture already says. `components/59-text-area` times itself, and a
 * figure is written as `0.50ms`, which is also a width that does not move a line's wrap.
 */
export const FIGURES: Readonly<Record<string, (stdout: string) => string>> = {
  'demos/canvas/03-links.js': (stdout) =>
    stdout.replace(/(with links)(\s+)(\d+)( bytes)/u, (_, label, space, count, unit) => {
      // the address as `relocated()` writes it, not as `pathToFileURL()` would: on Windows that
      // puts the current drive in front of `CHECKOUT`, three characters the capture never holds
      const real = pathToFileURL(root).href;
      const at = relocated(real, CHECKOUT, tmpdir()).length - real.length;
      const figure = String(Number(count) + at);
      // right-aligned in the field the demo printed, so a figure with fewer digits than the real
      // one is padded rather than moved a column left, and one with more keeps a space before it
      const field = Math.max(space.length + count.length, figure.length + 1);
      return `${label}${figure.padStart(field)}${unit}`;
    }),
  'demos/components/59-text-area.js': (stdout) => stdout.replaceAll(/\d+\.\d+ms/gu, '0.50ms'),
};

/** The sequence that ends a styled row. */
const RESET = '\u001b[0m';

/** A screen as the rows it uses, with the empty ones under it gone. */
function trimmed(screen: string): string {
  // an empty row is a line break, with the reset a styled row ends in after it
  let rest = screen;
  while (rest.endsWith('\n') || rest.endsWith(`\n${RESET}`)) {
    rest = rest.endsWith('\n') ? rest.slice(0, -1) : rest.slice(0, -1 - RESET.length);
  }
  return rest;
}

/**
 * The screen some output leaves, on a screen tall enough that it never scrolls.
 *
 * @param output - What the demo wrote to one stream.
 * @returns The screen, with its colour, or `''` for a stream that wrote nothing.
 */
function screenFrom(output: string): string {
  // a pipe carries `\n` and a terminal turns it into a return and a line feed (`onlcr`), which is
  // what the screen model needs to be told: it moves down and not back to the first column
  const text = relocated(output, CHECKOUT, tmpdir()).replaceAll(/(?<!\r)\n/gu, '\r\n');
  if (text === '') {
    return '';
  }
  // a screen too short scrolls, which `toSgr()` refuses, so it is made taller until the
  // output fits: the rows under the last one drawn are cut off again after
  for (let rows = text.split('\n').length * 2 + 30; rows <= MAX_ROWS; rows *= 2) {
    try {
      return trimmed(screenOf(text, 80, rows));
    } catch (error) {
      if (!/scrolled/u.test((error as Error).message)) {
        throw error;
      }
    }
  }
  throw new Error(`the output is more than ${MAX_ROWS} rows tall`);
}

/**
 * Runs one demo and keeps what it printed.
 *
 * @param name - Its path from the repository root.
 * @returns The exit code and the screen each stream left.
 */
export async function captureDemo(name: string): Promise<DemoCapture> {
  const { code, signal, stderr, stdout } = await run(
    `${root}/${name}`,
    root,
    [],
    pinnedEnvironment('1')
  );
  if (code === null) {
    throw new Error(`${name} was ended by ${signal}`);
  }

  try {
    return {
      code,
      screen: screenFrom(FIGURES[name]?.(stdout) ?? stdout),
      ...(stderr === '' ? {} : { stderr: screenFrom(stderr) }),
    };
  } catch (error) {
    throw new Error(`${name}: ${(error as Error).message}`, { cause: error });
  }
}

/**
 * Captures every demo.
 *
 * @returns Each one's capture, by the path from the repository root.
 */
export async function captureDemos(): Promise<Record<string, DemoCapture>> {
  const names = demoFiles();
  const all = await inParallel(names, captureDemo);
  return Object.fromEntries(names.map((name, at) => [name, all[at]!]));
}

/**
 * Captures every demo, each of them alone, which is what it prints when nothing is in its way.
 *
 * Some demos wait a fixed time on real I/O or a timer between what they do and what they draw
 * (`18-path` lets the file system answer in 40 ms), and on a machine that is running a hundred of
 * them at once a demo is caught a step behind -- and every run of them at once is behind in the
 * same way, so two of them agreeing proves nothing. The one that is committed is what every later
 * run is compared to, so it is made with the machine to itself, and one that differs from the pass
 * before is run again until two runs in a row agree. That is the same answer for as long as the
 * machine stays as it was, which is a smaller claim than "whatever the machine": a demo whose
 * output is a race belongs fixed in the demo, as `67-treemap` was.
 *
 * @param only - The demos to capture, by the path from the repository root, or every one when it
 * is left out.
 * @returns Each one's capture, by the path from the repository root.
 */
export async function captureDemosAlone(
  only?: readonly string[]
): Promise<Record<string, DemoCapture>> {
  const settled: Record<string, DemoCapture> = {};

  for (const name of demoFiles().filter((file) => !only || only.includes(file))) {
    let was = await captureDemo(name);
    let agreed = false;
    for (let attempt = 0; attempt < 5 && !agreed; attempt++) {
      const now = await captureDemo(name);
      agreed = JSON.stringify(now) === JSON.stringify(was);
      was = now;
    }
    if (!agreed) {
      throw new Error(`${name} does not print the same twice in a row, even alone`);
    }
    settled[name] = was;
  }
  return settled;
}

/**
 * Records every demo that needs a terminal, by running it on one and typing its script into it.
 *
 * @param only - The demos to record, by the path from the repository root, or every one that has a
 * script when it is left out.
 * @returns Each recording and the screen it is posted on, by the path from the repository root.
 */
export async function recordSessions(only?: readonly string[]): Promise<Record<string, Recorded>> {
  // one at a time: a recording waits for the screen to be quiet, and a machine busy with
  // twelve other recordings is a screen that is quiet later
  const recorded: Record<string, Recorded> = {};
  for (const session of SESSIONS.filter((one) => !only || only.includes(one.demo))) {
    recorded[session.demo] = await recordSession(session);
  }
  return recorded;
}

/**
 * JSON with every character a reader cannot see written as an escape.
 *
 * A demo that prints an emoji joined with U+200D prints the joiner, and `JSON.stringify()`
 * writes it as it is -- a format character in a committed file, which `sources.test.ts` refuses
 * for the reason it is refused everywhere: nobody reading a diff can tell it is there. The
 * escape is the same string to `JSON.parse()`, so a capture reads back exactly as it was made.
 *
 * @param value - What to write.
 * @returns Its JSON, indented by two.
 */
export function capturedJson(value: unknown): string {
  return JSON.stringify(value, null, 2).replaceAll(
    /(?!\n)\p{Cc}|[\p{Cf}\u2028\u2029\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu,
    (char) =>
      // one escape for each UTF-16 unit, which is what JSON's own escape is: a character past the
      // BMP is two, and a lone half of one is not the character
      Array.from(
        { length: char.length },
        (_, at) => `\\u${char.charCodeAt(at).toString(16).padStart(4, '0')}`
      ).join('')
  );
}
