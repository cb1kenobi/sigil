/**
 * The MCP protocol over stdio: newline-delimited JSON-RPC 2.0, and a table of
 * tools to answer for.
 *
 * Written by hand rather than over the official SDK, which would be this
 * package's first dependency and its larger half: the stdio transport is a
 * line reader and `JSON.stringify`, and the methods a tool server answers are
 * five. What that costs is following the specification's revisions here, which
 * an SDK would only move to its own release notes.
 *
 * It knows nothing of what a tool does. `mcpCommand()` hands it tools whose
 * calls run in a child process (`server.ts`), and `sigil mcp` in `@ttylabs/cli`
 * hands it tools whose calls drive a program under a pty -- the protocol is one
 * definition, published as `@ttylabs/mcp/protocol`, and both are its callers
 * (SIG-1268).
 */

import type { RemoteAnswer, RemoteQuestion } from '@ttylabs/sigil/components/prompt';
import type { ProgressUpdate } from '@ttylabs/sigil/output';
import type { ToolAnnotations } from '@ttylabs/sigil/reference';
import { createInterface } from 'node:readline';

/**
 * The protocol revisions this server speaks, newest first. A client asking for
 * one of them gets it; any other gets the newest, which is the negotiation the
 * specification describes -- the client decides whether it can go on.
 */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;

/** One part of what a tool answers with. */
export type ToolContent =
  | { readonly text: string; readonly type: 'text' }
  | { readonly data: string; readonly mimeType: string; readonly type: 'image' };

/** What `tools/call` answers with. */
export interface ToolResult {
  readonly content: readonly ToolContent[];
  readonly isError?: boolean;
  readonly structuredContent?: Record<string, unknown>;
}

/** What a tool's call is handed besides its arguments. */
export interface ToolCall {
  /** The protocol revision elicitation speaks, or `false` where the client cannot elicit. */
  readonly elicits: string | false;
  /** Asks the client's user a question. Only meaningful where `elicits` is not `false`. */
  readonly elicit: (question: RemoteQuestion) => Promise<RemoteAnswer>;
  /** Tells the client how far along the call is. A no-op where it sent no progress token. */
  readonly progress: (update: ProgressUpdate) => void;
  /** Whether the client asked for progress, by sending a token. */
  readonly reports: boolean;
  /**
   * Aborted when the client cancels the call and when stdin closes, which is when
   * a call that holds something -- a child process, a wait -- lets it go. A call
   * that waits on `elicit()` has to honor it too: the question is not cancelled
   * with the call, and the server ends only once every call has settled.
   */
  readonly signal: AbortSignal;
}

/** One tool, as `tools/list` describes it, and what answers it. */
export interface ProtocolTool {
  readonly annotations?: ToolAnnotations & { readonly openWorldHint?: boolean };
  readonly call: (args: Record<string, unknown>, call: ToolCall) => Promise<ToolResult>;
  readonly description?: string;
  readonly inputSchema: Record<string, unknown>;
  readonly name: string;
  readonly title?: string;
}

/** What `serveTools()` is told. */
export interface ServeOptions {
  /** Sent in `initialize` as `instructions`. */
  readonly instructions?: string;
  /** Where lines come from. `process.stdin` by default. */
  readonly input?: NodeJS.ReadableStream;
  /** The program's name, for `serverInfo`. */
  readonly name: string;
  /** Where lines go. `process.stdout` by default. */
  readonly output?: NodeJS.WritableStream;
  readonly tools: readonly ProtocolTool[];
  readonly version: string;
}

/** A JSON-RPC message, as far as this server reads one. */
interface Message {
  readonly error?: unknown;
  readonly id?: number | string | null;
  readonly jsonrpc?: unknown;
  readonly method?: unknown;
  readonly params?: Record<string, unknown>;
  readonly result?: unknown;
}

/**
 * A prompt's question as an elicitation's `requestedSchema`: an object of one
 * property, `value`, which is the restricted shape the specification allows --
 * a string, a boolean, a string out of a list, or (from `2025-11-25`) a list of
 * them. A choice is offered by its label; the prompt maps the label back.
 *
 * @param question - The question.
 * @returns The schema.
 */
export function elicitationSchema(question: RemoteQuestion): Record<string, unknown> {
  const labels = question.choices?.map((choice) => choice.label) ?? [];
  const value =
    question.kind === 'confirm'
      ? {
          type: 'boolean',
          ...(typeof question.default === 'boolean' ? { default: question.default } : {}),
        }
      : question.kind === 'text'
        ? {
            type: 'string',
            ...(typeof question.default === 'string' ? { default: question.default } : {}),
          }
        : question.kind === 'select'
          ? { enum: labels, type: 'string' }
          : {
              items: { enum: labels, type: 'string' },
              ...(question.min ? { minItems: question.min } : {}),
              ...(question.max !== undefined ? { maxItems: question.max } : {}),
              type: 'array',
            };
  return {
    properties: { value: { title: question.message, ...value } },
    required: ['value'],
    type: 'object',
  };
}

/**
 * A tool as `tools/list` describes it.
 *
 * @param program - What the program is called, for the title when the tool has none.
 * @param tool - The tool.
 * @returns The description.
 */
function described(program: string, tool: ProtocolTool): Record<string, unknown> {
  return {
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
    ...(tool.description ? { description: tool.description } : {}),
    inputSchema: tool.inputSchema,
    name: tool.name,
    title: tool.title ?? `${program} ${tool.name}`,
  };
}

/**
 * Serves tools until the input closes.
 *
 * Answers `initialize` (negotiating a revision), `ping`, `tools/list` and
 * `tools/call`, honors `notifications/cancelled`, and sends
 * `notifications/progress` and `elicitation/create` for a call that asks. Calls
 * run concurrently, so a slow one does not hold up a ping or the cancellation of
 * itself. When the input closes every call still running is aborted through its
 * `signal`, and this resolves once each has settled.
 *
 * @param opts - The tools, and what to say about them.
 */
export async function serveTools(opts: ServeOptions): Promise<void> {
  const byName = new Map(opts.tools.map((tool) => [tool.name, tool]));
  const output = opts.output ?? process.stdout;

  // what `initialize` settled, which decides whether a prompt can be an
  // elicitation and which schema shapes it may use (SIG-722)
  let negotiated: string = PROTOCOL_VERSIONS[0];
  let elicits = false;

  // the server's own requests to the client, answered on the same stream
  const asked = new Map<string, (response: Message) => void>();
  let asking = 0;

  const running = new Map<number | string, AbortController>();
  const cancelled = new Set<number | string>();
  const pending = new Set<Promise<void>>();

  const send = (message: Record<string, unknown>): void => {
    output.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  };
  const reply = (id: number | string, result: unknown): void => send({ id, result });
  const fail = (id: number | string | null, code: number, message: string): void =>
    send({ error: { code, message }, id });
  const askClient = (method: string, params: Record<string, unknown>): Promise<Message> => {
    const id = `sigil-${++asking}`;
    return new Promise((resolve) => {
      asked.set(id, resolve);
      send({ id, method, params });
    });
  };

  const handle = async (message: Message): Promise<void> => {
    const { id, method, params } = message;
    const request = id !== undefined && id !== null;

    if (message.jsonrpc !== '2.0' || typeof method !== 'string') {
      if (request) {
        fail(id, -32600, 'Invalid Request');
      }
      return;
    }

    switch (method) {
      case 'initialize': {
        const wanted = params?.protocolVersion;
        const protocolVersion =
          PROTOCOL_VERSIONS.find((it) => it === wanted) ?? PROTOCOL_VERSIONS[0];
        negotiated = protocolVersion;
        // elicitation is `2025-06-18`'s, and a client says it can by declaring it
        const capabilities = params?.capabilities as Record<string, unknown> | undefined;
        elicits = capabilities?.elicitation !== undefined && protocolVersion >= '2025-06-18';
        if (request) {
          reply(id, {
            capabilities: { tools: { listChanged: false } },
            ...(opts.instructions ? { instructions: opts.instructions } : {}),
            protocolVersion,
            serverInfo: { name: opts.name, version: opts.version },
          });
        }
        return;
      }
      case 'ping':
        if (request) {
          reply(id, {});
        }
        return;
      case 'tools/list':
        if (request) {
          reply(id, { tools: opts.tools.map((tool) => described(opts.name, tool)) });
        }
        return;
      case 'tools/call': {
        if (!request) {
          return;
        }
        // `running` is keyed by id, so a second live call under one would take the
        // first's controller, and nothing could abort the first again (SIG-1406)
        if (running.has(id)) {
          fail(id, -32600, 'Invalid Request: a call with this id is still running');
          return;
        }
        const tool = byName.get(String(params?.name));
        if (!tool) {
          fail(id, -32602, `Unknown tool: ${String(params?.name)}`);
          return;
        }
        const args = params?.arguments ?? {};
        if (typeof args !== 'object' || args === null || Array.isArray(args)) {
          fail(id, -32602, 'Invalid arguments: expected an object');
          return;
        }

        // progress is sent only where the client asked for it with a token, and
        // only when it grows, which the specification requires of it
        const token = (params?._meta as Record<string, unknown> | undefined)?.progressToken as
          | number
          | string
          | undefined;
        let last = -Infinity;

        const controller = new AbortController();
        running.set(id, controller);
        let result: ToolResult;
        try {
          result = await tool.call(args as Record<string, unknown>, {
            elicit: async (question) => {
              const response = await askClient('elicitation/create', {
                message: question.message,
                requestedSchema: elicitationSchema(question),
              });
              const outcome = response.result as
                | { action?: unknown; content?: Record<string, unknown> }
                | undefined;
              return outcome?.action === 'accept'
                ? { answered: true, value: outcome.content?.value }
                : { answered: false };
            },
            elicits: elicits ? negotiated : false,
            progress: (update) => {
              if (token === undefined || !(update.progress > last)) {
                return;
              }
              last = update.progress;
              send({
                method: 'notifications/progress',
                params: {
                  ...(update.message ? { message: update.message } : {}),
                  progress: update.progress,
                  progressToken: token,
                  ...(update.total !== undefined ? { total: update.total } : {}),
                },
              });
            },
            reports: token !== undefined,
            signal: controller.signal,
          });
        } catch (err) {
          // a cancelled call that throws is as unanswered as one that returns
          if (cancelled.delete(id)) {
            return;
          }
          throw err;
        } finally {
          running.delete(id);
        }
        // a cancelled request is not answered, which is what the specification
        // asks of the receiver of the cancellation
        if (cancelled.delete(id)) {
          return;
        }
        reply(id, result);
        return;
      }
      case 'notifications/cancelled': {
        const target = params?.requestId as number | string | undefined;
        if (target !== undefined && running.has(target)) {
          cancelled.add(target);
          running.get(target)!.abort();
        }
        return;
      }
      default:
        if (request) {
          fail(id, -32601, `Method not found: ${method}`);
        }
    }
  };

  const lines = createInterface({ crlfDelay: Infinity, input: opts.input ?? process.stdin });
  for await (const line of lines) {
    if (line.trim() === '') {
      continue;
    }

    let message: Message;
    try {
      message = JSON.parse(line) as Message;
    } catch {
      fail(null, -32700, 'Parse error');
      continue;
    }
    if (message === null || typeof message !== 'object' || Array.isArray(message)) {
      fail(null, -32600, 'Invalid Request');
      continue;
    }

    // a response to a request of the server's own, which is an elicitation
    if (message.method === undefined && typeof message.id === 'string' && asked.has(message.id)) {
      asked.get(message.id)!(message);
      asked.delete(message.id);
      continue;
    }

    // concurrently, so a slow call does not hold up a ping or a cancellation
    // of itself, which is the one message it has to let through
    const handled = handle(message).catch((err: unknown) => {
      if (message.id !== undefined && message.id !== null) {
        fail(message.id, -32603, err instanceof Error ? err.message : String(err));
      }
    });
    pending.add(handled);
    void handled.finally(() => pending.delete(handled));
  }

  // the input closed: the client is gone, and so is anybody to answer
  for (const controller of running.values()) {
    controller.abort();
  }
  await Promise.allSettled(pending);
}
