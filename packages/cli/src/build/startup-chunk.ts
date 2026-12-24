import { basename, dirname } from 'node:path';
import type { CodeSplittingGroup, Plugin } from 'rolldown';

/**
 * The runtime's parser, as the file the package's build names it.
 *
 * `main()` imports it with `import('./parser/parse.js')`, and the chunk is named after its
 * first module and a hash of the content: `parse-1a2b3c4d.mjs`. Everything `main()` needs to
 * answer `--version` is that module's static graph, which is why it is the one to ask about;
 * `startup-chunk.test.ts` fails if the package ever names it something else, so a rename is
 * a test failure and not a build that quietly stops grouping.
 */
const PARSER_FILE = /^parse-[0-9a-f]{8}\.mjs$/;

/**
 * Whether a module id is the parser of the runtime the app was built against.
 *
 * Only the copy the generated entry resolves: a dependency may carry a second copy of
 * `@ttylabs/sigil`, whose parser no run needs until that dependency is called, and grouping
 * it would load both before anything.
 *
 * @param id - The module's id, as the bundler names it.
 * @param dist - The directory the app's own runtime was resolved in.
 * @returns `true` for that runtime's parser.
 */
export function isRuntimeParser(id: string, dist: string | undefined): boolean {
  return dist !== undefined && dirname(id) === dist && PARSER_FILE.test(basename(id));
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
 * @param dist - The directory the app's own runtime was resolved in.
 * @returns `true` when the module and every importer is the runtime's.
 */
export function isRuntimeImportWarning(
  log: { id?: string; ids?: string[] },
  dist: string | undefined
): boolean {
  const { id, ids } = log;
  return (
    dist !== undefined &&
    id !== undefined &&
    !!ids?.length &&
    [id, ...ids].every((file) => dirname(file) === dist)
  );
}

/** What a build that keeps the start-up chunk adds to the bundler. */
export interface StartupChunk {
  /** Finds the app's runtime; goes in the bundle's `plugins`. */
  plugin: Plugin;
  /** Goes in `output.codeSplitting.groups`. */
  group: CodeSplittingGroup;
  /** Whether a log is the one warning the group causes. */
  isImportWarning(log: { id?: string; ids?: string[] }): boolean;
}

/**
 * Puts everything a run needs before it has read argv into one chunk (SIG-1380).
 *
 * Left to itself the bundler splits shared code by which chunks import it, which is the
 * right answer for code that some runs use and others do not, and a poor one for the
 * thirty-odd small modules `main()` loads on every run: a built app's `--version` read two
 * dozen files, and what node spends on a file -- resolving it, `stat`ing and reading it,
 * linking it -- is paid per file and not per byte. The parser's static graph is everything
 * that run needs and nothing it does not, since a static import is loaded whether or not
 * anything is asked, so the group is that module and its dependencies
 * (`includeDependenciesRecursively` is rolldown's default and is written out so that the
 * dependency is read here). What the parser reaches with `import()` -- the help screen, the
 * completion entries, the update check, an extension's mount -- is not in it and is still a
 * chunk of its own, loaded when the run asks.
 *
 * Only for a generated entry, which calls `main()` on every run. An app's own `bin` may
 * answer something without it, and would then read the parser for nothing.
 *
 * @param runtime - The specifier the generated entry imports.
 * @param from - The generated entry.
 * @returns The plugin, the group and the warning test.
 */
export function startupChunk(runtime: string, from: string): StartupChunk {
  let dist: string | undefined;
  return {
    plugin: {
      name: 'sigil:startup-chunk',
      async buildStart() {
        const found = await this.resolve(runtime, from);
        // an external runtime is not in the bundle, so there is nothing to group
        dist = found && !found.external ? dirname(found.id) : undefined;
      },
    },
    group: {
      includeDependenciesRecursively: true,
      name: 'startup',
      test: (id: string): boolean => isRuntimeParser(id, dist),
    },
    isImportWarning: (log) => isRuntimeImportWarning(log, dist),
  };
}
