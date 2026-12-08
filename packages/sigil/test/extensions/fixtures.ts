import { tempDir } from '../temp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Writes a tree of files under a fresh directory and answers with the directory.
 *
 * @param prefix - What the directory's name starts with.
 * @param files - Relative path (a `/` here is a spelling for `join()` to read) to contents. An
 *   object is written as JSON.
 * @returns The directory.
 */
export function tree(prefix: string, files: Record<string, string | object>): string {
  const dir = tempDir(`sigil-extensions-${prefix}-`);
  for (const [name, contents] of Object.entries(files)) {
    const file = join(dir, ...name.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents));
  }
  return dir;
}

/** One sigil extension: a package whose manifest says where its schema is. */
export function sigilPackage(
  prefix: string,
  options: {
    description?: string;
    extra?: Record<string, string | object>;
    module?: string;
    name?: string;
  } = {}
): string {
  return tree(prefix, {
    'extension.mjs':
      options.module ?? "export default { name: 'program', commands: { hello: { run() {} } } };\n",
    'package.json': {
      ...(options.description === undefined ? {} : { description: options.description }),
      name: options.name ?? '@acme/deploy',
      sigil: { extension: './extension.mjs' },
      version: '1.0.0',
    },
    ...options.extra,
  });
}

/** What a module records on `globalThis`, which is how a test sees that it ran. */
export function recorded(key: string): unknown[] {
  return ((globalThis as Record<string, unknown>)[key] ??= []) as unknown[];
}
