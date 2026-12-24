/**
 * A sigil app served over MCP, end to end (SIG-721): the fixture app's own
 * `mcp` command is started as a client would start it, and spoken to in
 * newline-delimited JSON-RPC over its stdin and stdout.
 */

import { PROTOCOL_VERSIONS, toolName } from '../src/index.js';
import { toolsOf } from '../src/server.js';
import { tempDir } from './temp.js';
import type { ParseState, Schema } from '@ttylabs/sigil';
import { type ChildProcessWithoutNullStreams, fork, spawn } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest';

const mcp = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(mcp, 'test', 'fixtures', 'app');

interface Response {
  readonly error?: { readonly code: number; readonly message: string };
  readonly id: number | string | null;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly result?: Record<string, unknown>;
}

/** A client over one server process. */
class Client {
  readonly #server: ChildProcessWithoutNullStreams;
  readonly #waiting = new Map<number | string | null, (response: Response) => void>();
  readonly lines: string[] = [];
  /** Notifications the server sent, in order. */
  readonly notifications: Response[] = [];
  /** Answers a request the server sends, which is an elicitation. */
  onRequest?: (request: Response) => Record<string, unknown>;
  #next = 1;

  constructor(cwd = app, env: NodeJS.ProcessEnv = process.env) {
    this.#server = spawn(process.execPath, ['dev.mjs', 'mcp'], { cwd, env });
    createInterface({ input: this.#server.stdout }).on('line', (line) => {
      this.lines.push(line);
      // every line on stdout has to be protocol: this throws on anything else,
      // which is the claim that a command's own output never reaches it
      const response = JSON.parse(line) as Response;
      if (response.method !== undefined && response.id !== undefined) {
        this.write({ id: response.id, jsonrpc: '2.0', result: this.onRequest?.(response) ?? {} });
        return;
      }
      if (response.method !== undefined) {
        this.notifications.push(response);
        return;
      }
      this.#waiting.get(response.id)?.(response);
      this.#waiting.delete(response.id);
    });
  }

  /** Sends a request and waits for its response. */
  request(method: string, params?: Record<string, unknown>): Promise<Response> {
    const id = this.#next++;
    const answered = this.expect(id);
    this.write({ id, jsonrpc: '2.0', method, params });
    return answered;
  }

  /** Waits for the response to an id, however it was sent. */
  expect(id: number | string | null): Promise<Response> {
    return new Promise((resolve) => this.#waiting.set(id, resolve));
  }

  /** Writes a message, or a raw line. */
  write(message: Record<string, unknown> | string): void {
    this.#server.stdin.write(
      `${typeof message === 'string' ? message : JSON.stringify(message)}\n`
    );
  }

  /** Closes stdin and waits for the server to exit. */
  close(): Promise<number | null> {
    return new Promise((resolve) => {
      this.#server.once('exit', (code) => resolve(code));
      this.#server.stdin.end();
    });
  }

  /** Whether the server has already exited. */
  get exited(): boolean {
    return this.#server.exitCode !== null || this.#server.signalCode !== null;
  }

  kill(signal?: NodeJS.Signals): void {
    this.#server.kill(signal);
  }
}

const clients: Client[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) {
    if (!client.exited) {
      client.kill();
    }
  }
});

/** A server, initialized, with the client capabilities given. */
async function connect(
  capabilities: Record<string, unknown> = {},
  cwd?: string,
  env?: NodeJS.ProcessEnv
): Promise<Client> {
  const client = new Client(cwd, env);
  clients.push(client);
  await client.request('initialize', {
    capabilities,
    clientInfo: { name: 'test', version: '0' },
    protocolVersion: PROTOCOL_VERSIONS[0],
  });
  client.write({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return client;
}

/** Calls a tool and answers with its result. */
async function callTool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const response = await client.request('tools/call', { arguments: args, name });
  expect(response.error).toBeUndefined();
  return response.result as {
    content: { text: string; type: string }[];
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
  };
}

describe('a sigil app over MCP', () => {
  it('should negotiate a protocol version and say what it is', async () => {
    const client = new Client();
    clients.push(client);

    const asked = await client.request('initialize', { protocolVersion: '2025-06-18' });
    expect(asked.result).toEqual({
      capabilities: { tools: { listChanged: false } },
      instructions: 'A fixture app',
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'fixture', version: '1.2.3' },
    });

    const unknown = await client.request('initialize', { protocolVersion: '1999-01-01' });
    expect(unknown.result?.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
  });

  it('should list every runnable command as a tool, and nothing that is not one', async () => {
    const client = await connect();
    const { tools } = (await client.request('tools/list')).result as {
      tools: {
        annotations?: unknown;
        inputSchema: { properties: object };
        name: string;
        title: string;
      }[];
    };

    // not the server itself, not a hidden command, not one `exclude` names, and
    // not `db`, which only lists what is under it
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'build',
      'crash',
      'db_migrate',
      'deploy',
      'echo',
      'fail',
      'grow',
      'linger',
      'orphan',
      'pick',
      'print',
      'read',
      'status',
      'stubborn',
      'tags',
      'wait',
    ]);

    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    expect(byName.get('status')?.annotations).toEqual({ idempotentHint: true, readOnlyHint: true });
    expect(byName.get('db_migrate')?.annotations).toEqual({ destructiveHint: true });
    expect(byName.get('db_migrate')?.title).toBe('fixture db migrate');
    expect(Object.keys(byName.get('echo')!.inputSchema.properties)).toEqual(['value']);
  });

  it('should offer a command behind a feature only where the run turned it on', async () => {
    const names = async (client: Client): Promise<string[]> =>
      ((await client.request('tools/list')).result as { tools: { name: string }[] }).tools.map(
        (tool) => tool.name
      );

    const off = await connect();
    const on = await connect({}, undefined, { ...process.env, FIXTURE_FEATURES: 'beta' });

    // absent, and nothing in the list says there is a feature to turn on
    expect(await names(off)).not.toContain('beta');
    expect(JSON.stringify((await off.request('tools/list')).result)).not.toMatch(/beta/u);
    expect(await names(on)).toContain('beta');
    // and the call is matched in the process that runs it, with what this one resolved
    expect((await callTool(on, 'beta')).structuredContent).toEqual({ beta: true });
    expect((await off.request('tools/call', { name: 'beta' })).error?.code).toBe(-32602);
  });

  it("should run a tool the app's own function turned on, which the process that runs it was not told again", async () => {
    // the function belongs to the run that started the server, and the call is matched by
    // a nested `main()` that was handed none -- so what the server listed is what is run
    const client = await connect({}, undefined, { ...process.env, FIXTURE_DECIDE: 'gamma' });

    expect(
      ((await client.request('tools/list')).result as { tools: { name: string }[] }).tools.map(
        (tool) => tool.name
      )
    ).toContain('gamma');
    expect((await callTool(client, 'gamma')).structuredContent).toEqual({ gamma: true });
  });

  it('should hand a positional starting with a dash to the command unchanged', async () => {
    // rebuilt as argv, `-5` would be an undeclared option and accepted as one
    const client = await connect();
    const result = await callTool(client, 'echo', { value: '-5' });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ value: '-5' });
  });

  it('should answer with what a command printed, and keep it out of the protocol', async () => {
    const client = await connect();
    const result = await callTool(client, 'print');

    expect(result.content).toEqual([{ text: 'hello from stdout', type: 'text' }]);
    // every line the server wrote was a JSON-RPC message, or the client above
    // would have thrown reading it
    expect(client.lines.every((line) => line.startsWith('{"jsonrpc":"2.0"'))).toBe(true);
    expect((await client.request('ping')).result).toEqual({});
  });

  it("should answer a crash with the error's message and no stack", async () => {
    // SIG-823: `crashes` keeps a crash's detail from a person at a terminal, and
    // this reader is usually an agent that can act on the message. The child
    // rethrows rather than rendering, so the setting is never read here
    const client = await connect();
    const result = await callTool(client, 'crash');

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ text: 'the config has no port', type: 'text' }]);
    expect(result.structuredContent).toEqual({
      error: { message: 'the config has no port', name: 'TypeError' },
    });
  });

  it('should report a usage error with its code, and a value the type refuses', async () => {
    const client = await connect();

    const missing = await callTool(client, 'fail');
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent).toMatchObject({
      error: { code: 'missing-option', name: 'UsageError' },
    });

    const invalid = await callTool(client, 'fail', { port: 'eighty' });
    expect(invalid.structuredContent).toMatchObject({ error: { code: 'invalid-value' } });

    const fine = await callTool(client, 'fail', { port: 8080 });
    expect(fine.structuredContent).toEqual({ port: 8080 });
  });

  it("should run a transform over a call's arguments, and report what it throws", async () => {
    const client = await connect();

    const refused = await callTool(client, 'read', { path: '../x' });
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent).toEqual({
      error: { code: 'invalid-value', message: 'The path may not contain ..', name: 'UsageError' },
    });
    expect((await callTool(client, 'read', { path: 'x' })).structuredContent).toEqual({
      path: 'x',
    });
  });

  it('should answer a protocol mistake with the JSON-RPC error for it', async () => {
    const client = await connect();

    expect((await client.request('tools/call', { name: 'nope' })).error?.code).toBe(-32602);
    expect((await client.request('resources/list')).error?.code).toBe(-32601);

    const parsed = client.expect(null);
    client.write('{not json');
    expect((await parsed).error?.code).toBe(-32700);
  });

  it('should kill a call that is cancelled, and not answer it', async () => {
    const client = await connect();
    const pidfile = join(tempDir('sigil-mcp-'), 'pid');

    let answered = false;
    const id = 'slow';
    void client.expect(id).then(() => (answered = true));
    client.write({
      id,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: { arguments: { pidfile }, name: 'wait' },
    });

    await until(() => existsSync(pidfile) && readFileSync(pidfile, 'utf8') !== '');
    const pid = Number(readFileSync(pidfile, 'utf8'));
    client.write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } });

    await until(() => !alive(pid));
    // still serving, and the cancelled call never answered
    expect((await client.request('ping')).result).toEqual({});
    expect(answered).toBe(false);
  });

  it('should answer a command that returns with a handle still open, and end its process', async () => {
    const client = await connect();
    const pidfile = join(tempDir('sigil-mcp-'), 'pid');

    const result = await callTool(client, 'linger', { pidfile });
    expect(result.structuredContent).toEqual({ lingered: true });
    const pid = Number(readFileSync(pidfile, 'utf8'));
    await until(() => !alive(pid));
  });

  it('should answer a command whose own child still holds its stdout', async () => {
    const client = await connect();
    const pidfile = join(tempDir('sigil-mcp-'), 'pid');

    try {
      const result = await callTool(client, 'orphan', { pidfile });
      expect(result.structuredContent).toEqual({ started: true });
    } finally {
      const [, grandchild] = readFileSync(pidfile, 'utf8').split(' ').map(Number);
      if (grandchild && alive(grandchild)) {
        process.kill(grandchild);
      }
    }
  });

  it('should not run a default child a parse hook added, through its parent (SIG-1405)', async () => {
    const client = await connect();
    const result = await callTool(client, 'grow');

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("did not stop at this tool's command");
  });

  it('should exit when the client closes stdin', async () => {
    const client = await connect();
    expect(await client.close()).toBe(0);
  });

  it('should not be kept open by a child that ignores SIGTERM after stdin closes', async () => {
    const client = await connect();
    const pidfile = join(tempDir('sigil-mcp-'), 'pid');
    client.write({
      id: 'stubborn',
      jsonrpc: '2.0',
      method: 'tools/call',
      params: { arguments: { pidfile }, name: 'stubborn' },
    });
    await until(() => existsSync(pidfile) && readFileSync(pidfile, 'utf8') !== '');
    const pid = Number(readFileSync(pidfile, 'utf8'));

    try {
      expect(await client.close()).toBe(0);
      await until(() => !alive(pid));
    } finally {
      if (alive(pid)) {
        process.kill(pid, 'SIGKILL');
      }
    }
  });
});

describe("a call's child", () => {
  it('should refuse completion --live as a usage error, and not end itself (SIG-862)', async () => {
    // the server never sends this -- `completion` is not a tool -- so the child is
    // spoken to as the server would. Its nested `main()` is the guard's subject: the
    // query writes to stdout and ends the process, which here is the child that owes
    // the server an answer
    const child = fork('dev.mjs', ['mcp', '--mcp-call'], { cwd: app, silent: true });
    let stdout = '';
    child.stdout?.on('data', (chunk) => (stdout += String(chunk)));
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    const answer = new Promise<Record<string, unknown> | undefined>((resolve) => {
      child.on('message', (message) => resolve(message as Record<string, unknown>));
      void exited.then(() => resolve(undefined));
    });

    try {
      child.send({
        arguments: { live: 'echo a' },
        elicit: false,
        path: ['completion'],
        progress: false,
        type: 'call',
      });

      expect(await answer).toMatchObject({
        error: { code: 'unknown-option' },
        ok: false,
        type: 'answer',
      });
      expect(stdout).toBe('');
    } finally {
      child.kill();
    }
  });
});

describe('a killed server leaving its commands running (SIG-1438)', () => {
  // `wait` ends on the signal, and `stubborn` handles it and carries on. Windows
  // ends the child with the server whichever it is
  it.each([
    ['SIGTERM', 'wait'],
    ['SIGTERM', 'stubborn'],
    ['SIGKILL', 'wait'],
    ['SIGKILL', 'stubborn'],
  ] as const)('should end the call when the server is sent %s (%s)', async (signal, name) => {
    const client = await connect();
    const pidfile = join(tempDir('sigil-mcp-'), 'pid');
    client.write({
      id: 1000,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: { arguments: { pidfile }, name },
    });
    await until(() => existsSync(pidfile) && readFileSync(pidfile, 'utf8') !== '');
    const pid = Number(readFileSync(pidfile, 'utf8'));

    try {
      client.kill(signal);
      await until(() => !alive(pid));
    } finally {
      if (alive(pid)) {
        process.kill(pid, 'SIGKILL');
      }
    }
  });

  it('should end a child whose server had gone before it could listen', async () => {
    const child = fork('dev.mjs', ['mcp', '--mcp-call'], {
      cwd: app,
      env: { ...process.env, FIXTURE_LATE: '1' },
      silent: true,
    });
    onTestFinished(() => void child.kill('SIGKILL'));
    const exited = new Promise((resolve) => child.once('exit', resolve));

    child.disconnect();
    await exited;
  });

  // Windows has no signal to clean up on
  it.skipIf(process.platform === 'win32')(
    'should let a command that reports progress finish its cleanup',
    async () => {
      // closing this end is what the child sees of a server that died
      const child = fork('dev.mjs', ['mcp', '--mcp-call'], { cwd: app, silent: true });
      // a failure here is a test that times out, which runs no `finally`
      onTestFinished(() => void child.kill('SIGKILL'));
      const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
      const pidfile = join(tempDir('sigil-mcp-'), 'pid');

      child.send({
        arguments: { pidfile },
        elicit: false,
        path: ['tidy'],
        progress: true,
        type: 'call',
      });
      await until(() => existsSync(pidfile) && readFileSync(pidfile, 'utf8') !== '');
      child.disconnect();

      expect(await exited).toBe(0);
      expect(existsSync(`${pidfile}.done`)).toBe(true);
    }
  );

  // a pipe is written synchronously on Windows, so the command would not return, and
  // nothing answer, until the pipe was read
  it.skipIf(process.platform === 'win32')(
    'should not cut short what an answered call printed when the channel closes',
    async () => {
      const child = fork('dev.mjs', ['mcp', '--mcp-call'], { cwd: app, silent: true });
      onTestFinished(() => void child.kill('SIGKILL'));
      const exited = new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
        child.once('exit', (code, signal) => resolve([code, signal]))
      );
      const answered = new Promise<void>((resolve) => child.once('message', () => resolve()));
      // listened for from the start: a child that was cut short has its pipe drained
      // by Node when it exits, which ends the stream before anything here reads it
      const ended = new Promise((resolve) => child.stdout!.once('end', resolve));

      child.send({
        arguments: {},
        elicit: false,
        path: ['flood'],
        progress: false,
        type: 'call',
      });
      // nothing has read its stdout, so it is still flushing when the channel goes
      await answered;
      child.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 200));

      let printed = 0;
      child.stdout!.on('data', (chunk: Buffer) => (printed += chunk.length));
      // `exit` can arrive before the pipe has been read, and `close` does not follow
      // a `disconnect()` made on this side, so the stream's own end is waited for
      await ended;
      expect(await exited).toEqual([0, null]);
      expect(printed).toBe(4_000_000);
    }
  );
});

describe('along a call (SIG-722)', () => {
  it("should send a progress bar's progress where the client asked for it with a token", async () => {
    const client = await connect();
    const response = await client.request('tools/call', {
      _meta: { progressToken: 'p1' },
      arguments: {},
      name: 'build',
    });

    expect(response.result?.content).toEqual([{ text: '"built"', type: 'text' }]);
    const progress = client.notifications
      .filter((it) => it.method === 'notifications/progress')
      .map((it) => it.params!);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.every((it) => it.progressToken === 'p1' && it.total === 3)).toBe(true);
    // only ever growing, which the specification requires, and finishing at the total
    const values = progress.map((it) => it.progress as number);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(new Set(values).size).toBe(values.length);
    expect(values.at(-1)).toBe(3);
  });

  it('should send no progress where the client sent no token', async () => {
    const client = await connect();
    await callTool(client, 'build');
    expect(client.notifications.filter((it) => it.method === 'notifications/progress')).toEqual([]);
  });

  it("should put a prompt to the client's user as an elicitation, and take the answer", async () => {
    const client = await connect({ elicitation: {} });
    const asked: Response[] = [];
    client.onRequest = (request) => {
      asked.push(request);
      return { action: 'accept', content: { value: 'eu' } };
    };

    const result = await callTool(client, 'pick');
    expect(result.structuredContent).toEqual({ region: 'eu' });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.method).toBe('elicitation/create');
    expect(asked[0]!.params).toEqual({
      message: 'Which region?',
      requestedSchema: {
        properties: { value: { enum: ['us', 'eu'], title: 'Which region?', type: 'string' } },
        required: ['value'],
        type: 'object',
      },
    });
  });

  it('should cancel the prompt when the user declines', async () => {
    const client = await connect({ elicitation: {} });
    client.onRequest = () => ({ action: 'decline' });

    const result = await callTool(client, 'pick');
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toBe('Cancelled');
  });

  it('should hold the answer to what a person could pick', async () => {
    const client = await connect({ elicitation: {} });
    client.onRequest = () => ({ action: 'accept', content: { value: 'mars' } });

    const result = await callTool(client, 'pick');
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain('is not one of its choices');
  });

  it('should ask a multi-select as a list of the choices', async () => {
    const client = await connect({ elicitation: {} });
    client.onRequest = () => ({ action: 'accept', content: { value: ['a', 'c'] } });

    expect((await callTool(client, 'tags')).structuredContent).toEqual({ tags: ['a', 'c'] });
  });

  it("should answer a prompt from the call's arguments where it names the option", async () => {
    const client = await connect();
    const result = await callTool(client, 'deploy', { region: 'eu', yes: true });

    expect(result.structuredContent).toEqual({ region: 'eu', sure: true });
  });

  it('should elicit only what the arguments did not answer, a false flag being an answer', async () => {
    const client = await connect({ elicitation: {} });
    const asked: Response[] = [];
    client.onRequest = (request) => {
      asked.push(request);
      return { action: 'accept', content: { value: 'us' } };
    };

    const result = await callTool(client, 'deploy', { yes: false });
    expect(result.structuredContent).toEqual({ region: 'us', sure: false });
    expect(asked.map((request) => (request.params as { message: string }).message)).toEqual([
      'Which region?',
    ]);
  });

  it('should say which argument to pass where the client cannot elicit', async () => {
    const client = await connect();
    const result = await callTool(client, 'deploy');

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain(
      'Cannot ask "Which region?" without a terminal; pass --region <us|eu>'
    );
  });

  it('should fail a prompt as it would without a terminal where the client cannot elicit', async () => {
    // and not hang waiting for an answer nobody will give
    const client = await connect();
    const result = await callTool(client, 'pick');

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain('because the input is not a terminal');
  });
});

/**
 * What the copy of the runtime below, and the cases that run an app from it, are given on Windows
 * (SIG-1167).
 *
 * The first of those cases made the copy itself and ran past 10 s once in 79 Windows jobs, on node
 * 26. Where nothing has stalled the copy is 0.4 to 0.9 s (three jobs, 2026-12-14) and the case after
 * it under a second, so a 10 s timeout is ten times what is needed and still was not enough. How
 * long that one run took is not known -- vitest stopped it at 10 s -- so 10 s is the slowest
 * measured, and three times it is 30 s.
 */
const TWO_COPIES_TIMEOUT = 30_000;

describe('two copies of the runtime (SIG-1116)', { timeout: TWO_COPIES_TIMEOUT }, () => {
  /**
   * The fixture app, installed the way a second copy of the runtime reaches it: the app
   * resolves the repository's `@ttylabs/sigil`, and its `@ttylabs/mcp` is a copy with
   * a copy of the runtime under its own `node_modules`. Node resolves a symlink to its
   * real path, so the second one has to be a real copy to be a second module instance.
   */
  let built: string | undefined;
  function twoCopies(): string {
    // once for the file: it copies two builds of the runtime, which is slow where a scanner reads each file
    if (built !== undefined) {
      return built;
    }
    const root = tempDir('sigil-mcp-two-');
    const sigil = join(mcp, '..', 'sigil');
    const modules = join(root, 'node_modules', '@ttylabs');
    const own = join(modules, 'mcp');

    /** A built package as it is installed: its manifest and its `dist`, and nothing else. */
    const install = (from: string, to: string): void => {
      mkdirSync(to, { recursive: true });
      copyFileSync(join(from, 'package.json'), join(to, 'package.json'));
      // one whole-tree copy, of a built package and not of a fixture: nothing writes a
      // scratch directory under `dist`, which is what `copyFixture()` filters against
      cpSync(join(from, 'dist'), join(to, 'dist'), { recursive: true });
    };

    mkdirSync(modules, { recursive: true });
    for (const file of ['dev.mjs', 'index.ts']) {
      copyFileSync(join(app, file), join(root, file));
    }
    writeFileSync(join(root, 'package.json'), '{ "type": "module" }\n');
    symlinkSync(sigil, join(modules, 'sigil'), 'junction');
    install(mcp, own);
    install(sigil, join(own, 'node_modules', '@ttylabs', 'sigil'));
    built = root;
    return root;
  }

  // made here and not by the first case that wants it, so that a slow copy is the hook's to
  // report and has a budget of its own
  beforeAll(() => {
    twoCopies();
  }, TWO_COPIES_TIMEOUT);

  it('should refuse a prompt that reads the parse with the code, and not with a property of an undefined', async () => {
    // `deploy` calls `select({ option, state })`, and the state was built by mcp's copy
    const client = await connect({}, twoCopies());
    const result = await callTool(client, 'deploy', { region: 'eu', yes: true });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain('SIGIL_FOREIGN_INTERNAL');
    expect(result.content[0]!.text).toContain(
      'This prompt was handed a parse that another copy of sigil built'
    );
    expect(result.content[0]!.text).not.toContain("reading 'options'");
  });

  it('should go on serving a command that reads nothing of the parse', async () => {
    const client = await connect({}, twoCopies());

    expect((await callTool(client, 'status')).structuredContent).toEqual({ healthy: true });
    expect((await callTool(client, 'echo', { value: 'x' })).structuredContent).toEqual({
      value: 'x',
    });
  });
});

describe('a command with a default subcommand (SIG-1405)', () => {
  /** The tools a schema serves, as `mcp` run at its root would list them. */
  const served = async (schema: Schema, exclude?: string[]): Promise<string[]> => {
    const state = { contexts: [{ name: 'mcp' }, {}], schema } as unknown as ParseState;
    return (await toolsOf(state, { exclude })).tools.map((tool) => tool.name).sort();
  };
  const run = (): void => {};

  it('should not run a hidden or excluded default child through its parent tool', async () => {
    const schema: Schema = {
      commands: {
        purge: {
          commands: { all: { default: true, destructive: true, hidden: true, run } },
          readOnly: true,
          run,
        },
        sync: { commands: { force: { default: true, run } }, run },
      },
      name: 'fixture',
    };

    expect(await served(schema, ['sync force'])).toEqual([]);
  });

  it('should keep a visible default child as a tool under its own name, through a chain', async () => {
    const schema: Schema = {
      commands: {
        db: {
          commands: {
            migrate: {
              commands: { up: { default: true, run }, down: { run } },
              default: true,
              run,
            },
          },
          run,
        },
      },
      name: 'fixture',
    };

    expect(await served(schema)).toEqual(['db_migrate_down', 'db_migrate_up']);
  });

  it("should not run a default command through the root's own tool", async () => {
    const schema: Schema = {
      commands: { build: { default: true, run } },
      name: 'fixture',
      run,
    };

    expect(await served(schema)).toEqual(['build']);
    expect(await served({ ...schema, commands: { build: { run } } })).toEqual(['build', 'fixture']);
  });
});

describe('toolName()', () => {
  it.each([
    [[], 'fixture'],
    [['db', 'migrate'], 'db_migrate'],
    [['a:b', 'c d'], 'a_b_c_d'],
  ])('should name %j %s', (path, name) => {
    expect(toolName('fixture', path)).toBe(name);
  });
});

/** Whether a process is still there. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits for a condition, polling, for up to five seconds. */
async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
