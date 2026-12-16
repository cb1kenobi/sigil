/**
 * The files the README's cost table is measured over, and what each is called
 * there. Built from this repository's own sources, so that nothing is committed
 * for the purpose: the TypeScript is `packages/sigil/src` end to end, and the
 * Markdown is cut from the repository's decision files and the runtime's README.
 * A different checkout is a different file, which is why the README says what the
 * rows were made of and not only what they measured.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** A file the table measures, and what it is called there. */
export interface Row {
  readonly label: string;
  readonly name: string;
  readonly text: () => string;
}

const root = resolve(import.meta.dirname, '../../..');

/** Every `.ts` file under the runtime's source, in path order, as lines. */
function sourceLines(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1
    )) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        files.push(path);
      }
    }
  };
  walk(join(root, 'packages/sigil/src'));
  // a generated table is one line of ten thousand characters, and not what a
  // person types into
  return files
    .flatMap((path) => readFileSync(path, 'utf8').split('\n'))
    .filter((line) => line.length <= 200);
}

/** The repository's own Markdown, end to end, which the larger sizes are cut from. */
function markdownPool(): string {
  return ['examples/AGENTS.md', 'packages/cli/AGENTS.md', 'packages/sigil/README.md', 'AGENTS.md']
    .map((path) => readFileSync(join(root, path), 'utf8'))
    .join('\n\n');
}

/**
 * The first `size` characters of the pool, backed off to the end of a block, and
 * the pool again after its end for a size past it: the repository holds 1.9 MB of
 * Markdown, and the preview takes more (SIG-839).
 */
function markdownOf(size: number): string {
  const pool = markdownPool();
  let text = pool;
  while (text.length < size) {
    text += `\n\n${pool}`;
  }
  const end = text.lastIndexOf('\n\n', size);
  return `${text.slice(0, end)}\n`;
}

const typescript = (lines: number): string => `${sourceLines().slice(0, lines).join('\n')}\n`;

/** The rows of the table, in its order. */
export const ROWS: readonly Row[] = [
  { label: 'TypeScript, 100 lines', name: 'a.ts', text: () => typescript(100) },
  { label: 'TypeScript, 5,000 lines', name: 'a.ts', text: () => typescript(5_000) },
  { label: 'TypeScript, 50,000 lines', name: 'a.ts', text: () => typescript(50_000) },
  { label: 'The same 50,000 lines as `.txt`', name: 'a.txt', text: () => typescript(50_000) },
  {
    label: "Markdown, this repository's README",
    name: 'a.md',
    text: () => readFileSync(join(root, 'README.md'), 'utf8'),
  },
  { label: 'Markdown, 51 kB', name: 'a.md', text: () => markdownOf(51_000) },
  { label: 'Markdown, 136 kB', name: 'a.md', text: () => markdownOf(136_000) },
  { label: 'Markdown, 255 kB', name: 'a.md', text: () => markdownOf(255_000) },
  { label: 'Markdown, 919 kB', name: 'a.md', text: () => markdownOf(919_000) },
  { label: 'Markdown, 1.3 MB', name: 'a.md', text: () => markdownOf(1_300_000) },
  { label: 'Markdown, 2 MB', name: 'a.md', text: () => markdownOf(2_000_000) },
  { label: 'Markdown, 4 MB', name: 'a.md', text: () => markdownOf(4_000_000) },
  // past `MAX_PREVIEW`, so the preview says it is too long and this measures the
  // text area beside it: raise the limit by hand to see what the preview costs here
  {
    label: 'Markdown, 8 MB (past the preview limit)',
    name: 'a.md',
    text: () => markdownOf(8_000_000),
  },
];
