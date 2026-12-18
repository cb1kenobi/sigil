import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

/** The toolchain's entry, run from source: what `sigil mcp` is when nothing is built. */
const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../src/sigil.ts');

/** What a tool call answers with, as far as these tests read one. */
export interface Answer {
  readonly content: readonly { readonly text?: string; readonly type: string }[];
  readonly isError?: boolean;
  readonly structuredContent?: Record<string, unknown>;
}

/** What a JSON-RPC response carries. */
interface Response {
  readonly error?: { readonly code: number; readonly message: string };
  readonly id: number;
  readonly result?: unknown;
}

/** The servers a test started and has not finished with, so a failed one is not left running. */
const started = new Set<McpClient>();

/** Ends every server a test left running, which the sessions of each die with. */
export function endClients(): void {
  for (const client of started) {
    client.child.kill('SIGKILL');
  }
  started.clear();
}

/** A client of `sigil mcp`, over the child's stdin and stdout. */
export class McpClient {
  readonly child: ChildProcessByStdio<Writable, Readable, Readable>;
  /** What the server wrote to stderr, which is where a warning goes. */
  stderr = '';
  /** Resolves once the server has gone, with how. */
  readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  readonly #waiting = new Map<number, (response: Response) => void>();
  #id = 0;

  /**
   * @param args - What follows `sigil mcp`: its flags.
   * @param env - What to set in the server's environment, over the test's own.
   * @param cwd - Where to start the server. The test's own by default.
   */
  constructor(args: readonly string[] = [], env: Record<string, string> = {}, cwd?: string) {
    this.child = spawn(process.execPath, [entry, 'mcp', ...args], {
      cwd,
      env: { ...process.env, NODE_NO_WARNINGS: '1', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child.stderr.setEncoding('utf-8').on('data', (chunk: string) => {
      this.stderr += chunk;
    });
    started.add(this);
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const response = JSON.parse(line) as Response;
      this.#waiting.get(response.id)?.(response);
      this.#waiting.delete(response.id);
    });
    this.exited = new Promise((settle) => {
      this.child.on('close', (code, signal) => {
        started.delete(this);
        settle({ code, signal });
      });
    });
  }

  /** Sends a request and resolves with its response. */
  request(method: string, params: Record<string, unknown> = {}): Promise<Response> {
    return new Promise((settle) => {
      const id = ++this.#id;
      this.#waiting.set(id, settle);
      this.child.stdin.write(`${JSON.stringify({ id, jsonrpc: '2.0', method, params })}\n`);
    });
  }

  /** Negotiates, as a client does first. */
  async initialize(): Promise<Record<string, unknown>> {
    const response = await this.request('initialize', {
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
      protocolVersion: '2025-11-25',
    });
    return response.result as Record<string, unknown>;
  }

  /** Calls a tool. */
  async call(name: string, args: Record<string, unknown> = {}): Promise<Answer> {
    const response = await this.request('tools/call', { arguments: args, name });
    if (response.error) {
      throw new Error(`${name}: ${response.error.message}`);
    }
    return response.result as Answer;
  }

  /** The text of a call's answer. */
  async text(name: string, args: Record<string, unknown> = {}): Promise<string> {
    const answer = await this.call(name, args);
    return answer.content.map((part) => part.text ?? '').join('\n');
  }

  /** Closes stdin, which is how a client says it is done. */
  close(): void {
    this.child.stdin.end();
  }
}

/** Where the example this suite drives is built to. */
export const hello: string = join(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../..'),
  'examples/hello/dist/hello.mjs'
);
