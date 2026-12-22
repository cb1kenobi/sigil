import { endClients, McpClient } from './drive-client.ts';
import { installSigil } from './installed-sigil.ts';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/**
 * The `api_lookup` tool of `sigil mcp` (SIG-1353): `sigil api` as a tool, over the one
 * function the command uses (`src/api/answer.ts`), so what these assert is that the
 * tool is a schema around it and not a second reader.
 */

/** A server that starts node and reads a package is slow on a loaded machine. */
const SLOW = 60_000;

const temps: string[] = [];

/** An app with its own copy of the runtime, and a directory with none. */
let app: string;
let bare: string;

beforeAll(() => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sigil-api-tool-')));
  temps.push(dir);
  app = join(dir, 'app');
  bare = join(dir, 'bare');
  mkdirSync(bare, { recursive: true });
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'api-tool-app' }), 'utf-8');
  const installed = installSigil(join(app, 'node_modules'));
  const manifest = join(installed, 'package.json');
  const parsed = JSON.parse(readFileSync(manifest, 'utf-8')) as Record<string, unknown>;
  writeFileSync(manifest, JSON.stringify({ ...parsed, version: '9.9.9' }), 'utf-8');
});

afterAll(() => {
  for (const dir of temps) {
    rmSync(dir, { force: true, recursive: true });
  }
});

afterEach(endClients);

/** A server started in `cwd`, with `args` after `sigil mcp`. */
async function server(cwd: string, ...args: string[]): Promise<McpClient> {
  // NODE_PATH names the workspace's modules under pnpm, which would find the runtime from anywhere
  const client = new McpClient(args, { NODE_PATH: '' }, cwd);
  await client.initialize();
  return client;
}

describe('api_lookup', () => {
  it('should describe itself as read-only, and take a name', { timeout: SLOW }, async () => {
    const client = await server(app);
    const listed = await client.request('tools/list');
    const tools = (
      listed.result as {
        tools: { annotations: Record<string, boolean>; inputSchema: any; name: string }[];
      }
    ).tools;
    const tool = tools.find((one) => one.name === 'api_lookup')!;

    expect(tool.annotations).toMatchObject({ idempotentHint: true, readOnlyHint: true });
    expect(tool.inputSchema.required).toEqual(['name']);
    expect(tool.inputSchema.additionalProperties).toBe(false);
    expect(String(((await client.initialize()) as any).instructions)).toContain('api_lookup');
  });

  it(
    'should answer for the copy the server was started in, as the command does',
    { timeout: SLOW },
    async () => {
      const client = await server(app);
      const answer = await client.call('api_lookup', { name: 'createResource' });

      expect(answer.isError).toBeUndefined();
      const found = answer.structuredContent as any;
      expect(found).toMatchObject({ name: 'createResource', ok: true });
      expect(found.package).toMatchObject({ source: 'project', version: '9.9.9' });
      expect(found.declarations[0].imports).toEqual(['@ttylabs/sigil/renderer']);
      const text = answer.content.map((part) => part.text ?? '').join('\n');
      expect(text).toContain('@ttylabs/sigil 9.9.9');
      expect(text).toContain('declare function createResource<K, V>(');
    }
  );

  it('should list a subpath', { timeout: SLOW }, async () => {
    const client = await server(app);
    const answer = await client.call('api_lookup', { name: './renderer' });
    const found = answer.structuredContent as any;

    expect(found).toMatchObject({
      import: '@ttylabs/sigil/renderer',
      ok: true,
      subpath: './renderer',
    });
    expect(found.exports.map((one: { name: string }) => one.name)).toContain('createResource');
    expect(answer.content[0]?.text).toMatch(/^createResource +value +Loads a value/m);
  });

  it('should answer a miss as an error, with the suggestion', { timeout: SLOW }, async () => {
    const client = await server(app);
    const answer = await client.call('api_lookup', { name: 'creatResource' });

    expect(answer.isError).toBe(true);
    expect(answer.content[0]?.text).toContain('Did you mean "createResource"?');
    expect(answer.structuredContent).toMatchObject({ ok: false, suggestion: 'createResource' });
  });

  it(
    'should resolve from --cwd, and from the toolchain where there is no copy',
    { timeout: SLOW },
    async () => {
      const held = await server(bare, '--cwd', app);
      expect(
        ((await held.call('api_lookup', { name: 'createResource' })).structuredContent as any)
          .package
      ).toMatchObject({ source: 'project', version: '9.9.9' });

      const none = await server(bare);
      expect(
        ((await none.call('api_lookup', { name: 'createResource' })).structuredContent as any)
          .package.source
      ).toBe('toolchain');
    }
  );

  it(
    'should refuse an argument that is not a string, as a result and not a crash',
    { timeout: SLOW },
    async () => {
      const client = await server(app);
      const answer = await client.call('api_lookup', { name: 7 });

      expect(answer.isError).toBe(true);
      expect(answer.content[0]?.text).toContain('Expected name to be a string');
      const wrong = await client.call('api_lookup', { comments: 'yes', name: 'jsx' });
      expect(wrong.isError).toBe(true);
    }
  );
});
