import {
  entries as entriesOf,
  documentedBySubpath as documentedBySubpathOf,
  documentedNames as documentedNamesOf,
  filesUnder,
  isInternal,
  subpathOf,
  type Entry,
} from '../src/api/surface.ts';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseSync, type ModuleExportName } from 'oxc-parser';

/**
 * What `@ttylabs/sigil` exports, read three ways, for `api-surface.test.ts`.
 *
 * - **At run time**, by importing each built entry and asking for its names.
 * - **In the declarations** and **in what an app is told**, which are
 *   `src/api/surface.ts`'s, because `sigil api` asks the same two questions of an
 *   installed package and a second reader of "which names does this entry export" is how
 *   two answers to it come to disagree. They are re-exported here so that the tests name
 *   one module, and bound to the workspace's runtime where they take its directory.
 *
 * What stays here is what only a test asks: whether a name is _decided_, which is to say
 * documented, imported by a copied component or allowed with a reason.
 */

const here = dirname(fileURLToPath(import.meta.url));

/** The runtime's package directory. */
export const pkg: string = resolve(here, '../../sigil');

export {
  codeIdentifiers,
  declaredExports,
  declaredOrigins,
  declaredTypes,
  declaredValues,
  documentedIn,
  isInternal,
  specifier,
  subpathOf,
  type Entry,
} from '../src/api/surface.ts';

/** Every subpath the runtime publishes that has code behind it, sorted. */
export function entries(): Entry[] {
  return entriesOf(pkg);
}

/** Every name the README and the guides show as code, on any subpath. */
export function documentedNames(): Set<string> {
  return documentedNamesOf(pkg);
}

/** The names the README and the guides document, by subpath. */
export function documentedBySubpath(): Map<string, Set<string>> {
  return documentedBySubpathOf(pkg);
}

/**
 * The names a built entry exports at run time.
 *
 * @param entry - The entry.
 * @returns Its namespace's keys, `default` among them.
 */
export async function runtimeNames(entry: Entry): Promise<string[]> {
  const module = (await import(pathToFileURL(entry.module).href)) as Record<string, unknown>;
  return Object.keys(module).sort();
}

/** What a module-export name is spelled as: an identifier, or a string literal. */
function nameOf(name: ModuleExportName): string {
  return name.type === 'Identifier' ? name.name : name.value;
}

/** What a copied component takes from the runtime. */
export interface RegistryImports {
  /** Subpaths a component imports a whole namespace of, which allowlists every name on it. */
  readonly namespaces: ReadonlySet<string>;
  /** Each subpath, with the names a component imports from it as values. */
  readonly names: ReadonlyMap<string, ReadonlySet<string>>;
  /** Every `internal/*` specifier a component imports, with the file that does. */
  readonly internal: readonly string[];
  /**
   * Each subpath, with the names a component imports from it as types, by
   * `import type`, `import { type X }` or `export type`. Kept apart from `names` so that a
   * type import does not settle a value of the same spelling.
   */
  readonly types: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * What the generated registry imports from the runtime, read off the parsed
 * modules rather than their text: a docblock shows `import { Button } from
 * '@ttylabs/sigil/components/button'` as the example it is, and that is not an
 * import.
 *
 * @param dir - The registry to read; the generated one unless a test hands it another.
 * @returns The names, by subpath.
 */
export function registryImports(dir: string = join(pkg, 'registry')): RegistryImports {
  const names = new Map<string, Set<string>>();
  const types = new Map<string, Set<string>>();
  const namespaces = new Set<string>();
  const internal: string[] = [];

  const files = filesUnder(dir, '.ts');
  if (files.length === 0) {
    // an empty registry allowlists nothing and passes the check for internal imports
    throw new Error(`${dir} has no component in it: run \`pnpm build\``);
  }

  for (const file of files) {
    const source = readFileSync(file, 'utf-8');
    const { errors, program } = parseSync(file, source);
    if (errors.length > 0) {
      // a file that did not parse has no imports to read, which reads as having none
      throw new Error(`${file} does not parse: ${errors[0]!.message}`);
    }
    const from = (
      specifierText: string,
      name: string | undefined,
      asType: boolean = false
    ): void => {
      const subpath = subpathOf(specifierText);
      if (subpath === undefined) {
        return;
      }
      if (name === undefined) {
        // `import type * as ns` is a namespace of types, which settles no value
        if (!asType) {
          namespaces.add(subpath);
        }
      } else {
        const into = asType ? types : names;
        (into.get(subpath) ?? into.set(subpath, new Set()).get(subpath)!).add(name);
      }
    };

    for (const statement of program.body) {
      // asked of every import and re-export whatever its kind: a type import of
      // `internal/*` breaks the app's own type check just as a value import does
      if (
        (statement.type === 'ImportDeclaration' ||
          statement.type === 'ExportNamedDeclaration' ||
          statement.type === 'ExportAllDeclaration') &&
        statement.source &&
        isInternal(subpathOf(statement.source.value) ?? '')
      ) {
        internal.push(`${file.slice(dir.length + 1)} imports ${statement.source.value}`);
      }

      if (statement.type === 'ImportDeclaration') {
        const text = statement.source.value;
        const wholeType = statement.importKind === 'type';
        // `import '@ttylabs/sigil/x'` for its effect has no specifiers and records nothing:
        // it names no binding, so it decides no name on the subpath
        for (const item of statement.specifiers) {
          if (item.type === 'ImportSpecifier') {
            from(text, nameOf(item.imported), wholeType || item.importKind === 'type');
          } else if (item.type === 'ImportDefaultSpecifier') {
            from(text, 'default', wholeType);
          } else {
            from(text, undefined, wholeType);
          }
        }
      } else if (
        (statement.type === 'ExportNamedDeclaration' ||
          statement.type === 'ExportAllDeclaration') &&
        statement.source
      ) {
        const text = statement.source.value;
        const wholeType = statement.exportKind === 'type';
        if (statement.type === 'ExportAllDeclaration') {
          from(text, undefined, wholeType);
        } else {
          for (const item of statement.specifiers) {
            from(text, nameOf(item.local), wholeType || item.exportKind === 'type');
          }
        }
      }
    }

    // `await import('@ttylabs/sigil/internal/x')` is the one other way in, and it is a call
    for (const match of source.matchAll(
      /\bimport\s*\(\s*['"`](@ttylabs\/sigil\/internal\/[^'"`]*)/g
    )) {
      internal.push(`${file.slice(dir.length + 1)} imports ${match[1]}`);
    }
  }

  return { internal, names, namespaces, types };
}

/** The key a name is looked up by: its subpath and its spelling. */
export function key(subpath: string, name: string): string {
  return `${subpath}:${name}`;
}

/**
 * Whether a name is settled without the pending list or the allowlist: it is
 * documented for this subpath, a copied component imports it, or one imports
 * its whole subpath.
 *
 * Documentation is per subpath. A copied component's import is matched across
 * subpaths, because the barrels re-export the same binding and the component
 * names the subpath it imported from. That is not true of `default`, which
 * `export *` does not carry, so a default import decides `default` on the
 * subpath it came from and no other.
 *
 * @param registry - What the copied components import.
 * @param documented - The names each subpath's own documentation shows as code.
 * @param subpath - The subpath that exports the name.
 * @param name - The name.
 * @returns Whether it is decided.
 */
export function isDecided(
  registry: RegistryImports,
  documented: ReadonlyMap<string, ReadonlySet<string>>,
  subpath: string,
  name: string
): boolean {
  if (documented.get(subpath)?.has(name) || registry.namespaces.has(subpath)) {
    return true;
  }
  if (name === 'default') {
    return registry.names.get(subpath)?.has('default') === true;
  }
  for (const names of registry.names.values()) {
    if (names.has(name)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a type is settled without the pending list or the allowlist: it is documented
 * for this subpath, a copied component imports a whole namespace of this subpath, or one
 * imports **this binding** from any subpath -- as a type, which is how a component imports
 * one, or as a value.
 *
 * "This binding" is where `isDecided()` matches a value by spelling alone. Type names are
 * more generic than function names, and some are spelled alike on subpaths
 * that declare them separately (`DiffOptions`, `Layer`, `ListOptions`),
 * so a component's import of one would settle the other without anybody deciding it. A
 * barrel and the subpath it re-exports name one declaration, so they still agree.
 *
 * @param registry - What the copied components import.
 * @param documented - The names each subpath's own documentation shows as code.
 * @param origins - Each subpath's exports, with where each is declared (`declaredOrigins()`).
 * @param subpath - The subpath that exports the type.
 * @param name - The type.
 * @returns Whether it is decided.
 */
export function isTypeDecided(
  registry: RegistryImports,
  documented: ReadonlyMap<string, ReadonlySet<string>>,
  origins: ReadonlyMap<string, ReadonlyMap<string, string>>,
  subpath: string,
  name: string
): boolean {
  if (documented.get(subpath)?.has(name) || registry.namespaces.has(subpath)) {
    return true;
  }
  const origin = origins.get(subpath)?.get(name);
  for (const imported of [registry.names, registry.types]) {
    for (const [from, names] of imported) {
      if (
        names.has(name) &&
        (from === subpath || (origin !== undefined && origins.get(from)?.get(name) === origin))
      ) {
        return true;
      }
    }
  }
  return false;
}
