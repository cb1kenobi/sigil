import { blocks, readGuide, root } from './guides.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The first line of the one code block, in the full-screen guide and in the skill, that
 * is the canonical import block (SIG-1270). It is a heading rather than a path, so the
 * test that holds the guide's other blocks to `examples/hello` skips it by this.
 */
export const IMPORT_BLOCK_HEADING = '// the import block';

/** The four subpaths a full-screen app starts from, in the order the block lists them. */
export const BLOCK_SPECIFIERS: readonly string[] = [
  '@ttylabs/sigil/app',
  '@ttylabs/sigil/element',
  '@ttylabs/sigil/renderer',
  '@ttylabs/sigil/signals',
];

/** What a module is imported for: its specifier, and the value and type names taken from it. */
export interface Import {
  readonly specifier: string;
  readonly names: readonly string[];
  readonly values: readonly string[];
}

/**
 * The static `import { ... } from '...'` statements of a source text.
 *
 * Only the named form, which is the only one a full-screen app's block uses; `import type`
 * and `type` specifiers count as names but not as values, because a type has nothing to
 * look up on the built module.
 *
 * @param source - TypeScript or JavaScript.
 * @returns One entry per statement, in source order.
 */
export function imports(source: string): Import[] {
  const found: Import[] = [];
  for (const match of source.matchAll(/^import\s+(type\s+)?\{([^}]*)\}\s+from\s+'([^']+)';?$/gm)) {
    const allTypes = match[1] !== undefined;
    const names: string[] = [];
    const values: string[] = [];
    for (const part of match[2]!.split(',')) {
      const trimmed = part.trim();
      const spec = trimmed.replace(/^type\s+/, '');
      if (spec === '') {
        continue;
      }
      const name = spec.replace(/\s+as\s+\w+$/, '');
      names.push(name);
      if (!allTypes && !/^type\s/.test(trimmed)) {
        values.push(name);
      }
    }
    found.push({ names, specifier: match[3]!, values });
  }
  return found;
}

/**
 * The import block a markdown file carries, whole as it is written, or the number of
 * blocks it carries when that is not one.
 *
 * @param markdown - The file.
 * @returns The block's source, without its heading line.
 */
export function importBlocks(markdown: string): string[] {
  return blocks(markdown)
    .filter(({ body }) => body.startsWith(`${IMPORT_BLOCK_HEADING}\n`))
    .map(({ body }) => body.slice(body.indexOf('\n') + 1).replace(/\n*$/, '\n'));
}

/** The guide the block is defined in, which the rest are held to. */
export function guideBlock(): string {
  const found = importBlocks(readGuide('full-screen-apps.md'));
  if (found.length !== 1) {
    throw new Error(`full-screen-apps.md has ${found.length} import blocks, and wants one`);
  }
  return found[0]!;
}

/** The skill's text, as LF. */
export function skill(): string {
  return readFileSync(join(root, 'packages/sigil/skills/sigil/SKILL.md'), 'utf-8').replace(
    /\r\n/g,
    '\n'
  );
}
