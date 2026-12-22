import { CLIError } from '../util/cli-error.js';
import { diagnostic } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';
import { settledFeatures } from './settled.js';
import type { DeclaredFeature, FeatureReader } from './slot.js';
import type { FeatureConfig, FeatureInfo, FeatureSource } from './types.js';

type Listener = (value: boolean) => void;

/** The features of one call. */
export class FeatureStore implements FeatureReader {
  readonly declared: ReadonlyMap<string, DeclaredFeature>;
  /**
   * What the build settled, for the names this schema declares: nothing moves these, which is what
   * settling is. Empty for an app that was not built, or built with none.
   */
  readonly #frozen = new Map<string, boolean>();
  /** Names the environment variable decided, which nothing below it can move. */
  readonly #pinned = new Map<string, boolean>();
  /** Names `setFeature()` wrote, which outrank everything. */
  readonly #set = new Map<string, boolean>();
  /** What `decideFeatures` answered, kept so a config change can fall through to it. */
  readonly #decided = new Map<string, boolean>();
  readonly #values = new Map<string, boolean>();
  readonly #sources = new Map<string, FeatureSource>();
  readonly #listeners = new Map<string, Set<Listener>>();
  #config: FeatureConfig | undefined;
  #unwatch: (() => void) | undefined;

  constructor(declared: ReadonlyMap<string, DeclaredFeature>) {
    this.declared = declared;
    const settled = settledFeatures();
    for (const [name, decl] of declared) {
      const frozen = settled.get(name);
      if (frozen === undefined) {
        this.#values.set(name, decl.default);
        this.#sources.set(name, 'default');
      } else {
        this.#frozen.set(name, frozen);
        this.#values.set(name, frozen);
        this.#sources.set(name, 'settled');
      }
    }
  }

  /**
   * Records what the list variable said, which beats every other source.
   *
   * @param name - A declared feature.
   * @param value - On or off.
   */
  pin(name: string, value: boolean): void {
    this.#pinned.set(name, value);
    this.#settle(name);
  }

  /**
   * Records what `decideFeatures` answered.
   *
   * @param name - A declared feature.
   * @param value - On or off.
   */
  decide(name: string, value: boolean): void {
    this.#decided.set(name, value);
    this.#settle(name);
  }

  /**
   * Reads what the config says for a feature, and keeps the config to read again.
   *
   * @param config - What `main()` was handed.
   */
  useConfig(config: FeatureConfig): void {
    this.#config = config;
    for (const name of this.declared.keys()) {
      this.#settle(name);
    }
  }

  /** What a feature is now. `false` for a name nothing declared. */
  get(name: string): boolean {
    return this.#values.get(name) ?? false;
  }

  /**
   * `setFeature()`: an override for the length of the run, which wins over every source -- but
   * one, because a build settled it and that is fixed for the life of the build.
   */
  override(name: string, value: boolean): void {
    if (this.#frozen.has(name)) {
      throw diagnostic(
        Error,
        'SIGIL_FEATURE_SETTLED',
        `setFeature("${escapeControls(name)}") names a feature this build settled, which cannot be changed at run time`
      );
    }
    this.#set.set(name, value);
    this.#settle(name);
  }

  /** Every feature, in declaration order. */
  list(): FeatureInfo[] {
    return [...this.declared].map(([name, decl]) => ({
      default: decl.default,
      ...(decl.desc === undefined ? {} : { desc: decl.desc }),
      name,
      source: this.#sources.get(name) ?? 'default',
      value: this.get(name),
    }));
  }

  /**
   * Follows a feature. The first follower starts watching the config, and the last stops.
   *
   * @param name - A feature.
   * @param listener - Called with the new value when it changes.
   * @returns The way to stop following, safe to call twice.
   */
  subscribe(name: string, listener: Listener): () => void {
    let set = this.#listeners.get(name);
    if (!set) {
      this.#listeners.set(name, (set = new Set()));
    }
    set.add(listener);

    if (this.#unwatch === undefined && typeof this.#config?.watch === 'function') {
      this.#unwatch = this.#config.watch('features', () => {
        for (const each of this.declared.keys()) {
          this.#settle(each);
        }
      });
    }

    return () => {
      if (!set.delete(listener)) {
        return;
      }
      if (set.size === 0) {
        this.#listeners.delete(name);
      }
      if (this.#listeners.size === 0) {
        this.#unwatch?.();
        this.#unwatch = undefined;
      }
    };
  }

  /** Stops watching the config. The call is over. */
  dispose(): void {
    this.#listeners.clear();
    this.#unwatch?.();
    this.#unwatch = undefined;
  }

  /** The value a feature has, from the source that outranks the others that spoke. */
  #settle(name: string): void {
    const decl = this.declared.get(name);
    if (!decl) {
      return;
    }

    let value: boolean;
    let source: FeatureSource;

    if (this.#frozen.has(name)) {
      // settled: none of the sources below is asked, the config included, so a value in it that is
      // not a boolean is no error for a feature it can no longer move
      value = this.#frozen.get(name)!;
      source = 'settled';
    } else if (this.#set.has(name)) {
      value = this.#set.get(name)!;
      source = 'set';
    } else if (this.#pinned.has(name)) {
      value = this.#pinned.get(name)!;
      source = 'environment';
    } else {
      const configured = this.#configured(name);
      if (configured !== undefined) {
        value = configured;
        source = 'config';
      } else if (this.#decided.has(name)) {
        value = this.#decided.get(name)!;
        source = 'decided';
      } else {
        value = decl.default;
        source = 'default';
      }
    }

    this.#sources.set(name, source);
    if (this.#values.get(name) === value) {
      return;
    }
    this.#values.set(name, value);
    // a copy, since a listener may unsubscribe itself while it is being told
    const heard = this.#listeners.get(name);
    for (const listener of heard ? [...heard] : []) {
      listener(value);
    }
  }

  #configured(name: string): boolean | undefined {
    if (!this.#config) {
      return undefined;
    }
    const value = this.#config.get(`features.${name}`);
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value !== 'boolean') {
      // the person's own config, so a message for them rather than a developer error
      throw new CLIError(
        `Expected features.${escapeControls(name)} in the config to be true or false`
      );
    }
    return value;
  }
}
