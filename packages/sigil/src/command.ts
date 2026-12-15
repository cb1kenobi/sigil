import type { Argument, Command, CommandDeclaration, OptionDeclarations } from './types.js';

/**
 * `T`, read by no inference. It is `NoInfer<T>` written out: the built-in is TypeScript
 * 5.4, and the declarations this file emits are read by the TypeScript of an app, where
 * `@ttylabs/cli`'s peer range starts at 5.0. For a type that is not generic it is the
 * type itself, so `typeof held` shows no wrapper (SIG-1151).
 */
type Uninferred<T> = [T][T extends unknown ? 0 : never];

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
 * The parameter is intersected with `{ options?: OptionDeclarations }` so that a
 * `transform` written without annotations has a contextual type: the arrow is
 * context-sensitive, `O` is inferred without it, and the type it would otherwise be
 * given is that inferred `O`'s own member, which has no signature (SIG-1136). The
 * intersection adds a second contextual type and no inference site `O` was not
 * already read from.
 *
 * The return type is `Uninferred` for a different reason (SIG-1151). A call under
 * `Schema.commands` has `AnyCommand` as its contextual return type, TypeScript reads
 * that as an inference site, and a parameter nothing else constrains -- `A` in a
 * command with no `args` -- took `any` from it, which widens the whole `argv`.
 * `Command.args` takes the wide list beside `A` so that an `args` entry holding an
 * unannotated `transform` has a contextual type before `A` has a candidate.
 *
 * The parameter is `CommandDeclaration` with `args` spelled as that union, not `Command`,
 * whose `args` is a conditional on `A`: TypeScript 5.0 reads a `const` type parameter through
 * a union and not through a conditional, and inferred `string[]` for `A` (SIG-1155).
 *
 * That union is `any` when `A` is `any`, and `any` is a contextual type for nothing, so
 * `command<X, any>({ args: [{ transform: (v) => v }] })` was TS7006 (SIG-1170). A conditional
 * on the one inference signature would type it and would also hide `A` from 5.0, which is
 * the regression SIG-1155 exists to prevent. The first overload is that conditional as its
 * *whole parameter*: taken only when `A` is `any`, where `args` is the wide list and the
 * arrow gets `Transformer`. Every other call fails it and falls through to the second
 * overload, which is the union above and is last so a type-position reference still sees it.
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
>(
  decl: 0 extends 1 & A
    ? CommandDeclaration<O, A, readonly (string | Argument)[]> & { options?: OptionDeclarations }
    : never
): Command<Uninferred<O>, Uninferred<A>>;
export function command<
  const O extends OptionDeclarations = {},
  const A extends readonly (string | Argument)[] = [],
>(
  decl: CommandDeclaration<O, A, A | readonly (string | Argument)[]> & {
    options?: OptionDeclarations;
  }
): Command<Uninferred<O>, Uninferred<A>>;
export function command<
  const O extends OptionDeclarations = {},
  const A extends readonly (string | Argument)[] = [],
>(
  decl: CommandDeclaration<O, A, A | readonly (string | Argument)[]> & {
    options?: OptionDeclarations;
  }
): Command<Uninferred<O>, Uninferred<A>> {
  return decl as Command<Uninferred<O>, Uninferred<A>>;
}
