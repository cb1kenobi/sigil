import mcp from '../src/commands/mcp.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** What a reader copies from: the commands' own help, the docs that ship and the site. */
const COPIED = ['packages/*/src/*', 'packages/*.md', 'website/src'];

describe('the command that sets up `sigil mcp`', () => {
  // An MCP client runs it from any directory, and where `@ttylabs/cli` is not installed npx takes
  // `sigil` for the name of a package: one on npm that is not this project.
  it('should name the package, and not the npm package called `sigil`', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--', ...COPIED], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\0')
      .filter((file) => /\.(?:md|ts|tsx|mjs)$/u.test(file));
    const lines = files.flatMap((file) =>
      readFileSync(join(ROOT, file), 'utf8')
        .split('\n')
        .filter((line) => /\bmcp add sigil --/u.test(line))
        .map((line) => ({ file, line: line.trim() }))
    );

    expect(lines.map(({ file }) => file)).toContain('packages/cli/src/commands/mcp.ts');
    expect(lines.filter(({ line }) => !line.includes('-- npx -y @ttylabs/cli mcp'))).toEqual([]);
  });

  // A person who types `sigil mcp` gets a server that prints nothing and waits on stdin, and a flag
  // typed there never reaches the server that the agent's client starts.
  it('should be what every example in `sigil mcp --help` shows, flags included', () => {
    const lines = [mcp.examples ?? []]
      .flat()
      .map((example) => (typeof example === 'string' ? example : example.text));

    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((line) => !line.startsWith('claude mcp add sigil -- '))).toEqual([]);
  });
});
