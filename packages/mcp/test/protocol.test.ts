import { PROTOCOL_VERSIONS, type ProtocolTool, serveTools } from '../src/protocol.js';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';

/**
 * The protocol layer on its own, over streams in memory: what `@ttylabs/mcp/protocol`
 * publishes, and what both `mcpCommand()` and `sigil mcp` are served through
 * (SIG-1268). The end-to-end half is `mcp.test.ts` -- a real app over a real
 * stdio -- and `packages/cli/test/drive.test.ts`.
 */

/** A server over two streams, and the lines it has written. */
function server(tools: ProtocolTool[]): {
  done: Promise<void>;
  input: PassThrough;
  lines: () => Record<string, unknown>[];
  send: (message: Record<string, unknown>) => void;
} {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk: Buffer) => (text += chunk.toString()));
  return {
    done: serveTools({ input, name: 'probe', output, tools, version: '1.2.3' }),
    input,
    lines: () =>
      text
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    send: (message) => void input.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`),
  };
}

/** Lets what was sent be read and answered. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

const echo: ProtocolTool = {
  annotations: { openWorldHint: true, readOnlyHint: true },
  call: async (args) => ({ content: [{ text: `echo ${String(args.word)}`, type: 'text' }] }),
  description: 'Says a word back',
  inputSchema: { properties: { word: { type: 'string' } }, type: 'object' },
  name: 'echo',
};

describe('serveTools()', () => {
  it('should negotiate, list and call, whatever the tool is', async () => {
    const { done, input, lines, send } = server([echo]);
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
    send({ id: 2, method: 'tools/list' });
    send({ id: 3, method: 'tools/call', params: { arguments: { word: 'hi' }, name: 'echo' } });
    await settle();
    input.end();
    await done;

    const [init, list, called] = lines();
    expect(init?.result).toMatchObject({
      protocolVersion: '2024-11-05',
      serverInfo: { name: 'probe', version: '1.2.3' },
    });
    expect(list?.result).toMatchObject({
      tools: [
        {
          annotations: { openWorldHint: true, readOnlyHint: true },
          description: 'Says a word back',
          name: 'echo',
          title: 'probe echo',
        },
      ],
    });
    expect(called?.result).toStrictEqual({ content: [{ text: 'echo hi', type: 'text' }] });
  });

  it('should offer the newest revision to a client that asks for one it does not know', async () => {
    const { done, input, lines, send } = server([]);
    send({ id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
    await settle();
    input.end();
    await done;
    expect(lines()[0]?.result).toMatchObject({ protocolVersion: PROTOCOL_VERSIONS[0] });
  });

  it('should answer an unknown tool and an unknown method with their JSON-RPC errors', async () => {
    const { done, input, lines, send } = server([echo]);
    send({ id: 1, method: 'tools/call', params: { name: 'nope' } });
    send({ id: 2, method: 'no/such' });
    await settle();
    input.end();
    await done;
    expect(lines().map((line) => (line.error as { code: number }).code)).toStrictEqual([
      -32602, -32601,
    ]);
  });

  it('should abort a call that is cancelled and leave it unanswered', async () => {
    let aborted = false;
    const slow: ProtocolTool = {
      call: (_args, call) =>
        new Promise((resolve) => {
          call.signal.addEventListener('abort', () => {
            aborted = true;
            resolve({ content: [{ text: 'late', type: 'text' }] });
          });
        }),
      inputSchema: { type: 'object' },
      name: 'slow',
    };
    const { done, input, lines, send } = server([slow]);
    send({ id: 7, method: 'tools/call', params: { name: 'slow' } });
    await settle();
    send({ method: 'notifications/cancelled', params: { requestId: 7 } });
    await settle();
    expect(aborted).toBe(true);
    input.end();
    await done;
    expect(lines()).toStrictEqual([]);
  });

  it('should leave a cancelled call unanswered even where it then throws', async () => {
    const slow: ProtocolTool = {
      call: (_args, call) =>
        new Promise((_resolve, reject) => {
          call.signal.addEventListener('abort', () => reject(new Error('stopped')));
        }),
      inputSchema: { type: 'object' },
      name: 'slow',
    };
    const { done, input, lines, send } = server([slow]);
    send({ id: 7, method: 'tools/call', params: { name: 'slow' } });
    await settle();
    send({ method: 'notifications/cancelled', params: { requestId: 7 } });
    await settle();
    input.end();
    await done;
    expect(lines()).toStrictEqual([]);
  });

  it('should abort every call still running when the input closes, and wait for them', async () => {
    let aborted = false;
    const slow: ProtocolTool = {
      call: (_args, call) =>
        new Promise((resolve) => {
          call.signal.addEventListener('abort', () => {
            aborted = true;
            // a call lets go of what it holds a moment after it is told to
            setTimeout(() => resolve({ content: [{ text: 'let go', type: 'text' }] }), 30);
          });
        }),
      inputSchema: { type: 'object' },
      name: 'slow',
    };
    const { done, input, lines, send } = server([slow]);
    send({ id: 1, method: 'tools/call', params: { name: 'slow' } });
    await settle();
    input.end();
    await done;
    expect(aborted).toBe(true);
    // the server did not resolve until the call had settled, and it was answered
    expect(lines()[0]?.result).toMatchObject({ content: [{ text: 'let go' }] });
  });

  it('should refuse a reused id while its call is live, and still abort the first', async () => {
    // SIG-1406: the second call took the first's controller, so closing the input
    // aborted one of them or neither and the server waited for the other
    const aborted: unknown[] = [];
    const slow: ProtocolTool = {
      call: (args, call) =>
        new Promise((resolve) => {
          call.signal.addEventListener('abort', () => {
            aborted.push(args.word);
            resolve({ content: [{ text: String(args.word), type: 'text' }] });
          });
        }),
      inputSchema: { type: 'object' },
      name: 'slow',
    };
    const { done, input, lines, send } = server([slow]);
    const call = (id: number | string, word: string): void =>
      send({ id, method: 'tools/call', params: { arguments: { word }, name: 'slow' } });
    call(1, 'first');
    call(1, 'second');
    // a string is another id than the number that reads the same
    call('1', 'third');
    await settle();
    expect(lines()).toStrictEqual([
      expect.objectContaining({ error: expect.objectContaining({ code: -32600 }), id: 1 }),
    ]);
    expect(aborted).toStrictEqual([]);

    input.end();
    await done;
    expect(aborted).toStrictEqual(['first', 'third']);
    expect(
      lines()
        .slice(1)
        .map((line) => line.id)
    ).toStrictEqual([1, '1']);
  });

  it('should take an id again once its call has been answered', async () => {
    const { done, input, lines, send } = server([echo]);
    send({ id: 1, method: 'tools/call', params: { arguments: { word: 'a' }, name: 'echo' } });
    await settle();
    send({ id: 1, method: 'tools/call', params: { arguments: { word: 'b' }, name: 'echo' } });
    await settle();
    input.end();
    await done;
    expect(lines().map((line) => line.error)).toStrictEqual([undefined, undefined]);
  });

  it('should answer a tool that throws with an internal error, not a dead server', async () => {
    const broken: ProtocolTool = {
      call: () => Promise.reject(new Error('it broke')),
      inputSchema: { type: 'object' },
      name: 'broken',
    };
    const { done, input, lines, send } = server([broken, echo]);
    send({ id: 1, method: 'tools/call', params: { name: 'broken' } });
    send({ id: 2, method: 'tools/call', params: { arguments: { word: 'still' }, name: 'echo' } });
    await settle();
    input.end();
    await done;
    expect(lines()[0]?.error).toMatchObject({ code: -32603, message: 'it broke' });
    expect(lines()[1]?.result).toMatchObject({ content: [{ text: 'echo still' }] });
  });
});
