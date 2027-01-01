import { endClients, McpClient } from './drive-client.ts';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The frame split of `drive-frame.test.ts` through a real server and pty (SIG-1445).
 * Not on Windows: its console draws a program's output again for the terminal, and
 * nothing says it keeps the markers where the program wrote them.
 */

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'drive');

afterEach(endClients);

describe.skipIf(process.platform === 'win32')('sigil mcp, over a pty', () => {
  // the second is a sigil app, whose frames the renderer marks (SIG-1446)
  it.each(['split.mjs', 'split-app.mjs'])(
    'should answer app_wait with the whole of a marked frame from %s',
    { timeout: 60_000 },
    async (name) => {
      const client = new McpClient();
      await client.initialize();
      const started = await client.call('app_start', {
        args: [join(fixtures, name)],
        command: process.execPath,
      });
      const screen = await client.text('app_wait', {
        session: started.structuredContent?.session,
        text: 'top half',
        timeout_ms: 30_000,
      });
      expect(screen).toContain('bottom half');
      client.close();
      await client.exited;
    }
  );
});
