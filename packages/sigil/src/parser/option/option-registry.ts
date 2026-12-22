import { gatedOff } from '../../features/slot.js';
import { Internal, InternalOption, Option } from '../../types.js';
import { camelCase } from '../../util/camel-case.js';
import { diagnostic } from '../../util/diagnostic.js';
import { escapeControls } from '../../util/escape-controls.js';
import { assertOwnCopy } from '../../util/foreign-internal.js';
import { assertRegistryEntry } from '../../util/registry-entry.js';
import { initOptionSync, lockOption } from './init-option.js';

/**
 * Computes the key an option is stored under.
 *
 * A negated flag and its positive twin — `--no-cheese` and `--cheese <type>` —
 * resolve to the same name and the same destination, yet they are two distinct
 * options: one takes a value, the other only turns the destination off. Keying
 * them apart is what lets a schema declare both without one replacing the
 * other. A `:` cannot appear in an option name, so a negated key can never
 * collide with a positive one.
 *
 * @param opt - The initialized option.
 * @returns The registry key.
 */
function optionKey(opt: InternalOption): string {
  return opt.negate ? `no:${opt.name}` : opt.name;
}

export class OptionRegistry extends Map<string, InternalOption> {
  // null-prototype, for the same reason as `CommandRegistry`: an option named
  // `__proto__` cannot register its bare name on a plain object, and a lookup of
  // `constructor` or `toString` finds `Object.prototype`'s and short-circuits
  // the `#chars[name] || #lookup[name]` fall-through with something that is
  // truthy and is not a key
  #chars: Record<string, string> = Object.create(null);
  /**
   * The spellings of options a feature turned off, which are refused rather than passed
   * through as undeclared ones. Held beside the registry and not in it, so nothing that
   * walks the options meets one.
   */
  #disabled = new Set<string>();
  /** The destinations of those options, which another spelling of the same word reaches. */
  #disabledDests = new Set<string>();
  #lookup: Record<string, string> = Object.create(null);
  /** The options `addSync()` was asked to build without locking, until `lockPending()`. */
  #unlocked: InternalOption[] | undefined;

  async add(it: Option | InternalOption): Promise<void> {
    this.addSync(it);
  }

  /**
   * `add()` without the promise, for the callers that build a whole registry at once
   * (SIG-1337). It is `add()`'s own body, so what it refuses and the order it registers in
   * are the same; only a refusal is thrown here where `add()` rejects.
   *
   * Internal: not in the declarations, because `owned` builds from the object it is handed
   * instead of copying it, which is right only for a copy the library made itself.
   *
   * @internal
   * @param it - A declaration, or an option that was already built.
   * @param owned - Whether `it` is a declaration copy nobody else holds, as
   * `optionDeclarations()` yields, so it need not be copied again.
   * @param defer - Whether to leave the option's derived properties unlocked until
   * `lockPending()`, which is for a registry nobody else holds yet (SIG-1345).
   */
  addSync(it: Option | InternalOption, owned = false, defer = false): void {
    // `null` has no `name` to read, and is refused before anything is
    assertRegistryEntry(it, 'option');

    // an option another copy built would be taken for a declaration and rebuilt, which
    // mostly works and is the wrong answer: what it carried is gone, and nothing says so
    assertOwnCopy(it, 'option', it.name);

    const built = Internal in it;
    const opt = (built ? it : initOptionSync(it, owned, defer)) as InternalOption;
    const { name } = opt;

    if (!name || typeof name !== 'string') {
      throw diagnostic(
        TypeError,
        'SIGIL_OPTION_FORMAT_INVALID',
        `Invalid option name: ${escapeControls(JSON.stringify(it.name))}`
      );
    }

    // an option whose feature is off does not exist, and its spelling is still not free to
    // be read as an undeclared option: `--dry-run` would otherwise come out as `dryRun: true`
    // through `allowUnknownOptions`, which is the one way an end user could find it
    if (gatedOff(opt.feature, () => `the "${escapeControls(opt.name)}" option`)) {
      for (const spelling of [...opt[Internal].long, ...opt[Internal].short]) {
        this.#disabled.add(spelling);
      }
      this.#disabledDests.add(camelCase(name));
      return;
    }

    const negate = !!opt.negate;
    const key = optionKey(opt);
    const twinKey = negate ? name : `no:${name}`;
    const twin = super.get(twinKey);

    // asked before anything is written, so a refused option leaves the registry
    // as it found it
    this.#assertFree(opt, key);

    this.set(key, opt);

    if (defer && !built) {
      (this.#unlocked ??= []).push(opt);
    }

    if (twin) {
      // the two share a destination, and the positive twin owns it: it is
      // kept ahead of the negated one so environment and default fallbacks
      // resolve in the same order no matter which was declared first, and
      // the negated flag's implied default gives way to it, so that
      // `--cheese <type>` is not quietly satisfied by the `true` that
      // `--no-cheese` implies
      const negated = negate ? opt : twin;
      const positive = negate ? twin : opt;
      negated[Internal].skipDefault = negated[Internal].impliedDefault;
      positive[Internal].negatedTwin = negated;

      if (!negate) {
        this.delete(twinKey);
        this.set(twinKey, twin);
      }
    }

    for (const alias of opt[Internal].short) {
      this.#chars[alias] = key;
    }

    // a negated flag answers to the positive spelling as well, but only
    // claims it when nothing else has, so `--cheese` resolves to
    // `--cheese <type>` in either declaration order
    for (const alias of [...opt[Internal].long, name]) {
      if (negate && (alias === name || alias === `--${name}`)) {
        this.#lookup[alias] ??= key;
      } else {
        this.#lookup[alias] = key;
      }
    }
  }

  /**
   * Locks every option `addSync()` built with `defer`, once. A registry that was built that
   * way is handed to nobody until this has run.
   *
   * @internal
   */
  lockPending(): void {
    const pending = this.#unlocked;
    if (pending !== undefined) {
      this.#unlocked = undefined;
      for (const opt of pending) {
        lockOption(opt);
      }
    }
  }

  /**
   * Refuses an option that would take a spelling another option holds.
   *
   * A later registration used to win a shared spelling silently, so
   * `'-a, --alpha'` beside `'-a, --beta'` sent `-a` to `--beta` while help
   * printed `-a` on both rows -- one of them a lie, and nothing said which. An
   * option's every spelling is in its help row, which is the difference from a
   * command's property alias that lets `CommandRegistry` keep later-wins
   * between aliases.
   *
   * Three things are not a collision. An option registered under the **same
   * key** is a replacement, which is how a hook swaps a declaration out, and it
   * inherits every spelling the one it replaces held. A spelling whose holder
   * is no longer in the registry is a stale entry, not an owner. And a negated
   * flag's claim on the positive long spelling, `--name`, is a fallback that
   * gives way to its twin, so the twin taking it back is the rule rather than a
   * clash. That exemption is for `--name` alone: a short alias both twins
   * declare is refused whichever of them is declared first.
   *
   * @param opt - The option arriving.
   * @param key - The key it will be stored under.
   */
  #assertFree(opt: InternalOption, key: string): void {
    const positive = `--${opt.name}`;
    const holder = (spelling: string, held: string | undefined): void => {
      if (held === undefined || held === key || !super.has(held)) {
        return;
      }
      const other = super.get(held) as InternalOption;
      // the negated twin's fallback claim on `--name`, which it only ever took
      // because nothing else had. That spelling and no other: a short alias the
      // twin declared is its own, so the positive twin declaring it too is a
      // collision in either order rather than only when it arrives first
      if (spelling === positive && !opt.negate && other.negate && other.name === opt.name) {
        return;
      }
      throw diagnostic(
        Error,
        'SIGIL_OPTION_SPELLING_TAKEN',
        `Options "${escapeControls(other.format)}" and "${escapeControls(opt.format)}" both declare ${escapeControls(spelling)}: an option's spelling must be its own`
      );
    };

    for (const alias of opt[Internal].short) {
      holder(alias, this.#chars[alias]);
    }

    for (const alias of opt[Internal].long) {
      // a negated flag claims the positive spelling only where it is free, so it
      // never collides over that one: see `add()`
      if (!(opt.negate && alias === positive)) {
        holder(alias, this.#lookup[alias]);
      }
    }
  }

  /**
   * Whether a spelling belongs to an option a feature turned off.
   *
   * @internal
   * @param spelling - A token as typed, dashes included.
   * @param dest - The destination that token would write, so that `--dryRun` and
   *   `--dry_run` are the option `--dry-run` was rather than a way round it.
   * @returns Whether it was one.
   */
  disabled(spelling: string, dest?: string): boolean {
    return this.#disabled.has(spelling) || (dest !== undefined && this.#disabledDests.has(dest));
  }

  find(name?: string): InternalOption | undefined {
    // eslint-disable-next-line const-comparisons
    const key = name ? this.#chars[name] || this.#lookup[name] : undefined;
    return key ? super.get(key) : undefined;
  }

  get(name: string): InternalOption | undefined {
    const key = this.#lookup[name];
    return key ? super.get(key) : undefined;
  }
}
