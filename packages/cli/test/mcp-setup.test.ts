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
});
