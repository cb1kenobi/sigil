import type { Element } from '@ttylabs/sigil/element';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The repository's `examples/` directory. */
export const EXAMPLES: string = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../examples'
);

/** A path inside one example. */
export function examplePath(name: string, ...rest: string[]): string {
  return join(EXAMPLES, name, ...rest);
}

/** What a root module exports. */
export interface Root {
  App: () => Element;
  stylesheet: string;
}

/**
 * An example's module, imported by path.
 *
 * Dynamic and typed by the caller: an example is its own package with its own
 * tsconfig, and the JSX in its roots is typed there rather than from here.
 */
export function load<T = Root>(name: string, file: string): Promise<T> {
  return import(pathToFileURL(examplePath(name, 'src', file)).href) as Promise<T>;
}
