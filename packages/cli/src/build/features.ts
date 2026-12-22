/**
 * Settling features at build time (SIG-1367).
 *
 * `"features": { "newDeploy": false }` in `sigil.json`, and `sigil build --features
 * newDeploy,-legacyAuth` over it, decide a feature for the life of one build instead of leaving
 * it to the environment, the config and the app's function. That is a different promise from the
 * runtime gate and not a faster version of it: a runtime-off feature can be switched on by the
 * person running the app, and a settled one cannot.
 *
 * ## What settling does, and what it deliberately does not
 *
 * - **The built runtime is told, with a `define`** (`featuresDefine()`), which is the source of
 *   truth: a settled name answers its settled value whatever else is asked, and `setFeature()`
 *   refuses it. A read the build does not recognise is therefore never a change in behaviour.
 * - **The baked tree is settled** (`settleTree()`): a command gated by a feature settled off is
 *   left out with its subtree, so no `load: () => import(...)` is printed for it and a routed
 *   module behind it never reaches the bundler; one gated by a feature settled on has its gate
 *   dropped and is an ordinary command.
 * - **The schema module is not rewritten.** `compose()` spreads it whole, so the `features` block,
 *   every `feature: 'x'` in it, gated root options and inline handlers still ship, and so does a
 *   gated branch inside a shared module. That is the next stage's, and nothing here claims "no
 *   trace" of a settled-off feature. The define is what keeps those correct: an option gated by a
 *   feature settled off is absent at run time because the store says so.
 *
 * ## Only `sigil build` settles
 *
 * `sigil package` reads neither the file's `features` nor the flag, and says so when the file has
 * some: a packaged binary keeps the runtime gate its features always had.
 */

import { quote } from '../template/emit.ts';
import type { Diagnostic } from './diagnostic.ts';
import type { DeclaredFeatures } from './discover.ts';
import type { ResolvedCommand } from './tree.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { FEATURE_NAME, FEATURES_DEFINE, parseFeatureList } from '@ttylabs/sigil/internal/toolchain';

/** The settled features of one build, and where each came from. */
export interface SettledFeatures {
  /** Which of the two said it, for a message about a name that was wrong. */
  readonly from: ReadonlyMap<string, 'file' | 'flag'>;
  /** Each settled name and whether it is on, sorted by name so one build is one set of bytes. */
  readonly values: ReadonlyMap<string, boolean>;
}

/**
 * What `sigil.json` and `--features` settle between them.
 *
 * The flag is merged over the file name by name and wins, as argv beats a file everywhere else:
 * `--features -newDeploy` over `"newDeploy": true` is off, and a name only the file lists stays
 * what the file says. Several `--features` are read in order as one list, the last mention of a
 * name winning, which is the list variable's own rule.
 *
 * @param file - `features` of `sigil.json`, already checked to be an object of booleans.
 * @param flags - What every `--features` held.
 * @returns The settled names.
 * @throws A `CLIError` for a name in the flag that is not a feature name.
 */
export function readSettled(
  file: Readonly<Record<string, boolean>> | undefined,
  flags: readonly string[] | undefined
): SettledFeatures {
  const merged = new Map<string, { from: 'file' | 'flag'; value: boolean }>();

  for (const [name, value] of Object.entries(file ?? {})) {
    merged.set(name, { from: 'file', value });
  }

  for (const [name, value] of parseFeatureList((flags ?? []).join(','))) {
    if (!FEATURE_NAME.test(name)) {
      throw new CLIError(
        `--features: "${escapeControls(name)}" is not a feature name; a name is an identifier, and "-" in front of one turns it off`
      );
    }
    merged.set(name, { from: 'flag', value });
  }

  const names = [...merged.keys()].toSorted();

  return {
    from: new Map(names.map((name) => [name, merged.get(name)!.from])),
    values: new Map(names.map((name) => [name, merged.get(name)!.value])),
  };
}

/**
 * The names a build settles that the schema does not declare.
 *
 * An error, because the author who wrote `"newDeplyo": false` meant to remove a feature and a
 * build that quietly settled nothing would ship it. A schema whose `features` cannot be read is
 * an error too, as long as there is something to settle: nothing can then be checked, and the
 * answer that lets a typo through is the one this exists to refuse.
 *
 * @param settled - What the build settles.
 * @param declared - What the schema declares, from `readDeclaredFeatures()`; asked only when there
 *   is a name to check, so an app that settles nothing never has its schema read for this.
 * @param files - Where each source of a name lives, for the diagnostic to name.
 * @returns One error per name, or the one saying the schema could not be read.
 */
export function checkSettled(
  settled: SettledFeatures,
  declared: () => DeclaredFeatures,
  files: { readonly config: string; readonly schema: string }
): Diagnostic[] {
  if (settled.values.size === 0) {
    return [];
  }

  const read = declared();
  if ('unreadable' in read) {
    return [read.diagnostic];
  }

  const known = new Set(read.names);
  const found: Diagnostic[] = [];

  for (const name of settled.values.keys()) {
    if (known.has(name)) {
      continue;
    }

    const where = settled.from.get(name) === 'flag' ? '--features' : '"features" in sigil.json';
    found.push({
      file: settled.from.get(name) === 'flag' ? files.schema : files.config,
      message:
        `${where} settles "${escapeControls(name)}", which the schema does not declare, so the build would settle nothing and ship what it was meant to remove; ` +
        (read.names.length
          ? `the schema declares ${read.names.map((one) => `"${escapeControls(one)}"`).join(', ')}`
          : 'the schema declares no features'),
      severity: 'error',
    });
  }

  return found;
}

/**
 * A resolved tree with the settled features applied.
 *
 * A command gated by a feature settled **off** is deleted, subtree and module with it, and one
 * gated by a feature settled **on** loses its `feature`, so it is an ordinary command the runtime
 * never asks about. A gate on a feature nobody settled is untouched. Only the gate a placeholder
 * or a `commands.json` entry carries is here, which is the only one a built tree has: a module's
 * own is read when it loads, and the runtime's store answers it from the define.
 *
 * @param commands - The tree.
 * @param settled - Each settled name and whether it is on.
 * @returns The same tree when nothing in it was settled, and a new one otherwise.
 */
export function settleTree(
  commands: readonly ResolvedCommand[],
  settled: ReadonlyMap<string, boolean>
): readonly ResolvedCommand[] {
  if (settled.size === 0) {
    return commands;
  }

  return commands.flatMap((command): ResolvedCommand[] => {
    const value = command.feature === undefined ? undefined : settled.get(command.feature);

    if (value === false) {
      return [];
    }

    const { feature: _gate, ...rest } = command;

    return [
      {
        ...(value === true ? rest : command),
        commands: settleTree(command.commands, settled),
      },
    ];
  });
}

/**
 * The `define` entry the bundler is given for the settled names.
 *
 * Stringified twice, as the update check's is, because `define` replaces an identifier with a
 * snippet of source: the value is a JSON string literal holding the JSON.
 *
 * @param settled - Each settled name and whether it is on.
 * @returns The define map, which is empty when nothing is settled.
 */
export function featuresDefine(settled: ReadonlyMap<string, boolean>): Record<string, string> {
  return settled.size === 0
    ? {}
    : { [FEATURES_DEFINE]: quote(JSON.stringify(Object.fromEntries(settled))) };
}

/**
 * What a build says about what it settled, for the developer who wrote it. Nothing here is an end
 * user's: the built app prints no feature name.
 *
 * @param settled - What the build settled.
 * @param left - How many commands settling left out of the tree.
 * @returns The sentence, or nothing when nothing was settled.
 */
export function settledNote(settled: SettledFeatures, left: number): string | undefined {
  if (settled.values.size === 0) {
    return undefined;
  }

  const each = [...settled.values].map(
    ([name, on]) => `${escapeControls(name)} ${on ? 'on' : 'off'}`
  );

  return `Settled ${each.join(', ')}${left ? `, leaving out ${left} command${left === 1 ? '' : 's'}` : ''}.`;
}

/**
 * The warning for `sigil package` over a `sigil.json` that settles features.
 *
 * Only `sigil build` settles, so a binary made from the same file still gates each of those
 * features at run time, and an author who settled `legacyAuth` off to be certain of it would
 * otherwise package an app in which the environment can turn it back on. A warning rather than a
 * refusal, for the reason `compileCacheIgnored()` is: `sigil.json` is one file for both commands.
 *
 * @param file - The `sigil.json` that says so.
 * @returns A warning located at the file.
 */
export function featuresIgnored(file: string): Diagnostic {
  return {
    file,
    message:
      '"features" is ignored by sigil package: a binary keeps the runtime gate for each of them, so nothing is settled in it and the environment or the config can still turn one on. Only sigil build settles features',
    severity: 'warning',
  };
}
