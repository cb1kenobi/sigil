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

import { interpreterWarning, resolveAllow, resolveRoot } from '../drive/limits.ts';
import { serveDriver } from '../drive/server.ts';
import { command, type AnyCommand, CLIError } from '@ttylabs/sigil';
import { writeTo } from '@ttylabs/sigil/output';
import { readFileSync } from 'node:fs';

/** This toolchain's own manifest, for the version the server reports. */
function toolchainVersion(): string {
  const path = new URL('../../package.json', import.meta.url);
  return (JSON.parse(readFileSync(path, 'utf-8')) as { version: string }).version;
}

/** Annotated rather than inferred, which `--isolatedDeclarations` requires of a default export. */
const mcp: AnyCommand = command({
  desc: 'Serve a full-screen app to an agent over MCP: start it, press keys, read the screen',
  examples: [
    {
      label: 'Give the server to Claude Code',
      text: 'claude mcp add sigil -- npx -y @ttylabs/cli mcp',
    },
    {
      label: 'Let it run programs in this directory, and nowhere outside it',
      text: 'claude mcp add sigil -- npx -y @ttylabs/cli mcp --cwd .',
    },
    {
      label: 'Let it start only the app you are working on',
      text: 'claude mcp add sigil -- npx -y @ttylabs/cli mcp --allow ./dist/my-cli.mjs',
    },
  ],
  options: {
    '--allow [command]': {
      desc: 'Start only this command, as written or as PATH resolves it. It limits which program starts, not what the program does',
      multiple: true,
    },
    '--cwd [dir]': {
      desc: 'Run programs in this directory or inside it, and nowhere else',
    },
  },
  async run({ argv }) {
    const dir = argv.cwd as string | undefined;
    const entries = argv.allow as string[] | undefined;
    let cwd: string | undefined;
    let allow: string[] | undefined;
    try {
      cwd = dir === undefined ? undefined : await resolveRoot(dir);
      allow = entries === undefined ? undefined : resolveAllow(entries);
    } catch (err) {
      throw new CLIError(err instanceof Error ? err.message : String(err));
    }
    const warning = allow === undefined ? undefined : interpreterWarning(allow);
    if (warning !== undefined) {
      // stderr, once: stdout is the protocol, and a tool answer would reach the agent
      // when the person who typed the flag is who needs to read it
      writeTo(process.stderr, `${warning}\n`);
    }
    await serveDriver(toolchainVersion(), { allow, cwd });
  },
});

export default mcp;
