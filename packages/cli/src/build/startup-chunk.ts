import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CodeSplittingGroup } from 'rolldown';

/**
 * The runtime's parser, as the module the bundler sees.
 *
 * `main()` imports it with `import('./parser/parse.js')`, and the package's own build names
 * the chunk after its first module and a hash of the content: `dist/parse-1a2b3c4d.mjs`.
 * Everything `main()` needs to answer `--version` is that module's static graph, which is
 * why it is the one to ask about; `startup-chunk.test.ts` fails if the package ever names
 * it something else, so a rename is a test failure and not a build that quietly stops
 * grouping.
 */
const PARSER_MODULE = /[\\/]dist[\\/]parse-[0-9a-f]{8}\.mjs$/;

/** A module directly in a \`dist/\` directory, which is where the runtime's chunks are. */
const DIST_MODULE = /[\\/]dist[\\/][^\\/]+\.mjs$/;

/**
 * Whether a module id is one of the files `@ttylabs/sigil` ships in its `dist/`.
 *
 * The package manifest beside the directory says which package it is, so one read settles
 * it.
 *
 * @param id - The module's id, as the bundler names it.
 * @param read - Reads a file, so a test can stand in for the file system.
 * @returns `true` for a file of the runtime.
 */
function isRuntimeFile(
  id: string,
  read: (file: string) => string = (file) => readFileSync(file, 'utf8')
): boolean {
  if (!DIST_MODULE.test(id)) {
    return false;
  }
  try {
    const manifest: unknown = JSON.parse(read(join(dirname(dirname(id)), 'package.json')));
    return (
      typeof manifest === 'object' &&
      manifest !== null &&
      (manifest as { name?: unknown }).name === '@ttylabs/sigil'
    );
  } catch {
    return false;
  }
}

/**
 * Whether a module id is `@ttylabs/sigil`'s own parser chunk, and not a file of an app
 * that happens to be called `parse-<hash>.mjs` in a directory called `dist`.
 *
 * @param id - The module's id, as the bundler names it.
 * @param read - Reads a file, so a test can stand in for the file system.
 * @returns `true` for the runtime's parser.
 */
export function isRuntimeParser(id: string, read?: (file: string) => string): boolean {
  return PARSER_MODULE.test(id) && isRuntimeFile(id, read);
}

/**
 * Whether an `INEFFECTIVE_DYNAMIC_IMPORT` is about the runtime alone, which nobody building
 * an app can act on.
 *
 * The runtime loads some of its modules with `import()` that its parser also imports
 * statically. Grouping puts both in one chunk, and rolldown then says the `import()` moves
 * nothing. An importer of the app's own keeps the warning.
 *
 * @param log - The module and its importers, as rolldown reports them.
 * @param read - Reads a file, so a test can stand in for the file system.
 * @returns `true` when the module and every importer is the runtime's.
 */
export function isRuntimeImportWarning(
  log: { id?: string; ids?: string[] },
  read?: (file: string) => string
): boolean {
  const { id, ids } = log;
  return (
    id !== undefined && !!ids?.length && [id, ...ids].every((file) => isRuntimeFile(file, read))
  );
}

/**
 * The group that puts everything a run needs before it has read argv into one chunk
 * (SIG-1380).
 *
 * Left to itself the bundler splits shared code by which chunks import it, which is the
 * right answer for code that some runs use and others do not, and a poor one for the
 * thirty-odd small modules `main()` loads on every run: a built app's `--version` read 24
 * files, and what node spends on a file -- resolving it, `stat`ing and reading it,
 * linking it -- is paid per file and not per byte. The parser's static graph is
 * everything that run needs and nothing it does not, since a static import is loaded
 * whether or not anything is asked, so the group is that module and its dependencies
 * (`includeDependenciesRecursively` is rolldown's default and is written out so that the
 * dependency is read here). What the parser reaches with `import()` -- the help screen,
 * the completion entries, the update check, an extension's mount -- is not in it and is
 * still a chunk of its own, loaded when the run asks.
 *
 * @returns The group, for `output.codeSplitting.groups`.
 */
export function startupGroup(): CodeSplittingGroup {
  const known = new Map<string, boolean>();
  return {
    includeDependenciesRecursively: true,
    name: 'startup',
    test: (id: string): boolean => {
      let answer = known.get(id);
      if (answer === undefined) {
        answer = isRuntimeParser(id);
        known.set(id, answer);
      }
      return answer;
    },
  };
}
