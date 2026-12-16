import type { CommandDeclaration } from './command-declaration.js';
import type { ArgInput } from './infer.js';
import type { Argument, Command, OptionDeclarations } from './types.js';

/**
 * `T`, read by no inference. It is `NoInfer<T>` written out: the built-in is TypeScript
 * 5.4, which is where `@ttylabs/cli`'s peer range starts since SIG-1154, so it could now be
 * the built-in; the declarations this file emits are read by the TypeScript of an app, and
 * moving them is a change nothing asked for. For a type that is not generic it is the
 * type itself, so `typeof held` shows no wrapper (SIG-1151).
 */
type Uninferred<T> = [T][T extends unknown ? 0 : never];

/**
 * An `Argument` that gives its `transform` no type, so the entry that is still being
 * checked against the declaration the arguments are inferred from adds no signature of
 * its own to the one the typed constituent gives (SIG-1154). `undefined` has none.
 */
export type ArgumentUntyped = Argument & { transform?: undefined };

/**
 * The `args` of the constituent that types a `transform` (SIG-1154): each entry is the wide
 * `Argument` with the value its own `name` and `multiple` say `transform` is handed, which
 * is `ArgInput`. `N` and `M` are tuples of the names and of the `multiple` flags, each read
 * off the arguments by a mapped type of its own, because a mapped type is the one place
 * TypeScript reads a literal out of an entry that holds an unannotated `transform`: the
 * entry as a whole is not inferable while the arrow is untyped, and one property of it is.
 * Where it does not -- TypeScript 5.0, below the peer range, hands back `readonly string[]` -- an
 * entry's name is `string` and the value is `string | string[]`, which is what no call that can
 * read the names is handed either.
 */
export type ArgumentsOf<N extends readonly unknown[], M extends readonly unknown[]> =
  | {
      [I in keyof N]:
        | string
        | (Argument<ArgInput<N[I], I extends keyof M ? M[I] : unknown>> & { name: N[I] });
    }
  | {
      [I in keyof M]: string | (ArgumentUntyped & { multiple?: M[I] });
    };

/**
 * Declares a command, deriving what `run()` sees in `argv` from what the command
 * declared.
 *
 * At runtime this hands back exactly what it was handed, the same way `options()`
 * does. It is a call rather than a plain object because of where TypeScript infers:
 * a nested object literal is checked against the declared type of the property it
 * sits on, and checking does not re-infer that type's parameters. So a command
 * written as a bare literal inside `commands` gets the wide `argv` -- the one it has
 * always had -- and a command written through here gets the narrow one. Only a
 * generic *call* infers.
 *
 * ```js
 * await main({
 *   schema: {
 *     options: { '-v, --verbose': 'Say more' },
 *     commands: {
 *       build: command({
 *         options: { '--target [name]': { choices: ['node', 'browser'] } },
 *         args: ['<entry>', '[extras...]'],
 *         run({ argv }) {
 *           argv.entry;    // string
 *           argv.extras;   // string[] | undefined
 *           argv.target;   // 'node' | 'browser' | undefined
 *           argv.verbose;  // unknown -- the schema declares it, not this command
 *         },
 *       }),
 *     },
 *   },
 * });
 * ```
 *
 * What a command declares is typed; everything else in `argv` is `unknown`. The
 * options a command inherits from the commands above it resolve at runtime and are
 * not inferred, because nothing at this call knows where in the tree the command
 * will be mounted -- see `InferArgv`.
 *
 * Wrapping is optional and per command. One that does not need its `argv` typed --
 * because it has no `run`, or because it is loaded from a module, which inference
 * cannot see into at all -- can stay a plain object.
 *
 * An unannotated `transform` is context-sensitive, so `O` is inferred without it
 * and the type it would otherwise be given is that inferred `O`'s own member,
 * which has no signature (SIG-1136). The second constituent intersects
 * `{ options?: OptionDeclarations }`, which is that contextual type, and `O` is
 * not inferred from it. Intersecting the constituent `O` is inferred from is what
 * TypeScript 5.0 through 5.2 lose a `const` type parameter to: `choices` inferred
 * `string` and the map was not `readonly`, where 5.3 and later keep the literal
 * union (SIG-1168). One constituent that spells `options` as a naked `O` keeps
 * the literal. The intersection stays on the other, because spelling that one as
 * the wide map alone made any options object satisfy an explicit `command<O>`.
 * When `O` is `any` the first constituent is `any`, so the second is never
 * consulted. The union is intersected with `{ options?: OptionDeclarations }`
 * in that case and with `unknown` otherwise, so an explicit `command<any>`
 * still checks `options` against the wide map. That guard sits outside the
 * constituent `O` is read from.
 *
 * The return type is `Uninferred` for a different reason (SIG-1151). A call under
 * `Schema.commands` has `AnyCommand` as its contextual return type, TypeScript reads
 * that as an inference site, and a parameter nothing else constrains -- `A` in a
 * command with no `args` -- took `any` from it, which widens the whole `argv`.
 * It wraps the whole result, not `O` and `A` inside it: a branch that intersects
 * `Command` with `Command<Uninferred<O>, A>` is not assignable to `Command<O, A>`,
 * which is what a generic wrapper writes for its return type (SIG-1171).
 * `Command.args` takes the wide list beside `A` so that an `args` entry holding an
 * unannotated `transform` has a contextual type before `A` has a candidate.
 *
 * The parameter is `CommandDeclaration` with `args` spelled as that union, not `Command`,
 * whose `args` is a conditional on `A`: TypeScript 5.0 reads a `const` type parameter through
 * a union and not through a conditional, and inferred `string[]` for `A` (SIG-1155).
 * `options` is the same story one version wider. The conditional `Command` computes is
 * what 5.0 cannot see through, and an intersection on the constituent `O` is read from
 * is what 5.0 through 5.2 lose the literals to, so that constituent spells `options` as
 * `O` itself. The intersection on the other constituent does not reach that inference
 * (SIG-1168).
 *
 * That union is `any` when `A` is `any`, and `any` is a contextual type for nothing, so
 * `command<X, any>({ args: [{ transform: (v) => v }] })` was TS7006 (SIG-1170). The
 * parameter is a union of two declarations. The first spells `args` as the union above
 * and `options` as `O`. The second spells `args` as the wide list alone and intersects
 * `{ options?: OptionDeclarations }`, so when the first constituent has collapsed to
 * `any` the arrow is still checked against `Transformer`. `any` absorbs `any | wide`
 * and it absorbs an intersection; it does not absorb a union of two object types.
 * A conditional on the one signature would type the arrow and would hide `A` from 5.0,
 * which is the regression SIG-1155 exists to prevent. An overload types it too, and on
 * TypeScript 5 a call that fails both is reported on `command`, with `never` in the
 * message, and a `command` passed as a value is no longer instantiated per call.
 *
 * `N` and `M` exist for one thing, the type of an argument `transform`'s value (SIG-1154):
 * the names and the `multiple` flags of `args`, read by a mapped tuple each in the constituent
 * that carries `ArgumentsOf`. Nothing returns them, and an explicit type argument list stops them
 * being inferred, so the value is `string | string[]` there, as it is for a bare `Schema.commands`
 * literal. The other constituent spells the wide list with
 * `ArgumentUntyped`, which has no signature to add: two constituents that each gave one would
 * leave the arrow no contextual signature at all. An option's value is typed by its key, which is
 * `OptionDeclarations`' own pattern and needs nothing here.
 *
 * A call that declares neither options nor args leaves `O` and `A` at `{}` and `[]`.
 * `Command` is invariant in `A`, so `Command<{}, []>` and the wide `Command` are not
 * assignable to each other (SIG-1171). Nothing was declared, so `argv` is already the
 * wide record, and the result is `Command & Command<O, A>`: assignable to both of
 * those slots and, property by property, to any `Command<{}, A>`. A slot whose options
 * require a key still refuses it. A call that declared options or args stays
 * `Command<O, A>`. Widening that one is what made `argv` wide under `Schema.commands`
 * (SIG-1151). `any` is not an empty object and not an empty list, so an explicit `any`
 * stays as inferred.
 *
 * @param decl - The command declaration.
 * @returns The same object.
 */
export function command<
  // the defaults are what an absent property contributes: nothing. Without them a
  // parameter with no inference candidate falls back to its constraint, which is
  // the wide type, and one wide part makes the whole `argv` wide again.
  const O extends OptionDeclarations = {},
  const A extends readonly (string | Argument)[] = [],
  // what each entry of `args` called itself and whether it said `multiple`, read for the type
  // of a `transform`'s value and for nothing else (SIG-1154). Wide until they are read.
  const N extends readonly unknown[] = readonly unknown[],
  const M extends readonly unknown[] = readonly unknown[],
>(
  // `options` on the first constituent is a naked `O`: not the conditional, and not
  // intersected with the wide map. 5.0 reads a `const` type parameter through a naked
  // `O` and not through the conditional, and 5.0 through 5.2 lose it when this
  // constituent is the one intersected (SIG-1155, SIG-1168).
  decl: (
    | CommandDeclaration<O, A, A | readonly (string | ArgumentUntyped)[], O>
    // The wide args list, so an unannotated argument `transform` is still checked
    // against `Transformer` when `A` is `any` (SIG-1170). `options` is this
    // declaration's own, intersected with the wide map: that types an unannotated
    // option `transform` (SIG-1136) and keeps an explicit `command<O>` checking
    // `options` against `O`. The wide map alone accepts any declaration. On
    // TypeScript 5.1, `command<any>` and `command<any, any>` lose an unannotated
    // option `transform`, arrow or method. That version unions the property,
    // `any | OptionDeclarations` is `any`, and both forms were typed before this
    // change. Typing them again puts a conditional where `O` is inferred from, and
    // 5.0 through 5.2 infer `string` for `choices`.
    | (CommandDeclaration<O, A, ArgumentsOf<N, M>> & {
        options?: OptionDeclarations;
      })
  ) &
    // `any` absorbs the first constituent, so this guard is what checks `options`
    // for an explicit `command<any>`. It is `unknown` unless `O` is `any`, and it
    // sits outside the constituent `O` is read from (SIG-1168).
    (0 extends 1 & O ? { options?: OptionDeclarations } : unknown)
): Uninferred<EmptyAsCommand<O, A>> {
  return decl as Uninferred<EmptyAsCommand<O, A>>;
}

/**
 * `Command & Command<O, A>` when the declaration has neither options nor args, and
 * `Command<O, A>` otherwise (SIG-1171).
 *
 * `Command<{}, []>` is not assignable to the wide `Command`, and the wide `Command`
 * is not assignable to `Command<{}, []>`: `A` is invariant, so each list fails the
 * other direction. The intersection is assignable to both, and to any `Command<{}, A>`.
 * An intersection is related property by property: `args` comes from the wide member,
 * which already holds every list, and `run` from whichever member fits. The bare
 * handler's `argv` is the wide record, and a function parameter is contravariant, so
 * that handler accepts the narrower `argv` the slot passes. The wide `Command` is still
 * not assignable to `Command<{}, readonly ['<a>']>`, and a command that declared an
 * argument is still not assignable to `Command`. A slot whose options require a key
 * refuses the intersection, because `{}` does not extend an object with a required key.
 *
 * The same relation is what an array literal reduces by. A bare call beside a call that
 * declared `<a>` is assignable to that element's type, so the array is
 * `Command<{}, readonly ['<a>']>[]` and its first element's `run` is typed as taking
 * `argv.a: string`. The function still accepts any `argv`.
 *
 * A bare `Command` in that branch is not enough on its own. While `O` or `A` is still
 * a type parameter the conditional stays deferred, both branches are checked, and
 * `Command` is not assignable to the `Command<O, A>` a wrapper names as its return
 * type. The intersection is.
 *
 * `{}` extends an options object only when that object requires no keys, and `keyof`
 * of that object is `never` only when it declares none. A union of two different
 * option objects also has `keyof` `never` -- the keys are an intersection -- and `{}`
 * does not extend the union, which is what keeps the check from widening it. `any`
 * is answered first: `any extends readonly []` is both branches, and collapsing it
 * would turn an explicit `any` into the intersection. The tuple around `A` stops a
 * union of lists distributing.
 */
type EmptyAsCommand<
  O extends OptionDeclarations,
  A extends readonly (string | Argument)[],
> = 0 extends 1 & O
  ? Command<O, A>
  : 0 extends 1 & A
    ? Command<O, A>
    : {} extends O
      ? [keyof O] extends [never]
        ? [A] extends [readonly []]
          ? Command & Command<O, A>
          : Command<O, A>
        : Command<O, A>
      : Command<O, A>;
