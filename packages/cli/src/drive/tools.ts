/**
 * The tools `sigil mcp` serves: start a program under a pty, press keys, read
 * the screen, wait, resize, stop (SIG-1268).
 *
 * A tool is a function from arguments to a result, and every failure an agent
 * can cause -- a name that is not a session, a key that is not a key, a program
 * that is not there -- is an `isError` result with a message it can act on, never
 * a JSON-RPC error: the protocol was fine, the call was wrong.
 */

import { describeLimits } from './limits.ts';
import { footer, INCOMPLETE_OUTPUT, screenText, styleRuns } from './screen.ts';
import { MAX_SCREENSHOT_CELLS, screenPng } from './screenshot.ts';
import { sizeOf, type Session, type WaitReason } from './session.ts';
import { Sessions } from './sessions.ts';
import { type ProtocolTool, type ToolResult } from '@ttylabs/mcp/protocol';

/** How long a wait lasts when nothing says. */
const DEFAULT_TIMEOUT_MS = 5000;

/** The longest a wait may last, so a call cannot hold a session's agent for ever. */
const MAX_TIMEOUT_MS = 600_000;

/** How long output has to be quiet after a key for the screen to be read. */
const DEFAULT_SETTLE_MS = 100;

/**
 * The longest a key waits for the screen to settle, which a spinner never lets it do.
 * A frame of synchronized output still open then has up to a second more.
 */
const SETTLE_CAP_MS = 2000;

/** How long output has to be quiet for `app_wait` with nothing else to wait for. */
const DEFAULT_IDLE_MS = 300;

/** What each wait's reason is called to the reader. */
const REASONS: Record<WaitReason, string> = {
  exit: 'the program ended',
  idle: 'the screen went quiet',
  text: 'the text appeared',
  timeout: 'timed out',
};

const FORMAT = {
  default: 'text',
  description:
    '"text" is the screen as plain cells. "styled" adds a list of the runs of cells that are not in the terminal\'s own colours -- bold, a colour, a highlighted row, which is how a focus shows.',
  enum: ['text', 'styled'],
  type: 'string',
};

const SETTLE = {
  default: DEFAULT_SETTLE_MS,
  description: `How long the output has to be quiet before the screen is read, at most ${SETTLE_CAP_MS}. 0 returns at once.`,
  maximum: SETTLE_CAP_MS,
  minimum: 0,
  type: 'integer',
};

const SESSION = { description: 'The session id app_start returned.', type: 'string' };

const SCROLLBACK = {
  description: 'Rows of history above the screen to include. Default 0.',
  minimum: 0,
  type: 'integer',
};

/**
 * An argument that must be a string.
 *
 * @param args - The call's arguments.
 * @param name - Which one.
 * @returns It.
 * @throws Where it is not a string.
 */
function text(args: Record<string, unknown>, name: string): string {
  const value = args[name];
  if (typeof value !== 'string') {
    throw new TypeError(`Expected ${name} to be a string`);
  }
  return value;
}

/**
 * An argument that, when there, must be a boolean. A client need not enforce the
 * schema, and reading `"true"` as false does the opposite of what was asked
 * without saying so: `paste` types the text key by key, so every line break is
 * an Enter, and `force` hangs up a program the agent meant to kill.
 *
 * @param args - The call's arguments.
 * @param name - Which one.
 * @returns It, or `false` where it is not there.
 * @throws Where it is there and not a boolean.
 */
function flag(args: Record<string, unknown>, name: string): boolean {
  const value = args[name] ?? false;
  if (typeof value !== 'boolean') {
    throw new TypeError(`Expected ${name} to be true or false`);
  }
  return value;
}

/**
 * An argument that, when there, must be a whole number in a range.
 *
 * @param args - The call's arguments.
 * @param name - Which one.
 * @param min - The least.
 * @param max - The most.
 * @returns It, or `undefined` where it was not given.
 * @throws Where it is not a whole number in the range.
 */
function whole(
  args: Record<string, unknown>,
  name: string,
  min: number,
  max: number
): number | undefined {
  const value = args[name];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Expected ${name} to be a whole number from ${min} to ${max}`);
  }
  return value;
}

/** The formats of a screen as text, which every tool that returns one takes. */
const TEXT_FORMATS = ['text', 'styled'] as const;

/** What `app_screen` takes: the text formats, and a picture. */
const SCREEN_FORMATS = [...TEXT_FORMATS, 'png'] as const;

/** How a call asked for the screen it gets back. */
interface ScreenOptions {
  format: (typeof TEXT_FORMATS)[number];
  scrollback: number | undefined;
}

/**
 * Reads `format` off a call, and is the one place that says which are accepted:
 * the error lists exactly `accepted`, so each tool's refusal names that tool's
 * formats and not another's. A tool reads it **first**, before it does anything
 * -- see `screenOptions()`.
 *
 * @param args - The call's arguments.
 * @param accepted - The formats this tool takes, the first of which is the default.
 * @returns The format.
 * @throws Where it is not one of `accepted`.
 */
function formatOf<F extends string>(args: Record<string, unknown>, accepted: readonly F[]): F {
  const format = args.format ?? accepted[0];
  const found = accepted.find((one) => one === format);
  if (found === undefined) {
    const quoted = accepted.map((one) => JSON.stringify(one));
    throw new TypeError(
      `Expected format to be ${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1)}`
    );
  }
  return found;
}

/**
 * Reads `format` and `scrollback` off a call. A tool that sends something to
 * the program reads them **before** it sends: a bad value refused after the
 * keys went through reads to the agent as nothing having happened, and the
 * retry presses them twice.
 *
 * @param args - The call's arguments.
 * @returns The options `screenResult()` takes.
 */
function screenOptions(args: Record<string, unknown>): ScreenOptions {
  const format = formatOf(args, TEXT_FORMATS);
  return { format, scrollback: whole(args, 'scrollback', 0, 100_000) };
}

/**
 * Reads `settle_ms` off a call, before anything is sent, for the reason
 * `screenOptions()` gives.
 *
 * @param args - The call's arguments.
 * @returns How long the output has to be quiet, in milliseconds.
 */
function settleMs(args: Record<string, unknown>): number {
  return whole(args, 'settle_ms', 0, SETTLE_CAP_MS) ?? DEFAULT_SETTLE_MS;
}

/**
 * The screen as a tool result: the text, and the facts about it in
 * `structuredContent` -- without the lines, which would be said twice.
 *
 * @param session - The session.
 * @param options - What `screenOptions()` read off the call.
 * @param waited - What a wait came to, to say beside the cursor.
 * @returns The result.
 */
function screenResult(
  session: Session,
  { format, scrollback }: ScreenOptions,
  waited?: { reason: WaitReason; waitedMs: number }
): ToolResult {
  const { emulator, exit } = session;
  let body = screenText(emulator, exit, { scrollback });
  if (waited !== undefined) {
    body += ` | waited ${waited.waitedMs} ms: ${REASONS[waited.reason]}`;
  }
  if (format === 'styled') {
    const runs = styleRuns(emulator);
    body += `\n\nstyles (rows and columns count from 0 at the top left of the screen):\n${runs.length > 0 ? runs.join('\n') : "(none: every cell is in the terminal's own colours)"}`;
  }
  const { cursor } = emulator;
  const history = Math.min(scrollback ?? 0, emulator.scrollbackLength);
  return {
    content: [{ text: body, type: 'text' }],
    structuredContent: {
      altScreen: emulator.altScreen,
      cols: emulator.cols,
      cursor: { visible: cursor.visible, x: cursor.x, y: cursor.y },
      exit: exit ?? null,
      // the cursor is screen-relative; the footer in the text counts the history
      // above the screen, which is this many rows
      history,
      rows: emulator.rows,
      running: exit === undefined,
      session: session.id,
      title: emulator.title,
      ...(waited ? { waited } : {}),
    },
  };
}

/**
 * Lets what was just sent land: waits for the output to go quiet, for as long
 * as `settle_ms` said and no longer than the cap.
 *
 * @param session - The session.
 * @param idleMs - What `settleMs()` read off the call.
 * @param signal - Ends the wait early.
 */
async function settle(session: Session, idleMs: number, signal: AbortSignal): Promise<void> {
  if (idleMs > 0) {
    await session.wait({ idleMs, signal, timeoutMs: SETTLE_CAP_MS });
  }
}

/**
 * A word of a command line, or a directory, as it is listed: quoted where it holds anything a line
 * could not carry, so an argument with a line break in it cannot write a line of its own.
 *
 * @param word - A command, an argument or a directory.
 * @returns It, or its JSON string.
 */
function shown(word: string): string {
  return /^[\w@%+=:,./\\-]+$/.test(word)
    ? word
    : // JSON leaves DEL, the C1 controls (U+009B is CSI) and the two Unicode line separators alone
      JSON.stringify(word).replaceAll(
        /[\u007f-\u009f\u2028\u2029]/g,
        (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
      );
}

/**
 * Turns a thrown error into the tool result the agent reads.
 *
 * @param err - What was thrown.
 * @returns A failed result.
 */
function failed(err: unknown): ToolResult {
  const message = err instanceof Error ? err.message : String(err);
  return { content: [{ text: message, type: 'text' }], isError: true };
}

/**
 * The tools, over a table of sessions.
 *
 * @param sessions - Where the sessions live.
 * @returns The tools, in the order a first use meets them.
 */
export function driveTools(sessions: Sessions): ProtocolTool[] {
  const tool = (
    definition: Omit<ProtocolTool, 'call'> & {
      run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<ToolResult>;
    }
  ): ProtocolTool => ({
    annotations: undefined,
    ...definition,
    call: async (args, call) => {
      try {
        return await definition.run(args, call.signal);
      } catch (err) {
        return failed(err);
      }
    },
  });

  return [
    tool({
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: true },
      description: `Start a program under a pseudo-terminal and give it a session id. It runs until app_stop or until this server exits, when every session is killed. There is no shell: command is one program and args are its arguments, so to run a shell line use command "sh" with args ["-c", "..."]. ${describeLimits(sessions.limits)} Follow with app_wait to see its first screen.`,
      inputSchema: {
        additionalProperties: false,
        properties: {
          args: {
            description: "The program's arguments.",
            items: { type: 'string' },
            type: 'array',
          },
          cols: {
            default: 80,
            description: 'Terminal width in cells.',
            maximum: 1000,
            minimum: 1,
            type: 'integer',
          },
          command: {
            description: 'The program: a name looked up on PATH, or a path.',
            type: 'string',
          },
          cwd: {
            description: `The working directory. Default: ${sessions.limits.cwd ?? "the server's"}.`,
            type: 'string',
          },
          env: {
            additionalProperties: { type: 'string' },
            description: "Environment variables, over the server's own.",
            type: 'object',
          },
          rows: {
            default: 24,
            description: 'Terminal height in cells.',
            maximum: 1000,
            minimum: 1,
            type: 'integer',
          },
        },
        required: ['command'],
        type: 'object',
      },
      name: 'app_start',
      run: async (args, signal) => {
        const argv = args.args ?? [];
        if (!Array.isArray(argv) || argv.some((arg) => typeof arg !== 'string')) {
          throw new TypeError('Expected args to be an array of strings');
        }
        const env = args.env;
        if (
          env !== undefined &&
          (env === null ||
            typeof env !== 'object' ||
            Array.isArray(env) ||
            Object.values(env).some((value) => typeof value !== 'string'))
        ) {
          throw new TypeError('Expected env to be an object of strings');
        }
        if (args.cwd !== undefined && typeof args.cwd !== 'string') {
          throw new TypeError('Expected cwd to be a string');
        }
        const session = await sessions.start({
          args: argv as string[],
          cols: sizeOf(args.cols, 80, 'cols'),
          command: text(args, 'command'),
          cwd: args.cwd as string | undefined,
          env: env as Record<string, string> | undefined,
          rows: sizeOf(args.rows, 24, 'rows'),
        });
        if (signal.aborted) {
          // the client cancelled and will not be told the id: nothing is left to find it
          await sessions.stop(session.id, true);
          throw new Error('The call was cancelled');
        }
        const { emulator } = session;
        return {
          content: [
            {
              text: `Started ${session.id}: ${session.command} (${session.pid === undefined ? 'pid not known' : `pid ${session.pid}`}), ${emulator.cols}x${emulator.rows}. Use app_wait to see its screen.`,
              type: 'text',
            },
          ],
          structuredContent: {
            cols: emulator.cols,
            pid: session.pid ?? null,
            rows: emulator.rows,
            session: session.id,
          },
        };
      },
      title: 'Start a program under a pty',
    }),

    tool({
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: true },
      description:
        'Press keys in a session and return the screen once it has gone quiet. Keys are separated by spaces and spelled as a sigil key binding is: single characters (q, A, /), names (enter, escape, tab, space, backspace, up, down, left, right, home, end, pageup, pagedown, f1..f12), and modifiers joined with + (ctrl+c, alt+x, shift+tab). Use app_type for text. Shift is written by case for a character: A, not shift+a.',
      inputSchema: {
        additionalProperties: false,
        properties: {
          format: FORMAT,
          keys: {
            description: 'For example "down down enter" or "ctrl+x ctrl+s".',
            type: 'string',
          },
          scrollback: SCROLLBACK,
          session: SESSION,
          settle_ms: SETTLE,
        },
        required: ['session', 'keys'],
        type: 'object',
      },
      name: 'app_keys',
      run: async (args, signal) => {
        const session = sessions.get(args.session);
        const keys = text(args, 'keys');
        const options = screenOptions(args);
        const idleMs = settleMs(args);
        session.press(keys);
        await settle(session, idleMs, signal);
        return screenResult(session, options);
      },
      title: 'Press keys',
    }),

    tool({
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: true },
      description:
        'Type text into a session, as a keyboard would, and return the screen once it has gone quiet. A line break is the Enter key. With paste, the text goes as one bracketed paste where the program asked for them.',
      inputSchema: {
        additionalProperties: false,
        properties: {
          format: FORMAT,
          paste: { default: false, description: 'Send the text as a paste.', type: 'boolean' },
          scrollback: SCROLLBACK,
          session: SESSION,
          settle_ms: SETTLE,
          text: { description: 'What to type.', type: 'string' },
        },
        required: ['session', 'text'],
        type: 'object',
      },
      name: 'app_type',
      run: async (args, signal) => {
        const session = sessions.get(args.session);
        const typed = text(args, 'text');
        const paste = flag(args, 'paste');
        const options = screenOptions(args);
        const idleMs = settleMs(args);
        session.type(typed, paste);
        await settle(session, idleMs, signal);
        return screenResult(session, options);
      },
      title: 'Type text',
    }),

    tool({
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        'Read the screen of a session now: the rows as drawn, the cursor, the title and whether the program is still running. With format "styled", also the runs of cells that are bold, coloured or highlighted. With format "png", an image of the screen at the terminal\'s own size, to judge how it looks (layout, colour, alignment); it comes with the one status line and no rows.',
      inputSchema: {
        additionalProperties: false,
        properties: {
          format: {
            ...FORMAT,
            description: `${FORMAT.description} "png" is a picture of the screen as it stands, for a terminal of at most ${MAX_SCREENSHOT_CELLS} cells; scrollback is for the text formats.`,
            enum: ['text', 'styled', 'png'],
          },
          scrollback: SCROLLBACK,
          session: SESSION,
        },
        required: ['session'],
        type: 'object',
      },
      name: 'app_screen',
      run: async (args) => {
        const session = sessions.get(args.session);
        const format = formatOf(args, SCREEN_FORMATS);
        if (format !== 'png') {
          return screenResult(session, screenOptions({ ...args, format }));
        }
        if (args.scrollback !== undefined && args.scrollback !== 0) {
          throw new TypeError(
            'Expected scrollback to be 0 with format "png", which is the screen alone'
          );
        }
        const png = await screenPng(session.emulator);
        // the facts are the text form's, without its rows: the picture is the screen
        const facts = screenResult(session, { format: 'text', scrollback: undefined });
        return {
          content: [
            { data: Buffer.from(png).toString('base64'), mimeType: 'image/png', type: 'image' },
            { text: footer(session.emulator, session.exit), type: 'text' },
          ],
          structuredContent: facts.structuredContent,
        };
      },
      title: 'Read the screen',
    }),

    tool({
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description: `Wait until the screen shows text, goes quiet for idle_ms, or the program ends -- whichever comes first -- or timeout_ms passes, and return the screen. With nothing to wait for, it waits for ${DEFAULT_IDLE_MS} ms of quiet. A program that animates never goes quiet, so wait for its text instead. A timeout is not an error: the result says why the wait ended. No wait, here or after keys, text or a resize, answers inside a frame a program marked as one (synchronized output, DECSET 2026) until it ends, has been open for a second or the program ends; that can run up to a second past timeout_ms, after which the screen is answered as it stands. A program built with a current sigil marks every frame. One that marks none can be answered with part of a frame: output arrives in pieces. Where part of a screen is missing, wait for text that belongs in it, or read it again with app_screen.`,
      inputSchema: {
        additionalProperties: false,
        properties: {
          exit: {
            default: false,
            description: 'Wait for the program to end, with no default quiet period.',
            type: 'boolean',
          },
          format: FORMAT,
          idle_ms: {
            description: 'Output has been quiet for this many milliseconds.',
            minimum: 1,
            type: 'integer',
          },
          scrollback: SCROLLBACK,
          session: SESSION,
          text: {
            description:
              'Text that is on the screen, matched exactly against its rows joined by line breaks.',
            type: 'string',
          },
          timeout_ms: {
            default: DEFAULT_TIMEOUT_MS,
            description: `Give up after this long, at most ${MAX_TIMEOUT_MS}.`,
            maximum: MAX_TIMEOUT_MS,
            minimum: 1,
            type: 'integer',
          },
        },
        required: ['session'],
        type: 'object',
      },
      name: 'app_wait',
      run: async (args, signal) => {
        const session = sessions.get(args.session);
        const wanted = args.text;
        if (wanted !== undefined && typeof wanted !== 'string') {
          throw new TypeError('Expected text to be a string');
        }
        if (wanted === '') {
          throw new TypeError('Expected text to be something to wait for, not an empty string');
        }
        const options = screenOptions(args);
        const exit = flag(args, 'exit');
        let idleMs = whole(args, 'idle_ms', 1, MAX_TIMEOUT_MS);
        if (idleMs === undefined && wanted === undefined && !exit) {
          idleMs = DEFAULT_IDLE_MS;
        }
        const waited = await session.wait({
          idleMs,
          signal,
          text: wanted,
          timeoutMs: whole(args, 'timeout_ms', 1, MAX_TIMEOUT_MS) ?? DEFAULT_TIMEOUT_MS,
        });
        return screenResult(session, options, waited);
      },
      title: 'Wait for the screen',
    }),

    tool({
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
      description:
        'Give a session a new terminal size and return the screen once the program has redrawn and gone quiet. The program is told by SIGWINCH.',
      inputSchema: {
        additionalProperties: false,
        properties: {
          cols: { maximum: 1000, minimum: 1, type: 'integer' },
          format: FORMAT,
          rows: { maximum: 1000, minimum: 1, type: 'integer' },
          scrollback: SCROLLBACK,
          session: SESSION,
          settle_ms: SETTLE,
        },
        required: ['session', 'cols', 'rows'],
        type: 'object',
      },
      name: 'app_resize',
      run: async (args, signal) => {
        const session = sessions.get(args.session);
        const cols = sizeOf(args.cols, undefined, 'cols');
        const rows = sizeOf(args.rows, undefined, 'rows');
        const options = screenOptions(args);
        const idleMs = settleMs(args);
        session.resize(cols, rows);
        await settle(session, idleMs, signal);
        return screenResult(session, options);
      },
      title: 'Resize',
    }),

    tool({
      annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: false },
      description:
        'End a session: hang the program up as closing its terminal would, kill it if it has not gone within a second and a half (or at once with force), forget the session, and return how it ended with the screen from just before and, where the program left output behind, after. A pty has one output stream, so what the program wrote to stderr is in the screen, not apart from it.',
      inputSchema: {
        additionalProperties: false,
        properties: {
          force: {
            default: false,
            description: 'Kill at once (SIGKILL on POSIX).',
            type: 'boolean',
          },
          scrollback: SCROLLBACK,
          session: SESSION,
        },
        required: ['session'],
        type: 'object',
      },
      name: 'app_stop',
      run: async (args) => {
        const session = sessions.get(args.session);
        // read before the hangup: a full-screen program leaves the alternate
        // screen as it ends, so what it was showing is gone from the emulator
        // by the time it has exited
        const options = screenOptions({ scrollback: args.scrollback });
        const force = flag(args, 'force');
        const before = screenResult(session, options);
        const { exit } = await sessions.stop(args.session, force);
        const after = screenResult(session, options);
        const body = (result: ToolResult): string => {
          const first = result.content[0];
          return first?.type === 'text' ? first.text : '';
        };
        // a program that drew on the main screen all along leaves the same one
        // behind, and saying it twice is noise; the footer differs, so the rows are compared
        const rows = (result: ToolResult): string =>
          body(result).split('\n').slice(0, -1).join('\n');
        const drew = rows(after).trim() !== '' && rows(after) !== rows(before);
        return {
          content: [
            {
              text: `${session.id} ${
                exit.signal ? `ended by ${exit.signal}` : `exited with code ${exit.code}`
              }${exit.outputMayBeIncomplete === true ? `; ${INCOMPLETE_OUTPUT}` : ''}.\n\nThe screen just before it was stopped:\n${body(before)}${
                drew
                  ? `\n\nThe screen after it ended, where it left something behind:\n${body(after)}`
                  : ''
              }`,
              type: 'text',
            },
          ],
          structuredContent: { exit, session: session.id },
        };
      },
      title: 'Stop a program',
    }),

    tool({
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "List the sessions this server holds: each one's id, command, working directory, size and whether it is running or how it ended. Ended sessions stay until app_stop forgets them. Use it when a session id is lost.",
      inputSchema: { additionalProperties: false, properties: {}, type: 'object' },
      name: 'app_list',
      run: async () => {
        const all = sessions.list();
        const lines = all.map((info) => {
          const state =
            info.exit === undefined
              ? 'running'
              : info.exit.signal
                ? `ended by ${info.exit.signal}`
                : `exited with code ${info.exit.code}`;
          const command = [info.command, ...info.args].map(shown).join(' ');
          return `${info.id} ${state}: ${command} (${info.pid === undefined ? 'pid not known' : `pid ${info.pid}`}), ${info.cols}x${info.rows}, in ${shown(info.cwd)}`;
        });
        return {
          content: [
            {
              text: lines.length > 0 ? lines.join('\n') : 'There are no sessions.',
              type: 'text',
            },
          ],
          structuredContent: {
            sessions: all.map((info) => ({
              args: info.args,
              cols: info.cols,
              command: info.command,
              cwd: info.cwd,
              exit: info.exit ?? null,
              id: info.id,
              pid: info.pid ?? null,
              rows: info.rows,
              running: info.exit === undefined,
            })),
          },
        };
      },
      title: 'List the sessions',
    }),

    tool({
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "Look an export of the installed @ttylabs/sigil up before importing it, which is how to find the right subpath without guessing. `name` is an export (createResource): it answers which subpath exports it, its signature, its JSDoc and the part of the documentation that shows it. Where `name` is a subpath (./components, @ttylabs/sigil/signals), it lists what that subpath exports. This is `sigil api`, and it reads the package the server was started in, or the toolchain's own copy where there is none; it runs no program and starts no session.",
      inputSchema: {
        additionalProperties: false,
        properties: {
          comments: {
            description:
              'Keep the JSDoc of the members inside the signature, where it describes them. Default false.',
            type: 'boolean',
          },
          name: {
            description:
              'An export, such as createResource or ResourceOptions, or a subpath, such as ./components.',
            minLength: 1,
            type: 'string',
          },
        },
        required: ['name'],
        type: 'object',
      },
      name: 'api_lookup',
      run: async (args) => {
        const query = text(args, 'name');
        if (query === '') {
          throw new TypeError('Expected name to be an export or a subpath, and it is empty');
        }
        const comments = flag(args, 'comments');
        // loaded here and not above: it reads declarations with a native parser, which a
        // server that is only ever asked to drive a program has no reason to start
        const { answer, NoSigilError, renderAnswer } = await import('../api/answer.ts');
        let answered;
        try {
          answered = answer({
            comments,
            fallback: true,
            from: sessions.limits.cwd ?? process.cwd(),
            query,
          });
        } catch (err) {
          if (err instanceof NoSigilError) {
            return failed(err);
          }
          throw err;
        }
        if (!answered.ok) {
          return {
            content: [{ text: answered.error, type: 'text' }],
            isError: true,
            structuredContent: { ...answered },
          };
        }
        return {
          content: [{ text: renderAnswer(answered), type: 'text' }],
          structuredContent: { ...answered },
        };
      },
      title: 'Look an export of @ttylabs/sigil up',
    }),
  ];
}
