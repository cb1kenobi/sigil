/**
 * `sigil mcp`: an MCP server that runs a full-screen app for an agent.
 *
 * An agent that writes a screen cannot see one. This is the tool that lets it:
 * it starts a program under a pty, presses keys, and reads the screen back as
 * text, over MCP on stdio. The tools are `src/drive/tools.ts`'s and the protocol
 * is `@ttylabs/mcp/protocol`'s -- the same layer `mcpCommand()` serves an app's
 * own commands over, which is a different thing: that runs each call in a fresh
 * process and this keeps a program alive between them.
 *
 * Loaded on demand like every other command, so `sigil --help` does not pay for
 * a protocol and a pty.
 */

import { serveDriver } from '../drive/server.ts';
import { command, type AnyCommand } from '@ttylabs/sigil';
import { readFileSync } from 'node:fs';

/** This toolchain's own manifest, for the version the server reports. */
function toolchainVersion(): string {
  const path = new URL('../../package.json', import.meta.url);
  return (JSON.parse(readFileSync(path, 'utf-8')) as { version: string }).version;
}

/** Annotated rather than inferred, which `--isolatedDeclarations` requires of a default export. */
const mcp: AnyCommand = command({
  desc: 'Serve a full-screen app to an agent over MCP: start it, press keys, read the screen',
  async run() {
    await serveDriver(toolchainVersion());
  },
});

export default mcp;
