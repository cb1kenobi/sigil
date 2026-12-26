/**
 * The two rolldown plugins that settle a feature in the code (SIG-1368).
 *
 * `sigil:feature-declarations` rewrites what declares a feature and `sigil:feature-reads` folds
 * what reads one. They are two plugins for the reason the template compile and the style shake
 * are: different questions about different syntax, source maps that compose on their own, and each
 * testable without the other. What they have in common is here -- which modules are asked, and what
 * is collected -- and the rewrites themselves are `fold-declarations.ts` and `fold-reads.ts`, each
 * of which runs its own check inside its own walk.
 *
 * ## Which modules
 *
 * **The app's own, as the bundle reaches them**, which is what `isAppsOwn()` says: inside the app
 * root and under no `node_modules`. The runtime is not asked -- it defines `getFeature()` and says
 * `feature` in a hundred places -- and neither is a dependency, whose declarations are its own and
 * whose failure the author could not fix. A sigil extension the app bundles is not the host's
 * either, whatever directory it sits in: its schema declares features of its own, which the host's
 * schema does not and which a settled name of the same spelling must not delete (SIG-1366).
 *
 * ## What it reports
 *
 * Failures are collected and not thrown out of the hook, as an uncompilable template is: rolldown
 * folds a throw into an aggregated message with the toolchain's own stack, and one throw stops at
 * the first module where an app with three should hear about all of them. The build raises them
 * after the bundle, which is the one place the transform has run.
 *
 * Each failure is located in the file the author wrote and not in the text the fold was handed,
 * which the template compile and, for the reads fold, the declarations fold have already
 * rewritten: `traced()` reads it back through the map rolldown composes.
 */

import type { Diagnostic } from './diagnostic.ts';
import { foldDeclarations, DECLARATIONS_RE } from './fold-declarations.ts';
import { foldReads, READS_RE } from './fold-reads.ts';
import { MODULE_RE } from './parse-module.ts';
import type { FoundSchema } from './schema-module.ts';
import { originalPosition } from './source-map.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import type { Plugin } from 'rolldown';

/** What the two plugins need to know about the build. */
export interface FeaturePluginsOptions {
  /**
   * Whether a module is one the plugins read: the app's own, and not a sigil extension.
   *
   * @param id - The module, as the bundler names it.
   * @returns Whether to ask it.
   */
  readonly own: (id: string) => boolean;
  /** The app's schema module, which is where the `features` block is deleted from. */
  readonly schema: string;
  /** What `findSchema()` answered, which says which export of it is the schema. */
  readonly followed?: FoundSchema;
  /** Each settled name and whether it is on. */
  readonly settled: ReadonlyMap<string, boolean>;
}

/** The plugins, and what they collected. */
export interface FeaturePlugins {
  /**
   * What the plugins found fatal, once the bundle has been generated.
   *
   * Includes a name settled off whose `features` entry was in no module the build rewrote, which is
   * a name left in the bundle that the rewrite had no way to say it missed.
   *
   * @returns Every failure.
   */
  finish(): Diagnostic[];
  /** The plugins, in the order they run. */
  readonly plugins: readonly Plugin[];
}

/**
 * Puts what a fold found back where the author wrote it.
 *
 * A fold is handed what the transforms before it wrote -- the template compile, and for the reads
 * fold the declarations fold, which deletes a command's lines -- so the line and column it found
 * are in that text, and the build promises the file's. The map rolldown composes from the
 * transform's input back to the file is the way back, and it is asked for only when there is
 * something to put back. A position on a line a transform wrote has no place in the file, so it
 * is reported by file alone rather than at a line that would be wrong.
 *
 * @param context - The transform's plugin context, which a test calling the handler bare lacks.
 * @param found - What the fold found, located in the text it was handed.
 * @returns The same, located in the file.
 */
function traced(context: unknown, found: readonly Diagnostic[]): Diagnostic[] {
  if (!found.length) {
    return [];
  }

  const combined = (
    context as { getCombinedSourcemap?: () => { mappings: string } } | undefined
  )?.getCombinedSourcemap?.();
  // no map, or an empty one, is a module no transform before this one rewrote
  if (!combined?.mappings) {
    return [...found];
  }

  return found.map((diagnostic) => {
    if (diagnostic.line === undefined || diagnostic.column === undefined) {
      return diagnostic;
    }
    const at = originalPosition(combined, { column: diagnostic.column, line: diagnostic.line });
    if (at) {
      return { ...diagnostic, ...at };
    }
    const { column: _column, line: _line, ...rest } = diagnostic;
    return rest;
  });
}

/**
 * Builds the two plugins for a build that settles something.
 *
 * @param options - Which modules, and what is settled.
 * @returns The plugins, and the way to ask what they found.
 */
export function featurePlugins(options: FeaturePluginsOptions): FeaturePlugins {
  const { followed, own, schema, settled } = options;
  const failures: Diagnostic[] = [];
  const removed = new Set<string>();

  const plugins: Plugin[] = [
    {
      name: 'sigil:feature-declarations',
      /**
       * Rewrites a module's declarations of a settled feature: the property goes where the feature
       * is on, and the declaration goes where it is off.
       *
       * A `transform` and not an edit on disk, so what is rewritten is what the bundle reaches and
       * nothing is written to the app. The filter narrows natively to a module that says `feature`
       * at all, and the map is returned because a transform without one drops the module from the
       * sourcemap.
       */
      transform: {
        filter: { code: DECLARATIONS_RE, id: MODULE_RE },
        handler(this: unknown, code: string, id: string) {
          if (!own(id)) {
            return null;
          }

          const result = foldDeclarations(id, code, settled, id === schema ? followed : undefined);
          if (!result) {
            return null;
          }

          failures.push(...traced(this, result.failures));
          for (const name of result.removed) {
            removed.add(name);
          }

          return result.folded ? { code: result.folded.code, map: result.folded.map } : null;
        },
      },
    } satisfies Plugin,
    {
      name: 'sigil:feature-reads',
      /**
       * Folds `getFeature()`, `useFeature()` and `setFeature()` called with the name of a settled
       * feature, so the branch that asked is dead code the minifier drops.
       *
       * The filter is the text of the three names or of the package's own name, and not the module they are imported from, since
       * a re-export, a namespace and a `require()` all mention them and one of those is a way of
       * reading that has to be refused rather than missed.
       */
      transform: {
        filter: { code: READS_RE, id: MODULE_RE },
        handler(this: unknown, code: string, id: string) {
          if (!own(id)) {
            return null;
          }

          const result = foldReads(id, code, settled);
          if (!result) {
            return null;
          }

          failures.push(...traced(this, result.failures));

          return result.folded ? { code: result.folded.code, map: result.folded.map } : null;
        },
      },
    } satisfies Plugin,
  ];

  return {
    finish() {
      const missed = [...settled]
        .filter(([name, on]) => !on && !removed.has(name))
        .map(([name]): Diagnostic => ({
          file: schema,
          message: `the \`features\` entry of "${escapeControls(name)}", which is settled off, was in no module the build rewrote, so it would be left in the bundle and the app could switch it on; the schema has to be a module of the app's own that writes \`features\` as an object literal`,
          severity: 'error',
        }));

      // a module that failed reports nothing it removed, and the entry it would have removed is not
      // a second thing wrong with the build
      return failures.length ? [...failures] : missed;
    },
    plugins,
  };
}
