/**
 * The types a feature is declared and read with, in a module of their own so that the
 * declaration of `@ttylabs/sigil/renderer`, which reads one, does not reach the whole of
 * `types.ts` for it.
 */
/**
 * The names of the features an app declares, for the compiler to check a name against.
 *
 * Empty here, and an app fills it in by declaration merging so that a name is a name and a
 * typo is a type error:
 *
 * ```ts
 * declare module '@ttylabs/sigil' {
 *   interface FeatureNames {
 *     newDeploy: true;
 *   }
 * }
 * ```
 *
 * While it is empty a feature name is any string, which is what an app that has not said
 * gets. The value of a key is not read, so write `true`.
 */
interface FeatureNames {}
/**
 * A feature's name: one of the keys of {@link FeatureNames} when an app has declared any,
 * and any string while it has not.
 */
type FeatureName = keyof FeatureNames extends never ? string : keyof FeatureNames & string;
/** What `Schema.features` says about one feature. */
interface FeatureDeclaration {
  /**
   * What the feature is for. Written for the app's own developers: nothing an end user
   * can reach prints it.
   */
  desc?: string;
  /**
   * Whether the feature is on when nothing says otherwise. A boolean, and `false` when
   * left out.
   */
  default?: boolean;
}
/**
 * Where a feature's value was read from, in the order the sources are asked.
 *
 * `'set'` is `setFeature()`, which outranks the rest for the length of the run, and `'settled'`
 * is the build: a feature `sigil build` settled answers it whatever else is asked, and nothing
 * outranks it.
 */
type FeatureSource = "config" | "decided" | "default" | "environment" | "set" | "settled";
/** One feature as `listFeatures()` reports it. */
interface FeatureInfo {
  readonly default: boolean;
  readonly desc?: string;
  readonly name: string;
  /** Which source answered. */
  readonly source: FeatureSource;
  /** What `getFeature()` answers. */
  readonly value: boolean;
}
/**
 * Anything that can say what the user's config holds, which is all a feature needs of it:
 * a `Config` is one. `get()` is read once per declared feature when a run starts, with the
 * dotted path `features.<name>`, and has to be synchronous.
 *
 * `watch()` is optional. A `Config` has it, and a `useFeature()` cell follows what it says.
 */
interface FeatureConfig {
  get(path: string): unknown;
  watch?(path: string, handler: () => void): () => void;
}
/**
 * The function an app hands `main()` to decide features itself, from a remote flag service,
 * a licence check or the user's account tier. Handed the declared features and answering
 * `{ name: boolean }` for any subset of them, or a promise of that.
 */
type FeatureDecider = (declared: Readonly<Record<string, Readonly<{
  default: boolean;
  desc?: string;
}>>>) => Partial<Record<string, boolean>> | Promise<Partial<Record<string, boolean>>>;
export { FeatureName as a, FeatureInfo as i, FeatureDecider as n, FeatureNames as o, FeatureDeclaration as r, FeatureSource as s, FeatureConfig as t };