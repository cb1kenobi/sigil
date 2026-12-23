/**
 * What `mcpCommand()` serves: an app's commands as tools, one child process per
 * call. The protocol itself is `protocol.ts`'s, which `@ttylabs/mcp/protocol`
 * publishes for any other server of tools (SIG-1268).
 *
 * ## Why a child per call
 *
 * The command runs where its writes cannot reach the protocol. A command that
 * prints to stdout -- which is most of them -- would write into the JSON-RPC
 * stream if it ran in this process, and everything process-wide would leak from
 * one call into the next: `process.exitCode`, the quiet axis, the locale, the
 * working directory, and a command that calls `process.exit()`. A child gives
 * each call a fresh process, and its stdout becomes the call's text where the
 * command returned nothing.
 */

import { type ProtocolTool, serveTools, type ToolCall, type ToolResult } from './protocol.js';
import type { ParseState } from '@ttylabs/sigil';
import type { RemoteAnswer, RemoteQuestion } from '@ttylabs/sigil/components/prompt';
import type { ProgressUpdate } from '@ttylabs/sigil/output';
import { commandSurface, type CommandInputSchema, inputSchemas } from '@ttylabs/sigil/reference';
import { spawn } from 'node:child_process';
import { basename } from 'node:path';

/** The flag a call's child is started with. */
export const CALL_FLAG = '--mcp-call';

/**
 * How long a call waits after its child exits for the child's pipes to close,
 * which they do with it unless a process it started holds them open.
 */
const EXIT_GRACE_MS = 250;

/**
 * How long a child that was told to end has before it is killed. Short, because
 * a client that closed the server's input signals the server itself a few
 * seconds later, and a server that is gone kills nothing.
 */
const KILL_GRACE_MS = 1000;

/** What `mcpCommand()` may be told. */
export interface McpOptions {
  /**
   * Commands to leave out, each as its path in words -- `'db migrate'`. A hidden
   * command is left out already.
   */
  readonly exclude?: readonly string[];
  /** The version `initialize` reports. The schema's `version` by default. */
  readonly version?: string;
}

/** One tool, and the command it calls. */
interface Tool {
  readonly entry: CommandInputSchema;
  readonly name: string;
}

/**
 * What the server sends a call's child: the call, and the answers to the
 * questions the child asked (SIG-722).
 */
export type ToChild =
  | {
      readonly arguments: Record<string, unknown>;
      /** The protocol revision elicitation speaks, or `false` where the client cannot elicit. */
      readonly elicit: string | false;
      readonly path: readonly string[];
      /** Whether the client asked for progress, by sending a token. */
      readonly progress: boolean;
      readonly type: 'call';
    }
  | { readonly answer: RemoteAnswer; readonly id: number; readonly type: 'elicited' };

/** What a call's child sends the server: progress, questions, and its answer. */
export type FromChild =
  | ({ readonly type: 'answer' } & Answer)
  | { readonly id: number; readonly question: RemoteQuestion; readonly type: 'elicit' }
  | ({ readonly type: 'progress' } & ProgressUpdate);

/** What a call's child sends back. */
export type Answer =
  | { readonly ok: true; readonly value?: unknown }
  | {
      readonly error: { readonly code?: string; readonly message: string; readonly name?: string };
      readonly ok: false;
    };

/**
 * A command's tool name: its path joined with `_`, or the program's name for the
 * root. MCP allows letters, digits, `_`, `-` and `.` and up to 128 of them, so
 * anything else a route name holds becomes `_`.
 *
 * @param program - What the program is called.
 * @param path - The command's path.
 * @returns The name.
 */
export function toolName(program: string, path: readonly string[]): string {
  const raw = path.length > 0 ? path.join('_') : program;
  return raw.replaceAll(/[^A-Za-z0-9_.-]/g, '_').slice(0, 128) || 'run';
}

/**
 * The path of the command this server is, from the root: its own name and its
 * ancestors', which the parse put on `contexts` innermost first.
 *
 * @param state - The parse state `mcpCommand()`'s `run()` was handed.
 * @returns The path.
 */
export function ownPath(state: ParseState): string[] {
  return state.contexts
    .slice(0, -1)
    .map((cmd) => cmd.name)
    .reverse();
}

/**
 * The tools an app serves: every runnable command but the server itself and
 * what is under it, what `exclude` names, and any command with a `default`
 * subcommand, whose call would run that subcommand (SIG-1405).
 *
 * @param state - The parse state.
 * @param opts - The server's options.
 * @returns The program's name and the tools.
 * @throws Where two commands come to one tool name, naming both.
 */
export async function toolsOf(
  state: ParseState,
  opts: McpOptions
): Promise<{ instructions?: string; program: string; tools: Tool[] }> {
  const own = ownPath(state);
  const program = state.schema.name ?? basename(process.argv[1] ?? 'cli');
  // `current`: the tools are what this run's user could type, so a command whose feature is
  // off is not a tool, and nothing in the list says one exists
  const surface = await commandSurface({ ...state.schema, name: program }, { gates: 'current' });
  const excluded = new Set((opts.exclude ?? []).map((it) => it.trim().split(/\s+/).join(' ')));

  // a call sends the command's path and no more, and the parser dispatches the `default`
  // child of the command argv stops at, hidden or excluded or not
  const dispatching = new Set(
    surface.commands.filter((it) => it.default).map((it) => it.path.slice(0, -1).join(' '))
  );

  const tools: Tool[] = [];
  const named = new Map<string, string>();
  for (const entry of inputSchemas(surface).commands) {
    const under = own.length > 0 && own.every((segment, i) => entry.path[i] === segment);
    const path = entry.path.join(' ');
    if (under || excluded.has(path) || dispatching.has(path)) {
      continue;
    }

    const name = toolName(program, entry.path);
    const other = named.get(name);
    if (other !== undefined) {
      // refused rather than numbered: a tool name is what an agent calls, so one
      // that changes with the order commands were declared in is an agent
      // calling the wrong command after an unrelated edit
      throw new Error(
        `"${other}" and "${entry.path.join(' ')}" are both the MCP tool "${name}"; leave one out with exclude`
      );
    }
    named.set(name, entry.path.join(' '));
    tools.push({ entry, name });
  }

  const root = surface.commands.find((cmd) => cmd.path.length === 0);
  return { instructions: root?.desc, program, tools };
}

/**
 * How to start this app again: the same runtime and the same entry, unless the
 * app is a single executable, where the executable is the entry.
 *
 * Node's single executable applications say so through `node:sea`, and a Bun
 * compiled binary puts its entry under a virtual `/$bunfs/` path; either way
 * `process.argv[1]` is not a script to hand back.
 *
 * @returns The command and the arguments before the app's own.
 */
function self(): [string, string[]] {
  const sea = process.getBuiltinModule?.('node:sea') as { isSea?: () => boolean } | undefined;
  const script = process.argv[1];

  if (sea?.isSea?.() || !script || /^\/\$bunfs\/|[\\/]~BUN[\\/]/.test(script)) {
    return [process.execPath, []];
  }
  return [process.execPath, [...process.execArgv, script]];
}

/**
 * What a call's child came to, as a `tools/call` result.
 *
 * A value goes in as JSON text and, where it is an object, as
 * `structuredContent` too; a command that returned nothing answers with what it
 * printed. A failure is `isError` with the error's message, and its name and
 * `code` in `structuredContent` -- a usage error's code is what lets an agent
 * tell a call it got wrong from a command that broke. A child that ended without
 * an answer -- it called `process.exit()`, or crashed hard -- is a failure with
 * what it wrote to stderr.
 */
function resultOf(
  answer: Answer | undefined,
  stdout: string,
  stderr: string,
  status: string
): ToolResult {
  if (answer?.ok === true) {
    const { value } = answer;
    if (value === undefined) {
      return { content: [{ text: stdout.trimEnd(), type: 'text' }] };
    }
    const structured =
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? { structuredContent: value as Record<string, unknown> }
        : {};
    return {
      content: [{ text: JSON.stringify(value, undefined, 2), type: 'text' }],
      ...structured,
    };
  }

  if (answer?.ok === false) {
    return {
      content: [{ text: answer.error.message, type: 'text' }],
      isError: true,
      structuredContent: { error: answer.error },
    };
  }

  return {
    content: [
      { text: stderr.trim() || `The command ended without an answer (${status})`, type: 'text' },
    ],
    isError: true,
  };
}

/**
 * Runs one tool call in a child process.
 *
 * @param own - The server command's path, which the child is started at.
 * @param tool - The tool.
 * @param args - The call's arguments.
 * @param along - The call's own: what to do with progress and questions, whether to ask for
 *   them, and the signal that kills the child when the call is cancelled.
 * @returns The result.
 */
function call(
  own: readonly string[],
  tool: Tool,
  args: Record<string, unknown>,
  along: ToolCall
): Promise<ToolResult> {
  return new Promise((resolve) => {
    const [command, before] = self();
    const child = spawn(command, [...before, ...own, CALL_FLAG], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    // a cancelled call, and a client that has gone, end the child: asked first, and
    // killed if it is still there after the grace, since a command may handle
    // `SIGTERM` and carry on. Windows has no signal to handle, so the first kill
    // ends the child there
    let killer: NodeJS.Timeout | undefined;
    const end = (): void => {
      // a child that has exited has nothing to wait for, and a timer set now
      // would hold the server open after stdin closed
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        killer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
      }
    };
    child.once('exit', () => clearTimeout(killer));
    if (along.signal.aborted) {
      end();
    } else {
      along.signal.addEventListener('abort', end, { once: true });
    }

    let stdout = '';
    let stderr = '';
    let answer: Answer | undefined;
    let grace: NodeJS.Timeout | undefined;
    const settle = (result: ToolResult): void => {
      clearTimeout(grace);
      resolve(result);
    };
    child.stdout!.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr!.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('message', (raw) => {
      const message = raw as FromChild;
      if (message.type === 'answer') {
        answer = message;
      } else if (message.type === 'progress') {
        along.progress(message);
      } else if (message.type === 'elicit') {
        void along.elicit(message.question).then((reply) => {
          if (child.connected) {
            child.send({ answer: reply, id: message.id, type: 'elicited' } satisfies ToChild);
          }
        });
      }
    });
    child.on('error', (err) => {
      // no `exit` follows a child that never started
      if (child.pid === undefined) {
        clearTimeout(killer);
      }
      settle({ content: [{ text: err.message, type: 'text' }], isError: true });
    });
    child.on('close', (code, signal) => {
      settle(resultOf(answer, stdout, stderr, signal ?? `exit code ${code}`));
    });
    child.on('exit', (code, signal) => {
      // the pipes close with the child unless a process it started holds them,
      // and then `close` never comes. What the child wrote before it exited is
      // read well inside the grace; what that other process writes is not the
      // call's
      grace = setTimeout(() => {
        child.stdout!.destroy();
        child.stderr!.destroy();
        settle(resultOf(answer, stdout, stderr, signal ?? `exit code ${code}`));
      }, EXIT_GRACE_MS);
    });

    child.send({
      arguments: args,
      elicit: along.elicits,
      path: tool.entry.path,
      progress: along.reports,
      type: 'call',
    } satisfies ToChild);
  });
}

/**
 * Serves the app's commands until stdin closes.
 *
 * @param state - The parse state `mcpCommand()`'s `run()` was handed.
 * @param opts - The server's options.
 */
export async function serve(state: ParseState, opts: McpOptions): Promise<void> {
  const own = ownPath(state);
  const { instructions, program, tools } = await toolsOf(state, opts);
  const declared = state.schema.version;
  const version =
    opts.version ??
    (typeof declared === 'function'
      ? declared()
      : typeof declared === 'string'
        ? declared
        : '0.0.0');

  await serveTools({
    instructions,
    name: program,
    tools: tools.map((tool): ProtocolTool => ({
      annotations: tool.entry.annotations,
      call: (args, along) => call(own, tool, args, along),
      description: tool.entry.description || undefined,
      inputSchema: tool.entry.inputSchema as Record<string, unknown>,
      name: tool.name,
      title: [program, ...tool.entry.path].join(' '),
    })),
    version,
  });
}
