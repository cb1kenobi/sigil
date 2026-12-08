import type { Schema } from '../../src/types.js';
import { tree } from './fixtures.js';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// in a file of its own: `vi.resetModules()` makes every module a test loads afterwards a
// second copy of the runtime, which is the thing the other files would then be asserting about

/** A host that mounts what it is given. */
function host(extensions: Schema['extensions']): Schema {
  return { commands: { build: { run() {} } }, extensions, name: 'host' };
}

describe('the debug log', () => {
  it('should log what it skipped under DEBUG=sigil:extensions', async () => {
    // the namespace is read when the logger loads, so it is loaded after it is set
    const before = process.env.DEBUG;
    process.env.DEBUG = 'sigil:extensions';
    vi.resetModules();
    const lines: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
      lines.push(String(text));
      return true;
    });
    try {
      const fresh = await import('../../src/parser/command/init-command.js');
      await fresh.initCommand(host({ gone: join(tree('log', {}), 'gone') }));
    } finally {
      write.mockRestore();
      process.env.DEBUG = before;
      if (before === undefined) {
        delete process.env.DEBUG;
      }
    }

    expect(lines.join('')).toMatch(/ sigil:extensions Skipping the extension .*was not found/u);
  });
});
