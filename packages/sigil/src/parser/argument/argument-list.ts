import type { Argument, InternalArgument } from '../../types.js';
import { assertOwnCopy } from '../../util/foreign-internal.js';
import { initArg } from './init-arg.js';
import { admitted, normalizeArgs } from './init-args.js';

/**
 * What a hook may push onto a command's arguments: a name string such as
 * `'[entry]'`, a declaration, or an argument that is already built.
 */
export type ArgumentLike = string | Argument | InternalArgument;

/**
 * The list of arguments a command's parser reads, which is the list a hook is
 * handed as `args`.
 *
 * It is an array, because everything that reads it reads an array, with exactly
 * one method changed: `push()` takes a declaration the way
 * `OptionRegistry.add()` and `CommandRegistry.add()` do, so a hook adds an
 * argument with `args.push('[entry]')` and never has to build it -- `initArg()`
 * is not exported, and a hook that had to call it could not be written. The
 * argument is built and held to the two rules that are about the list, a
 * variadic one last and an optional one before a required one required, and it
 * is all done **before** anything is written: a refused push leaves the list
 * exactly as it was.
 *
 * Nothing else is changed. `unshift()`, `splice()` and an assignment by index
 * are an array's and take what an array takes, which is an argument that is
 * already built; a hook that wants one of those builds nothing and replaces the
 * entry, as it always could. A plain `Array` method on this list answers with a
 * plain `Array`, since `Symbol.species` says so.
 */
export class ArgumentList extends Array<InternalArgument> {
  static override get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  readonly #where: string;

  /**
   * @param where - What the list belongs to, for the message of a refusal.
   */
  constructor(where: string) {
    super();
    this.#where = where;
  }

  override push(...items: ArgumentLike[]): number {
    // an argument another copy built is not ours to read, and would be rebuilt from its
    // declaration without a word, which is the case options and commands refuse
    for (const item of items) {
      if (item !== null && typeof item === 'object') {
        assertOwnCopy(item, 'argument', item.name);
      }
    }
    const built = items.map((item) => initArg(item)).filter((arg) => admitted(arg, this.#where));
    normalizeArgs([...this, ...built], this.#where);
    return super.push(...built);
  }
}
