import { a as FeatureName, n as FeatureDecider, r as FeatureDeclaration, t as FeatureConfig } from "./types-21cb3bdd.mjs";
import { i as Locales } from "./index-abf271b4.mjs";
import { d as UpdateChecker, n as UpdateCheckOptions } from "./index-b5876553.mjs";
/**
 * `initOption()` and `initArg()`, written again in the type system.
 *
 * That is the cost of this file and there is no way around it: the only way to
 * know that `'--port <n>'` with `type: 'int'` produces a non-optional `port:
 * number` is to read the format string the way the parser reads it. So the rules
 * here move when those functions move, and `test/infer.test.ts` pins every pair
 * where the two could drift apart -- which is most of them.
 *
 * Nothing here exists at runtime. It is all erased, and the parser neither reads
 * nor is affected by any of it. Nothing here imports anything either: the rules
 * read the shape of a declaration rather than its declared type, so `types.ts` can
 * import this without a cycle.
 *
 * What this deliberately does not do is decide whether a schema is *valid*. A
 * variadic argument that is not last, `type: 'count'` on an option that takes a
 * value, and a format the parser rejects outright such as `'---triple'` are all
 * things it throws on, and the types describe them as though they had worked --
 * `'---triple'` even produces a key. Validity is the parser's to report, with a
 * message that says what to do; a type error here would say less and say it worse,
 * and the code never runs either way.
 */
/** What separates the parts of a format string. */
type Delimiter = " " | "," | "|" | "=";
/** What starts a hint, and therefore ends a name. */
type HintOpen = "<" | "[";
/** The characters up to the first delimiter or hint. */
type Word<S extends string, Acc extends string = ""> = S extends `${infer C}${infer Rest}` ? C extends Delimiter | HintOpen | ">" | "]" ? Acc : Word<Rest, `${Acc}${C}`> : Acc;
/**
 * The first part of a format string and what follows it, with leading delimiters
 * skipped. `undefined` once there is nothing left.
 *
 * The parts have to be walked in order rather than searched, because position is
 * what decides which one names the option: `initOption()` takes the first part
 * that is a long name or a bare word, so `'verbose, --all'` is named `verbose`
 * while `'--all, verbose'` is named `all`.
 */
type NextPart<S extends string, Acc extends string = ""> = S extends `${infer C}${infer Rest}` ? C extends Delimiter ? Acc extends "" ? NextPart<Rest> : [Acc, Rest] : NextPart<Rest, `${Acc}${C}`> : Acc extends "" ? undefined : [Acc, ""];
/** The first part that names the option: a long name, or a bare word. */
type NamingPart<S extends string> = NextPart<S> extends [infer Part extends string, infer Rest extends string] ? Part extends `--${infer Long}` ? Word<Long> : Part extends `-${string}` ? NamingPart<Rest> : Part extends `${HintOpen}${string}` ? NamingPart<Rest> : Word<Part> : never;
/** The first short name, which names the option only when nothing else did. */
type ShortPart<S extends string> = NextPart<S> extends [infer Part extends string, infer Rest extends string] ? Part extends `--${string}` ? ShortPart<Rest> : Part extends `-${infer Short}` ? Word<Short> : ShortPart<Rest> : never;
type OptionName<S extends string> = [NamingPart<S>] extends [never] ? ShortPart<S> : NamingPart<S>;
/** Whether the format itself carries a hint, and which kind. */
type FormatHint<S extends string> = S extends `${string}<${string}>` ? "required" : S extends `${string}[${string}]` ? "optional" : "none";
/**
 * Whether the option is a flag: its format carries no hint.
 *
 * The format is the only place an option says it takes a value (SIG-1154).
 * `initOption()` refuses `choices`, `hint` and `complete` on an option whose format has no
 * `<value>` or `[value]`, so a declaration cannot make a flag valued, and nothing here has
 * to read the declaration for it: `'--mode': { choices: [...] }` is an error rather than
 * an option, which it used to be, and the most easily missed one.
 */
type IsFlag<K extends string, D> = FormatHint<FormatOf<K, D>> extends "none" ? true : false;
/**
 * `no-color` gives `color`: a negated flag shares its twin's destination.
 *
 * Only a flag is negated, and only when `negate` was not turned off -- the same
 * pair of conditions `initOption()` applies, so `'--no-cheese [type]'` lands on
 * `noCheese` rather than on `cheese`.
 */
type Negated<K extends string, D> = IsFlag<K, D> extends true ? D extends {
  negate: false;
} ? NameOf<K, D> : NameOf<K, D> extends `no-${infer Rest}` ? Rest : NameOf<K, D> : NameOf<K, D>;
/** What `camelCase()` splits on: `-`, `_`, and a space, in runs. */
type Separator = "-" | "_" | " ";
type StripSeparators<S extends string> = S extends `${Separator}${infer Rest}` ? StripSeparators<Rest> : S;
/** What `camelCase()` does, which is what the destination is named after. */
type CamelCase<S extends string> = S extends `${infer Head}${Separator}${infer Tail}` ? `${Head}${CamelCase<Capitalize<StripSeparators<Tail>>>}` : S;
/**
 * The format string a declaration is read from.
 *
 * A declared `format` wins over the key it was written under, because that is what
 * `initCommand()` hands `initOption()`: the key only fills in for a missing one.
 */
type FormatOf<K extends string, D> = D extends {
  format: infer F extends string;
} ? F : K;
/**
 * The option's name. A declared `name` wins, because `initOption()` only fills one
 * in from the format when there is none.
 */
type NameOf<K extends string, D> = D extends {
  name: infer N extends string;
} ? N : OptionName<FormatOf<K, D>>;
/** The key on `argv` that one declaration's value lands on. */
type OptionDest<K extends string, D = unknown> = CamelCase<Negated<K, D>>;
/** What each data type coerces to. `auto` and `json` are anything. */
type FromDataType<T> = T extends "bool" | "yesno" ? boolean : T extends "count" | "int" | "number" ? number : T extends "date" ? Date : T extends "json" | "auto" ? unknown : string;
/**
 * One option's value, before `multiple` collects it.
 *
 * `choices` comes first because it is the narrowest thing available: a declared
 * list of values is a literal union, which is more useful than the type those
 * values happen to have. An empty list gives `never`, which is what it means --
 * the parser rejects every value against it -- rather than something it would
 * accept. Then the declared type, and then the format, where a flag is a boolean
 * and anything valued is a string, since `string` rather than `auto` is this
 * library's default.
 */
type OptionValue<K extends string, D> = D extends {
  choices: readonly unknown[];
} ? D["choices"][number] : D extends {
  type: infer T;
} ? FromDataType<T> : IsFlag<K, D> extends true ? boolean : string;
/**
 * `multiple` collects repeated uses into an array -- except on a counter, which
 * counts them instead, so a counter is a `number`.
 *
 * Declaring both is refused by `initOption()`, and the answer here is still
 * `number`: validity is the parser's to report, and the types describe an invalid
 * declaration as though it had worked.
 */
type Collected<K extends string, D> = D extends {
  type: "count";
} ? number : D extends {
  multiple: true;
} ? OptionValue<K, D>[] : OptionValue<K, D>;
/** Whether a declaration has a default worth falling back to. */
type HasDefault<D> = D extends {
  default: infer V;
} ? (undefined extends V ? false : true) : false;
/**
 * Whether the declaration says the key is there whatever argv did.
 *
 * A default comes first, because one fills the destination whatever else was said
 * -- including `required: false`, which stops the parse from demanding the option
 * without stopping the fallback from filling it. `undefined` is not a default:
 * `applyFallback()` skips it, exactly as if none had been declared.
 *
 * Then `required` written out, in both directions, since writing it overrides the
 * `<>` that would otherwise have implied it.
 */
type Definite<K extends string, D> = HasDefault<D> extends true ? true : D extends {
  required: true;
} ? true : D extends {
  required: false;
} ? false : FormatHint<FormatOf<K, D>> extends "required" ? true : false;
type ArgSpelling<A> = A extends string ? A : A extends {
  name: infer N;
} ? N : never;
/** `files...` gives `files`: the dots say variadic, they are not part of a name. */
type StripVariadic<S extends string> = S extends `${infer N}...` ? N : S;
type ArgName<S extends string> = StripVariadic<S extends `<${infer N}>${string}` ? Word<N> : S extends `[${infer N}]${string}` ? Word<N> : Word<S>>;
/** Every spelling of variadic, and `multiple` written out. */
type ArgVariadic<S extends string, D> = S extends `${string}...${string}` ? true : D extends {
  multiple: true;
} ? true : false;
/** Only brackets decide it, or `required` written out. A bare name is optional. */
type ArgRequired<S extends string, D> = S extends `<${string}` ? true : D extends {
  required: true;
} ? true : false;
type ArgScalar<D> = D extends {
  choices: readonly unknown[];
} ? D["choices"][number] : D extends {
  type: infer T;
} ? FromDataType<T> : string;
type ArgValue<S extends string, D> = ArgVariadic<S, D> extends true ? ArgScalar<D>[] : ArgScalar<D>;
/**
 * What an argument's `transform` is handed: the value argv wrote, before type coercion
 * (SIG-1154). A string, or the whole array of strings for a variadic argument -- the dots
 * in its name, or `multiple` written out, which is the rule `ArgVariadic` reads for the
 * type of the destination. `choices` and `type` do not enter into it: a transform runs before
 * either is applied.
 *
 * `N` is the declared name and `M` the declared `multiple`, each read off the one entry by
 * `command()` (an absent `multiple` is `unknown`). A name that widened to `string` is
 * `string | string[]`: nothing says whether it has dots, so it is both, which is what a
 * transform on an argument that no call infers is handed too. A `multiple` that is `boolean`
 * distributes, and is `string | string[]` for the same reason.
 */
type ArgInput<N, M = unknown> = N extends string ? string extends N ? string | string[] : N extends `${string}...${string}` ? string[] : unknown extends M ? string : M extends true ? string[] : M extends false | undefined ? string : string | string[] : string | string[];
/**
 * Whether a declaration came through as the wide type rather than a literal one.
 *
 * Everything here reads literal types, and a declaration that was never narrowed
 * -- a command typed as `Command` with no parameters, one held as `AnyCommand`, or
 * one read off a module at runtime -- has nothing to read. Those get
 * `Record<string, unknown>`, which is what `argv` has always been.
 *
 * `any` is checked first and counts as wide. It arrives through `AnyCommand`, and
 * left alone it satisfies every pattern below at once: it matches the tuple walk,
 * which then recurses on `any` forever.
 */
type IsAny<T> = 0 extends 1 & T ? true : false;
/**
 * Whether a set of options is the wide type: one with an index signature, which is
 * what `Record<string, ...>` is and a literal declaration is not.
 *
 * `keyof` a literal is the format strings it declared; `keyof` the wide type is
 * `string`. Nothing narrower than `string` has `string` assignable to it, so this
 * is exact, and it answers correctly for `{}` too, whose `keyof` is `never`.
 */
type IsWideOptions<O> = IsAny<O> extends true ? true : string extends keyof O ? true : false;
/**
 * Whether a list is of unknown length, which is what an array type is and a tuple
 * is not. A tuple's `length` is a literal, and nothing but `number` has `number`
 * assignable to it.
 */
type IsWideList<A> = IsAny<A> extends true ? true : A extends readonly unknown[] ? number extends A["length"] ? true : false : true;
/** Every destination a set of options lands values on. */
type Dests<O> = { [K in keyof O]-?: OptionDest<K & string, O[K]>; }[keyof O];
/**
 * Everything that lands on one destination, as a union.
 *
 * Two formats can share one: an option and its negated twin do by design, and the
 * destination then holds either of their values.
 */
type ValueFor<O, D> = { [K in keyof O]-?: OptionDest<K & string, O[K]> extends D ? Collected<K & string, O[K]> : never; }[keyof O];
/** Whether anything landing on a destination says it is always there. */
type AnyDefinite<O, D> = true extends { [K in keyof O]-?: OptionDest<K & string, O[K]> extends D ? Definite<K & string, O[K]> : never; }[keyof O] ? true : false;
/** Whether everything landing on a destination is a flag. */
type AllFlags<O, D> = false extends { [K in keyof O]-?: OptionDest<K & string, O[K]> extends D ? IsFlag<K & string, O[K]> : never; }[keyof O] ? false : true;
/**
 * Whether a destination always holds something.
 *
 * Either the declaration said so, or everything landing there is a flag -- and a
 * flag always has a value, which is why `argv.verbose` needs no guard.
 *
 * "Everything" is what makes a dual option come out right. `'--cheese [type]'`
 * paired with `'--no-cheese'` is one destination carrying a flag and a valued
 * option, and the pair is `undefined` until something sets it: the negated flag's
 * implied default gives way to its valued twin, so the flag rule does not apply --
 * and nothing else claims it either.
 */
type AlwaysSet<O, D> = AnyDefinite<O, D> extends true ? true : AllFlags<O, D> extends true ? true : false;
type OptionsArgv<O> = IsWideOptions<O> extends true ? Record<string, unknown> : { [D in Dests<O> as AlwaysSet<O, D> extends true ? D : never]: ValueFor<O, D>; } & { [D in Dests<O> as AlwaysSet<O, D> extends true ? never : D]?: ValueFor<O, D>; };
/**
 * Walked head by head rather than mapped over `keyof`, because `keyof` a tuple
 * carries `length`, `map`, and the rest of the array surface along with the
 * indices, and each of those would come out as a key of its own.
 *
 * An optional argument before a required one is promoted to required, since there
 * is no way to skip it -- so whether one is required depends on what comes after
 * it, which is why the tail is asked.
 */
type ArgsArgv<A> = IsWideList<A> extends true ? Record<string, unknown> : A extends readonly [infer Head, ...infer Tail] ? OneArg<Head, AnyArgRequired<Tail>> & ArgsArgv<Tail> : {};
type AnyArgRequired<A> = A extends readonly [infer Head, ...infer Tail] ? ArgRequired<ArgSpelling<Head> & string, Head> extends true ? true : AnyArgRequired<Tail> : false;
type OneArg<D, Promoted extends boolean> = ArgSpelling<D> extends (infer S) ? S extends string ? ArgAlways<S, D, Promoted> extends true ? { [K in CamelCase<ArgName<S>>]: ArgValue<S, D>; } : { [K in CamelCase<ArgName<S>>]?: ArgValue<S, D>; } : {} : {};
/**
 * Whether an argument's key always holds something: it was required, something
 * after it was and it was promoted, or it has a default `processArgs()` fills in.
 */
type ArgAlways<S extends string, D, Promoted extends boolean> = ArgRequired<S, D> extends true ? true : HasDefault<D> extends true ? true : Promoted;
/**
 * Joins two sets of keys, merging rather than intersecting the ones they share.
 *
 * Intersecting is what an `&` does, and for a shared key it produces the
 * intersection of the two value types -- which for a `boolean` and a `string` is
 * `never`, a key nothing can be assigned to. Two sources can land on one
 * destination: an option and a positional argument of the same name both write to
 * it, and the value is whichever of them wrote last.
 *
 * A shared key holds the union, and is always there if either source always fills
 * it, because either filling it is enough.
 */
type Merge<A, B> = { [K in Extract<keyof A, AlwaysKeys<A>> | Extract<keyof B, AlwaysKeys<B>>]: Lookup<A, K> | Lookup<B, K>; } & { [K in Exclude<keyof A | keyof B, AlwaysKeys<A> | AlwaysKeys<B>>]?: Lookup<A, K> | Lookup<B, K>; };
/** The keys of an object that are not optional. */
type AlwaysKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K; }[keyof T];
/** One key's value, or nothing when the object does not have it. */
type Lookup<T, K> = K extends keyof T ? Exclude<T[K], undefined> : never;
/**
 * Collapses an intersection into one object, so that hovering `argv` shows the
 * keys rather than types joined by `&`.
 */
type Flatten<T> = { [K in keyof T]: T[K]; } & {};
/**
 * What `state.argv` holds for a command: its own options, its arguments, and
 * `unknown` for anything else.
 *
 * The index signature is the honest half of the answer. Options resolve across the
 * whole context chain, so `argv` also holds whatever the commands above this one
 * declared -- and inference cannot see them, because a command is typed at its own
 * `command()` call and nothing at that call knows where in the tree it will be
 * mounted. Saying nothing about those keys would make reading an ancestor's
 * `--verbose` an error about a value that is genuinely there, which is worse than
 * saying `unknown`.
 *
 * It is an intersection rather than a merge on purpose: a merge would spread the
 * index signature over the declared keys and make all of them `unknown` too. Here
 * what this command declared keeps its type and everything else is `unknown`.
 *
 * Either of the two parts being the wide type contributes `Record<string, unknown>`
 * of its own, which is the same answer for the same reason: nothing narrowed, so
 * nothing is known.
 */
type InferArgv<O, A> = Flatten<Merge<OptionsArgv<O>, ArgsArgv<A>>> & Record<string, unknown>;
/**
 * Everything a `Command` declares, with the types of `args` and `options` handed in rather
 * than computed from `A` and `O`. It exists for `command()`, whose parameter is this with
 * `A | readonly (string | Argument)[]` for `Args` and with `O` for `Options` on the
 * constituent `O` is inferred from. TypeScript 5.0 does not read a `const` type parameter
 * through the conditional `Command` computes for either, so `args` inferred `string[]`
 * (SIG-1155) and, on 5.0 through 5.2, intersecting that constituent with the wide options
 * map inferred `choices` as `string` (SIG-1168). The other constituent keeps the
 * intersection, which does not reach that inference. `command()` also intersects
 * the whole union with the wide map when `O` is `any`, because that first
 * constituent is then `any` and the other is never consulted. Not for an app to name;
 * `Command` is the type.
 */
interface CommandDeclaration<O extends OptionDeclarations = OptionDeclarations, A extends readonly (string | Argument)[] = readonly (string | Argument)[], Args = readonly (string | Argument)[], Options = 0 extends 1 & O ? OptionDeclarations : O> {
  [key: string]: unknown;
  alias?: string | string[];
  args?: Args;
  /**
   * This command's subcommands, in every shape `Schema.commands` takes -- a
   * path, a list, or a map -- because a command's subcommands are declared the
   * same way the schema's are and the runtime has always read all of them here.
   *
   * It was `Record<string, AnyCommand>`, which refused the two spellings
   * `docs/parser.md` documents: `commands: './sub'` for a directory of them,
   * and a path as a value, `commands: { db: './db' }`. Both work, so what the
   * narrow type bought was a type error on correct code -- and only on a
   * *nested* command, since the schema's own field was always wide, which is
   * why nothing in this repository had hit it.
   */
  commands?: string | (string | AnyCommand)[] | Record<string, string | AnyCommand>;
  default?: boolean;
  /**
   * Whether running it may destroy something: delete or overwrite data, rather
   * than only add to it (SIG-718). An annotation for whoever decides whether to
   * run the command -- an agent, a person approving an agent -- and not a check:
   * the parser enforces nothing. It reaches the command surface, the JSON Schema
   * document as MCP's `destructiveHint`, and the markdown reference. Left out,
   * nothing is said either way. Contradicts `readOnly: true`, so declaring both
   * throws.
   */
  destructive?: boolean;
  /** What the command is for, as help prints it. See {@link DescThunk}. */
  desc?: string | DescThunk;
  /**
   * The feature this command belongs to. With the feature off the command does not exist:
   * it is an unknown command, and nothing an end user can reach lists it. A gated parent
   * gates its whole subtree. For a command in a routed directory, write it in the
   * directory's `commands.json` or on a hand-declared placeholder, because the parent
   * lists routed commands by name before their modules load. See {@link Schema.features}.
   */
  feature?: FeatureName;
  examples?: CommandExample | CommandExample[];
  /**
   * Other programs to mount under this command, each one a subcommand under
   * its key. See {@link Schema.extensions}: this is how an extension mounts
   * another, since a mounted schema's own `extensions` is read the same way.
   */
  extensions?: Record<string, ExtensionDeclaration>;
  /**
   * Which output formats this command can present its return value in, which is
   * how it opts into `--format` and the `--json` sugar.
   *
   * `true` is every format the schema provides, a list is those names, and
   * absent is no option at all -- because a command with no data to serialize
   * must not grow one. That is the whole of the per-command rule: the option
   * exists where the command said it does, so on a command that did **not** opt
   * in it is in no registry -- no help row, no reference entry, no completion
   * candidate. Typing it anyway is swallowed by default, because
   * `allowUnknownOptions` is true and an undeclared option produces a value
   * rather than erroring: `mycli dashboard --format json` exits 0 and serializes
   * nothing. `Unknown option "--format"` is the answer for an app that turned
   * that setting off.
   *
   * An ancestor's declaration resolves for its subcommands the way any option
   * does, and the **nearest** one governs -- so `false` is how a subcommand
   * opts out of one: a `dashboard` under a `db` that declares `format: true`
   * presents none, and a format asked for there is refused rather than run and
   * then complained about. Absence is the other answer and is not the same one:
   * it inherits. Where no ancestor declared anything the two are
   * indistinguishable, which is why absence is the one to write unless there is
   * an inheritance to decline.
   *
   * What it changes about the command is that none branches on **which** format
   * was asked for, which is the whole of the `if (json) ... else ...`: `run()`
   * returns one value, as it may already, and the serializer presents it. What a
   * command drawing its **own** human form to stdout must still ask is *whether*
   * one was selected, because stdout belongs to the serializer once it was --
   * read `state.format`, or draw to stderr and need no branch at all. Selecting
   * a format implies quiet, so a spinner the command built is already silent.
   *
   * ```js
   * command({
   *   format: true,
   *   run: () => ({ items: ['a', 'b'] }),
   * });
   * ```
   *
   * See `src/parser/format.ts` and `Schema.formats`.
   */
  format?: boolean | string[];
  help?: string | HelpRenderer;
  hidden?: boolean;
  /**
   * Whether running it twice with the same input has no effect beyond running
   * it once, so a caller may retry it (SIG-718). An annotation, like
   * `destructive`, and MCP's `idempotentHint`.
   */
  idempotent?: boolean;
  /**
   * The command's module, as a function that imports it.
   *
   * `path` said the same thing as a file to read, and a bundled app has no
   * file to read: its command modules are chunks a bundler named, reached by a
   * dynamic `import()` the bundler rewrote. So `sigil build` emits
   * `load: () => import('./commands/build.js')` where the unbundled tree had a
   * `path`, and the deferral survives bundling -- which is most of the
   * startup-time argument for having a tree at all.
   *
   * Otherwise it is `path` exactly: the module it resolves to *is* the command,
   * its default export is merged over what the declaration left `undefined`,
   * and it is not called until the command is matched or help describes it.
   * Which is why it cannot be combined with either of the other two answers to
   * "what is this command" -- see the refusal in `initCommand()`.
   */
  load?: CommandLoader;
  hooks?: CommandHooks;
  name?: string;
  options?: Options;
  path?: string;
  /**
   * Claims the rest of argv: every token after this command's name is handed
   * to it untouched, as `state.passthrough`, and the host reads none of them.
   * That is what a command that is a *different program* needs -- `mycli tool
   * --help` is the tool's help rather than the host's, and `mycli tool
   * --verbose` is not an undeclared option on the host.
   *
   * Tokens before the name are still the host's: `mycli --quiet tool --help -x`
   * gives the host `--quiet` and the command `['--help', '-x']`. It is not an
   * implicit `--`: nothing lands in `state._`, and `allowExtraArguments` is not
   * asked. A command that is the `default` of its parent was not named, so
   * nothing follows its name and `state.passthrough` is `[]`.
   *
   * Contradicts `args`, `options`, `commands` and `format` -- there is nothing
   * of the host's left to declare them for -- so declaring one beside it throws.
   * See "A command can claim the rest of argv" in `src/parser/AGENTS.md`.
   */
  passthrough?: boolean;
  /**
   * Whether it changes nothing: no file, no remote state, no setting (SIG-718).
   * The question an agent's permission system asks first, which is why it is
   * worth declaring on every command that can say yes. An annotation, like
   * `destructive`, and MCP's `readOnlyHint`.
   */
  readOnly?: boolean;
  run?: CommandRunHandler<InferArgv<O, A>> | null;
}
/**
 * What a hook may push onto a command's arguments: a name string such as
 * `'[entry]'`, a declaration, or an argument that is already built.
 */
type ArgumentLike = string | Argument | InternalArgument;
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
declare class ArgumentList extends Array<InternalArgument> {
  #private;
  static override get [Symbol.species](): ArrayConstructor;
  /**
   * @param where - What the list belongs to, for the message of a refusal.
   */
  constructor(where: string);
  override push(...items: ArgumentLike[]): number;
}
declare class CommandRegistry extends Map<string, InternalCommand> {
  #private;
  /**
   * Registers a command.
   *
   * A command that is already built is registered at once, and the call returns
   * nothing: that is every caller inside the parser, and it must stay synchronous
   * or a refusal would become a rejection nobody awaits. A **declaration** is built
   * first, which is asynchronous, so the call answers with a promise -- the way
   * `OptionRegistry.add()` does, and the form a hook uses, because `initCommand()`
   * is not exported and a hook could not build one. `await` it: a declaration the
   * hook never awaits is a command that may not be registered when the parse
   * reaches it.
   *
   * A declaration's relative `path` is read from the working directory, as an inline
   * schema's is, since a hook has no file the declaration came from.
   *
   * @param cmd - The command, or its declaration.
   */
  add(cmd: InternalCommand): void;
  add(cmd: AnyCommand): Promise<void>;
  /**
   * Puts a loaded command where its placeholder was.
   *
   * Not `add()`, because `add()` is a registration and a registration is the
   * latest one: every spelling it names is claimed over whoever held it, which
   * is right for a command arriving and wrong for one that was declared long
   * ago and has only now been read. The module *is* the placeholder's
   * declaration, so the loaded command keeps the placeholder's position and
   * every spelling the placeholder won, and a spelling only the module names is
   * settled by declaration order -- it is claimed from a sibling declared
   * before this command and left with one declared after it, which is the
   * answer the registry would have given had the module been read when the
   * schema was built.
   *
   * Nothing here reads the loaded command's `default`: that was settled by the placeholder
   * when it was registered, and a module's own is never read, and nor is the `default` of a
   * command a `subcommandLoaded` hook returns in its place (SIG-1053).
   *
   * A module that renames the command is re-keyed in place, and every spelling
   * that reached the placeholder reaches the renamed command. Renaming onto a
   * sibling's name, or an alias that is one, never gets here: `loadCommand()`
   * refuses it with `assertReachable()` before anything is written back.
   *
   * @param placeholder - The command the registry holds.
   * @param loaded - What `loadCommand()` made of it.
   */
  replace(placeholder: InternalCommand, loaded: InternalCommand): void;
  find(name?: string): InternalCommand | undefined;
  /**
   * The command to run when argv never named one. `undefined` unless exactly
   * one registered command is marked `default`.
   */
  get default(): InternalCommand | undefined;
  /**
   * Refuses a command that would leave a sibling with no spelling: an alias
   * that is a sibling's name, in either order, or a loaded module renaming its
   * command onto one.
   *
   * A later registration wins a shared spelling, which is harmless between two
   * aliases -- the loser is still reachable by its name -- and is a trapdoor
   * when the spelling is a sibling's **name**: `{ ship: {}, other: { alias:
   * 'ship' } }` routes `ship` to `other`, leaves the `ship` command with no
   * spelling at all, and still lists it in help. Asked of both directions,
   * because the alias may arrive before the name or after it and either way
   * one command has lost the one spelling that must always reach it.
   *
   * `add()` asks it of every sibling it registers. `loadCommand()` asks it of
   * a command that has just loaded, before anything writes it back -- a
   * module's own aliases, and a `subcommandLoaded` replacement's, are only
   * known then -- so the answer does not depend on whether, or how, a caller
   * puts the loaded command into this registry afterwards. It asks with the
   * placeholder's name as the slot, so the placeholder is not mistaken for a
   * sibling of the command it became, and `replace()` does not ask again.
   *
   * @param cmd - The command arriving.
   * @param slot - The name of the registered command `cmd` stands in for, which
   *   is its own name unless a loaded module renamed it. That command is the
   *   one being replaced rather than a sibling, so it is not asked about.
   */
  assertReachable(cmd: InternalCommand, slot?: string): void;
}
declare class OptionRegistry extends Map<string, InternalOption> {
  #private;
  add(it: Option | InternalOption): Promise<void>;
  find(name?: string): InternalOption | undefined;
  get(name: string): InternalOption | undefined;
}
type AppOptions = {
  argv?: string[];
  /**
   * Where a feature reads `features.<name>` from, when the user's config is what says: a
   * `Config`, or anything with a synchronous `get()`. Read once, when the run starts. It
   * is a feature's second source, after the environment variable and before
   * `decideFeatures` and the declared `default`. `main()` reads no config of its own.
   */
  config?: FeatureConfig;
  /**
   * Decides features in code: a function handed the declared features that answers
   * `{ name: boolean }` for any subset of them, and may be async. Awaited **once per
   * `main()` call, before argv is walked**, because matching a command depends on the
   * answer. A name it leaves out falls through to the declared `default`. It runs on every
   * invocation `--help` and completion included, so cache what is slow. A throw is the
   * app's error and goes through `errorHandler()` like any crash. It is not called when
   * the environment variable and `config` have settled every declared feature.
   */
  decideFeatures?: FeatureDecider;
  /**
   * Imports a module the app declared, in place of node's own `import()`.
   *
   * Handed the module's `file:` URL: a command's `path`, a module in a routed
   * directory, or a package's entry once its `exports` has been resolved. What
   * it resolves with is read for a `default` the way an imported module is.
   * Every module this call imports goes through it, from the parse, from help
   * and from completion alike, and nothing else does: a nested `main()` uses
   * node's unless it is given one too.
   *
   * A run a user starts never needs it. It is for a test whose runner compiles
   * what node cannot: under vitest, `(url) => import(url)` written in the test
   * file is vite's import, so a command that imports a `.tsx` or `.jsx`
   * component loads, where node's import refuses the component with `Unknown
   * file extension`.
   */
  importModule?: (url: string) => Promise<unknown>;
  /**
   * Values for the command's options and arguments, keyed by destination -- the
   * keys `argv` holds them under -- given as data rather than as tokens
   * (SIG-721).
   *
   * What a tool call carries: an MCP server, or anything else that holds the
   * input as JSON, hands it over here instead of turning it back into argv,
   * which loses what argv cannot say -- a positional value starting with a dash
   * is read as an option. Each value is judged as a typed one is: its
   * declaration's `transform` runs, then the declared type, `choices` and the
   * required checks apply like to anything argv wrote, and a value that fails is the same
   * `invalid-value` usage error. It outranks argv, the environment and a
   * `default` for its destination. A key no option or argument of the command
   * declares is an `unknown-option` usage error. An empty list for a
   * `multiple` option or variadic argument is not a value where any declaration
   * of its destination is required, as argv could not have written one: argv, the
   * environment or a `default` fills it, else it is missing.
   */
  input?: Record<string, unknown>;
  /**
   * The locale to render the framework's own messages in, which outranks
   * every environment variable.
   *
   * The app is on top of that chain because a named locale is a statement
   * about what this program's output *is*, where `LANG` is a guess at what
   * the user would prefer. Anything `normalizeLocale()` takes is taken here,
   * so `'de'`, `'de-DE'` and `'de_DE.UTF-8'` all mean the same thing.
   *
   * There is deliberately no `--locale` flag for this. The parse can fail
   * *before* an option is read -- `mycli --porx --locale=de` throws about
   * `--porx` while argv is still being walked, and that message is exactly
   * the one that needed the locale -- so making a flag work means a second
   * scan of argv ahead of `parse()`, and a second parser that disagrees with
   * the first is worth a great deal more than a flag whose job the
   * environment already does. An app that wants one declares it and passes
   * what it read here.
   */
  locale?: string;
  schema?: Schema;
  /** Parser and runtime settings for this call; see `Settings`. */
  settings?: Settings;
  /**
   * Where this call writes a rendered error and the update notice, in place of
   * `process.stderr` (SIG-745). See `stdout`.
   */
  stderr?: {
    write(text: string): unknown;
  };
  /**
   * Where this call writes help, `--version`, a formatted result and anything a
   * command prints through `writeOut()`, in place of `process.stdout` (SIG-745).
   *
   * For a host that runs commands inside a screen of its own -- a full-screen
   * shell over the app -- and has to capture what the run printed. A Node stream
   * or anything with a `write(text)` method. Held for the length of the call, the
   * way `importModule` is, and inherited by a `main()` nested inside it that names
   * none. What it does not catch is the command's own `console.log()` or
   * `process.stdout.write()`, which are the command's to send somewhere; a host
   * captures the console with `captureConsole()`. A value with no `write()` is a
   * `TypeError` on the error path.
   */
  stdout?: {
    write(text: string): unknown;
  };
};
/**
 * Replaces the generated help screen for one command.
 *
 * The generated screen is handed in, so a renderer that only wants to add to it
 * -- a note about configuration files, a link to the docs -- does not have to
 * rebuild the rest. Returning anything but a string leaves the generated screen
 * alone, which is how a renderer that only wants to look declines to replace it.
 */
type HelpRenderer = (ctx: HelpRenderContext) => unknown | Promise<unknown>;
interface HelpRenderContext {
  /** The command being described. */
  cmd: InternalCommand;
  /** The screen that would have been printed. */
  generated: string;
  /** The parse state. */
  state: ParseState;
}
/**
 * Why a parse produced no command run: argv asked what something does instead of
 * asking for it to be done.
 *
 * Set by `parse()` before anything is validated, because help has to win over a
 * missing required option -- `mycli build --help` is asking what `build` needs,
 * and answering "you did not say" is not an answer.
 */
interface HelpRequest {
  /** The context chain to describe, innermost first. */
  contexts: InternalCommand[];
  /**
   * How help was reached: the `--help` flag, the `help` command, or nothing
   * at all -- `empty` is a run that named no command on a CLI that has only
   * subcommands, where printing nothing tells the reader neither what went
   * wrong nor what is available.
   */
  via: "command" | "empty" | "option";
}
/**
 * The key a built command, option or argument keeps its parser state under.
 *
 * Described rather than anonymous so that a **foreign** one can be told from any
 * other symbol: an extension is built against its own copy of this package, and its
 * copy's `Internal` is a different symbol with this description. A registry that is
 * handed an object carrying one refuses it by name rather than failing on a missing
 * property -- see `foreignInternal()` and "Two runtime copies" in
 * `src/extensions/AGENTS.md`.
 */
declare const Internal: unique symbol;
/**
 * The key `parse()` stashes its in-flight `ParseState` under on any error it
 * throws once that state exists.
 *
 * The errors that most need a usage line -- a missing required option, an
 * unexpected argument -- are the ones that stop `parse()` from ever returning,
 * so the error is the only way the matched command gets back out. A symbol,
 * and non-enumerable, so nothing inspecting the error ever sees it.
 */
declare const ErrorState: unique symbol;
/**
 * How far along an `init*()` call got. Only `OK` is trusted: an object in any
 * other state is rebuilt from scratch the next time it is initialized.
 */
declare enum InternalState {
  /** Fully built, and safe to hand straight back. */
  OK = 1,
  /**
   * Built, but not finished — a command stays here until its init hooks have
   * all resolved, so a hook that throws leaves nothing half built behind.
   */
  Dirty = 2
}
interface InternalBase {
  state: InternalState;
}
type DataType = "auto" | "bool" | "date" | "int" | "json" | "number" | "string" | "yesno";
type ArgDataType = DataType;
/**
 * A `transform` on an option or an argument: given the value argv wrote and the
 * parse so far, it returns the value that goes on to type coercion. Synchronous or
 * asynchronous, because the parser awaits what it returns. A value from
 * `main({ input })` is handed to it in the same form as one argv wrote.
 *
 * The value is the raw input, before `type`, `choices` or `multiple` is applied to it:
 * a string for an option that takes a value, once per use, and for an argument; the
 * whole array of strings for a variadic argument; a boolean for a flag; a boolean for
 * a counter with no value after it and a number for one given a value. An environment
 * value and a `default` never reach a transform. `In` is that type (SIG-1154): a string for
 * an option whose format carries a hint, a boolean for a flag, and for an argument a string,
 * an array of strings or either, by its name and `multiple` where a `command()` call can read
 * them -- see {@link OptionDeclarations}. It is `any` only for a bare `Transformer` or `Option`,
 * which is what a wide declaration is.
 *
 * The value is `any` by default and not `unknown`: a transform is written against the
 * type its declaration hands it, `(v: string) => v.trim()`, and a parameter annotated
 * narrower than `unknown` is not assignable from it. The result is `unknown` because
 * the destination's type is the declared `type`'s, not whatever a transform happened
 * to return.
 */
type Transformer<In = any> = (value: In, state: ParseState) => unknown;
/**
 * A description written as a function, resolved while the declaration is
 * initialized.
 *
 * The shape `Schema.version` already is, and the reason is that one read a
 * layer in: a value in an object literal is evaluated when the module holding
 * it is imported, and for the schema that is before `main()` has loaded a
 * catalog -- so `` desc: __`Build the app` `` is a description that is always
 * English however well the app is translated. A thunk moves the evaluation to
 * `initCommand()`, `initOption()` and `initArg()`, every one of which runs
 * during the parse and therefore after the catalog.
 *
 * Resolved **once**, there, rather than read lazily through a getter: a getter
 * would answer differently after `setLocale()`, which is the rule `err.message`
 * already follows -- the string is rendered where it is built, so one
 * declaration has one description however many times it is asked. Which is why
 * the internal side narrows `desc` back to a `string`: past `init*()` there is
 * no thunk left for a reader to know about.
 *
 * It costs the static lift nothing, because `sigil build` reads a `__` tag with
 * no interpolations and emits `` () => __`...` `` into the tree it bakes -- so a
 * command module's description is both lifted into help and translated, where
 * before it was one or the other.
 */
type DescThunk = () => string;
/**
 * What a completion source is handed (SIG-753).
 *
 * The words and the value, and nothing that needs a parse: a line being typed has
 * no `argv` yet, because its required options and arguments are exactly what is
 * not there. A source that wants one of them -- the zone already typed, for a list
 * of the instances in it -- reads it out of `words`.
 */
interface CompleteContext {
  /**
   * Aborts when the answer is no longer wanted: the line moved on, or the
   * source took longer than the time a completion is given. A source that holds
   * a connection or a timer should let go of it on this.
   */
  readonly signal: AbortSignal;
  /**
   * The value typed so far, up to the cursor: the quoting taken off, and for
   * `--opt=va` only the `va`. A source may use it to ask for less, and need not --
   * the candidates are narrowed to what begins with it either way.
   */
  readonly typed: string;
  /**
   * The words of the line before the one being completed, quoting taken off and
   * the program's name left out: `['compute', 'instances', 'describe']`.
   */
  readonly words: readonly string[];
}
/**
 * One suggestion from a `complete` source (SIG-782): a bare value, or a value with a
 * line about it.
 *
 * The line is shown beside the value where the shell or the prompt has room for
 * one -- the REPL's popup and zsh's menu -- and left off where it has not, which
 * is bash. It is never part of what is inserted. A `string` is a value with
 * nothing to say, so a source that returns plain strings is unchanged.
 */
type CompleteEntry = string | {
  description?: string;
  value: string;
};
/**
 * Supplies the values a completion offers, at the time it is asked for (SIG-753).
 *
 * Sync or async. An entry is a string or `{ value, description }`; whatever else is
 * in the list is dropped, and a source that throws, rejects or takes too long
 * offers nothing of its own. See
 * `packages/sigil/src/completion/AGENTS.md` for how it combines with `choices`
 * and what a shell script does with it.
 */
type CompleteSource = (ctx: CompleteContext) => readonly CompleteEntry[] | Promise<readonly CompleteEntry[]>;
interface Argument<In = string | string[]> {
  [key: string]: unknown;
  choices?: readonly unknown[];
  /**
   * Suggests values for a completion menu, from data that is not known until it
   * is asked for. It suggests and never validates: `choices` is what a value is
   * checked against.
   */
  complete?: CompleteSource;
  default?: unknown;
  /** What the argument is for, as help prints it. See {@link DescThunk}. */
  desc?: string | DescThunk;
  env?: string | string[];
  /**
   * The feature this argument belongs to. With the feature off the argument is not declared.
   * See {@link Schema.features}.
   */
  feature?: FeatureName;
  multiple?: boolean;
  name: string;
  required?: boolean;
  /**
   * Runs on the raw value before type coercion: a string, or an array of strings for a
   * variadic argument, which is the default of `In` where nothing says which (SIG-1154).
   * Declared as a method so a parameter annotated as one of the two -- `(v: string)` -- is
   * accepted where `In` is both, the way a method's parameter always is; `Transformer` is
   * what an option's is, and an option's value has one type.
   */
  transform?(value: In, state: ParseState): unknown;
  /**
   * An argument's data type's name. Written `| (string & {})` and not `| string` so the
   * names still complete in an editor -- a bare `string` absorbs them -- while a
   * schema kept in an unannotated variable, whose literals TypeScript widens to
   * `string`, still type-checks. A name that is not a data type is refused when the
   * declaration is initialized, with a message that says so (SIG-1105).
   */
  type?: ArgDataType | (string & {});
}
interface InternalArgument extends Argument {
  [Internal]: InternalArgumentBase;
  /** Resolved by `initArg()`, so no reader past it meets a thunk. */
  desc?: string;
  type: ArgDataType;
}
interface InternalArgumentBase extends InternalBase {
  dest: string;
  envs: Set<string>;
}
type CommandRunHandler<Argv = Record<string, unknown>> = (state: ParseState<Argv>) => unknown | Promise<unknown>;
interface CommandExample {
  label: string;
  text: string;
}
/**
 * Any instantiation of `Command`, for the places that hold a command without
 * caring what it declared -- a registry, a `commands` map, the internal side.
 * `any` rather than the wide defaults on purpose: a command whose `run` takes a
 * narrow `argv` is not assignable to one whose `run` takes a wide one, because a
 * function parameter is contravariant, and every `commands` map would reject its
 * own contents.
 */
type AnyCommand = Command<any, any>;
/**
 * A command declaration.
 *
 * The two type parameters are what `command()` infers, and they exist so that
 * `run()` knows what `argv` holds. Left off, they are the wide types and `argv` is
 * `Record<string, unknown>` -- which is what it has always been, so every
 * declaration written without `command()` is unaffected.
 */
interface Command<O extends OptionDeclarations = OptionDeclarations, A extends readonly (string | Argument)[] = readonly (string | Argument)[]> extends CommandDeclaration<O, A, 0 extends 1 & A ? readonly (string | Argument)[] : A | readonly (string | Argument)[]> {}
interface InternalCommand extends AnyCommand {
  [Internal]: InternalCommandBase;
  /** Resolved by `initCommand()`, so no reader past it meets a thunk. */
  desc?: string;
  name: string;
}
interface InternalCommandBase extends InternalBase {
  aliases: Set<string>;
  /**
   * The arguments the parser reads, in order. A list, and a hook's `args.push()` takes
   * a declaration as well as a built argument: see `ArgumentList`.
   */
  args: ArgumentList;
  /**
   * The directory this command's declaration gave its paths relative to: the
   * directory of the module that declared it, which for a lazily loaded
   * command is not the directory its own `path` resolved to. `undefined` for a
   * schema the app wrote inline, which has no file to be relative to and
   * leaves a relative path to the process's working directory.
   */
  baseDir?: string;
  /**
   * The parser added this command rather than the app declaring it: the `help`
   * and `completion` a schema gets for free, and nothing else. `undefined` for
   * every command an app declares, including one the app happens to call
   * `help`, which is why it is a marker rather than a name match.
   *
   * Read by the registry's reachability check, so that an alias or a rename
   * taking one of these names is told the command is built in and to drop the
   * alias -- "rename one of the two" names a command the app never declared and
   * cannot rename.
   */
  builtIn?: boolean;
  commands: CommandRegistry;
  /**
   * What mounted this command, when it is an extension: its kind and where it is.
   * `undefined` for every command the app declared. The marker a surface walk skips by
   * default, a scoped `formats` lookup reads, and `loadCommand()` carries from the
   * placeholder to the command it builds. See `src/extensions/AGENTS.md`.
   */
  extension?: MountedExtension;
  /**
   * The directory this command discovers its subcommands in, walked one level
   * by `loadCommand()`. Set only for a command that *is* a directory, which is
   * a different thing from `baseDir`: that one says what a declaration's
   * relative paths are resolved against and is set for every command that came
   * from a file.
   */
  dir?: string;
  /**
   * Whether the placeholder's `commands` are what a directory's walk found, so that
   * the module's own are added to them (SIG-1460). Set by `loadCommandDir()` where the
   * walk found a route beside `index` (SIG-1489), and by `sigil build`'s tree, which
   * has no `dir` to walk.
   */
  walked?: boolean;
  /**
   * What this command's `format` declaration came to, which is what
   * `detectFormat()` reads to settle which formats the command that ran can
   * present: `true` for every format the schema provides, the names it listed,
   * `false` for an explicit opt-out, and `undefined` where it said nothing.
   *
   * On the **command** rather than on the option it adds, which reads backwards
   * and is the only placement that can answer the question. The set is read off
   * the settled **chain** -- innermost-first, nearest declaration governing --
   * because reading it off the option argv bound to is position-dependent:
   * `db --format json list` resolves the token against the contexts known at
   * that moment, so a narrowing on `list` was never applied. An option is
   * therefore the wrong place to keep it, and `false` has no option to be kept
   * on at all, which is the half that made an opt-out unexpressible.
   *
   * `undefined` and `false` add no option either way, and they are nonetheless
   * two different answers: absence inherits an ancestor's declaration the way
   * any option resolves across the chain, and `false` stops the walk, so a
   * dashboard under a `db` that presents data presents none. Without the
   * distinction `false` is a value that parses and does nothing, which is what
   * this repository calls worse than one that does not exist.
   *
   * See `src/parser/format.ts` and {@link InternalOptionBase.selectsFormat}.
   */
  formats?: true | readonly string[] | false;
  label: string;
  /**
   * Whether `loadCommand()` has finished with this command. Always set: it
   * starts `false` and flips once there is nothing left to fetch — either the
   * module came in, or the command never had one. A load that throws leaves it
   * `false` so the next match tries again.
   */
  loaded: boolean;
  /** The command's module as a function, for a tree a bundler generated. */
  load?: CommandLoader;
  options: OptionRegistry;
  path?: string;
  /**
   * Whether a missing required value is an error for this command.
   *
   * `undefined` for every command an app declares, and `true` for one the
   * parser added whose output is a function of the **schema** rather than of
   * argv -- which is `completion`, and is why `app completion zsh` has to work
   * on an app with a required global option. Without it `validateOptions()`
   * threw `Missing required options` and the script could never be printed, so
   * the one command that cannot be reimplemented by the app was unreachable on
   * exactly the apps that have global options.
   *
   * `state.help` already says this for help, which is why the `help` command
   * does not carry it: a flag is not a command, so something has to decide that
   * argv asked a question, and `detectHelp()` is that something for both
   * spellings. A second marker there would be a guard that cannot fire.
   */
  needsNoValues?: boolean;
  /**
   * The extensions this command declared that were **not** mounted, and why: kept so
   * that something can report them later, since mounting never fails the app.
   * `undefined` where none was skipped.
   */
  skippedExtensions?: SkippedExtension[];
  /**
   * The extensions this command is inside, as real paths, outermost first: what a mount
   * under it is asked before it is made, so that a cycle is refused wherever it closes.
   */
  mountChain?: readonly string[];
}
/** What marks a command as a mounted extension. */
interface MountedExtension {
  kind: ExtensionKind;
  /**
   * The package directory, or the file, as resolved when it was mounted -- or, for one
   * `sigil build` bundled, the path as the schema declared it.
   */
  path: string;
}
/** An extension a command declared and the tree did not get. */
interface SkippedExtension {
  /** The name it was mounted under: the key it was declared under. */
  name: string;
  /** The path as it was declared. */
  path: string;
  /**
   * The aliases the declaration gave, which are spellings of the name: naming one is
   * naming the extension. Absent where it gave none.
   */
  alias?: string[];
  /** Why, in a sentence for whoever reads the report. */
  reason: string;
}
/**
 * Fetches a command's module.
 *
 * Whatever it resolves with is read for a `default` the way an imported module
 * is, so `() => import('./build.js')` is the whole of the ordinary use.
 */
type CommandLoader = () => Promise<unknown>;
/**
 * Fires on the command that declared a subcommand, once that subcommand has
 * loaded.
 *
 * A hook wrapping a command's *own* load cannot usefully exist: the command has
 * to be loaded before anything of its own can fire, so its module body and its
 * `init` hook already *are* that moment. What had no hook is the other
 * direction -- a parent watching its children arrive, which is what this is.
 *
 * It fires once per subcommand, after **both** halves of a load are done: a
 * directory command reads its own level in `loadCommandDir()` before its module
 * is fetched, so "loading a command" is two events and the only point at which
 * the command is final is after the second. It fires for a command with no
 * module at all -- an inline `run`, or a namespace directory with no `index` --
 * because the alternative is a parent that sees some of its subcommands and not
 * others according to how each was declared.
 *
 * The schema **is** the root command, built from a copy of the schema by
 * `parse()`, so a `subcommandLoaded` declared on the schema fires for every
 * top-level command through this one mechanism rather than through a second.
 *
 * Returning nothing leaves the loaded command alone, so mutating it in place is
 * how to adjust one -- which is how every other hook changes a command, and is
 * early enough that an option added here is matchable on the same parse.
 *
 * Returning a command replaces it, the way `beforeError` replaces an error. A
 * replacement may be an initialized command or a plain declaration; a
 * declaration keeps the replaced command's name unless it brings one of its own,
 * and its relative paths -- a `commands` directory, and whatever its own
 * subcommands declare -- resolve against the **declaring** command's directory,
 * because the hook is that command's code. What it may **not** carry is a `path`
 * or a `load`: this fires past the fetch, so nothing would read one, and a
 * command whose module was never imported would reach the parse looking
 * perfectly valid.
 *
 * @param data - The loaded subcommand and the command that declared it.
 * @returns A replacement command, or `undefined` to keep the one that loaded.
 */
type SubcommandLoadedHook = (data: SubcommandLoadedHookData) => AnyCommand | void | Promise<AnyCommand | void>;
interface SubcommandLoadedHookData {
  /** The subcommand, loaded and initialized. */
  cmd: InternalCommand;
  /**
   * The command that declared it, and whose hook this is -- the root command
   * for a top-level command, which is what the schema was initialized into.
   * Its `[Internal]` registries are how a hook reaches the loaded command's
   * siblings.
   */
  parent: InternalCommand;
}
/**
 * The hooks a command declares, and the one definition of them: `Schema.hooks`
 * is the members of this a root fires or a mounted schema is matched for, plus
 * its own, so a hook both can declare has one signature.
 */
interface CommandHooks {
  /**
   * Fires after this command's `run()` has returned or thrown, before the
   * error path has rendered anything. See `AfterRunHook`.
   */
  afterRun?: AfterRunHook;
  beforeError?: BeforeErrorHook;
  /**
   * Fires when this command's help is about to be rendered, to contribute
   * titled sections. See `HelpHook`.
   */
  help?: HelpHook;
  /** Fires once the command is built, before it is matched. See `CommandHook`. */
  init?: CommandHook;
  /**
   * Fires when argv matches this command. A run's own root is never matched,
   * so on a schema it fires only when the schema is mounted as an extension.
   */
  parse?: CommandHook;
  /**
   * Fires once each time one of this command's own subcommands finishes
   * loading. See `SubcommandLoadedHook`.
   */
  subcommandLoaded?: SubcommandLoadedHook;
}
type CommandHook = (() => Promise<void> | void) | ((state: CommandHookData) => Promise<void> | void);
type CommandHookData = InternalCommandBase & {
  cmd: Command;
};
/**
 * Contributes titled sections to a command's help screen.
 *
 * For options a command has but does not own: a `build` command whose
 * per-platform options are only in effect for the platform that was named still
 * has to describe all of them, and adding them to its registry would make every
 * platform's options parse for every platform. A section is shown and not
 * parsed. Options that should do both are added to the registry by a `parse`
 * hook, which is a different question with a different answer.
 *
 * The hook is handed the parse state, which is the reason this is a function
 * rather than a list of sections on the declaration: `mycli build --help` and
 * `mycli build --platform ios --help` may describe different things, and which
 * is a decision for the command rather than for the framework.
 */
type HelpHook = (data: HelpHookData) => Promise<void> | void;
/**
 * Unlike `CommandHookData` this does not spread `InternalCommandBase`, because
 * that carries a `state` of its own -- the `InternalState` of the command -- and
 * what a help hook wants under that name is the parse state. The three registries
 * worth having are named instead.
 */
interface HelpHookData {
  /** The command's arguments, as the parser reads them. */
  args: ArgumentList;
  /** The command being described. */
  cmd: InternalCommand;
  /** The command's subcommands. */
  commands: CommandRegistry;
  /** The command's own options. */
  options: OptionRegistry;
  /** Where sections are added. */
  sections: HelpSections;
  /** What argv said, so a hook can describe only what is relevant to it. */
  state: ParseState;
}
/** A titled group of options and arguments, added to a help screen. */
interface HelpSection {
  args?: (string | Argument)[];
  /**
   * Read the same way `Command.options` is. A `group` on one of them is ignored:
   * the section is already the group.
   */
  options?: OptionDeclarations;
  /**
   * The section's subject. Help appends the word, so `'Android'` reads as
   * `Android options:`.
   */
  title: string;
}
/**
 * Collects the sections a command's `help` hooks contribute, in the order they
 * are added.
 */
interface HelpSections {
  /**
   * Adds a section. The declarations go through the same initialization the
   * schema's own do, so a contributed option is described exactly as a declared
   * one is -- spellings, hint, default, `hidden`, and all.
   */
  add(section: HelpSection): Promise<void>;
}
type OptionDataType = DataType | "count";
/**
 * A set of options, keyed by format string.
 *
 * `null` and `undefined` declare a format and nothing else; a string is the
 * description. The same shape wherever options are declared -- a schema, a
 * command, a help section, and an `options()` group.
 */
/**
 * The options a schema or a command declares, keyed by format string.
 *
 * The value is the whole declaration, or a shorthand for its description --
 * which may be a thunk for the reason a `desc` property may be one. A string
 * and a function in that position are the same statement written two ways, so a
 * thunk working in `{ desc: () => ... }` and not here would be the asymmetry
 * this file keeps recording as a defect.
 *
 * A key that carries a hint -- `'--port <n>'`, `'--name [n]'` -- is an option that takes a
 * value, and a `transform` on it is handed a string: the value argv wrote, before type
 * coercion (SIG-1154). That is the key's own pattern, so it holds in every place an options map
 * is written, `command()`, `options()` and a bare literal alike. A key with no hint is a flag,
 * or a counter with `type: 'count'`: the format is the only place an option says it takes a
 * value, and `initOption()` refuses `choices`, `hint` and `complete` on one that does not. A
 * flag's `transform` is handed a boolean. A counter's is handed `true` for a bare `-v` and a
 * number for `-v=3`, and it is not typed by what is written beside it: it is annotated, as
 * `(v: true | number)`, because a literal `type: 'count'` is the one thing that tells it from a
 * flag and TypeScript will not drop the flag's signature for it without dropping it for the
 * flag too.
 */
type OptionDeclarations = {
  [format: `${string}<${string}>${string}`]: OptionEntry<string>;
  [format: `${string}[${string}]${string}`]: OptionEntry<string>;
  [format: string]: FlagEntry;
};
/** One value of an options map: the declaration, or a shorthand for its description. */
type OptionEntry<In = any> = string | DescThunk | Option<In> | undefined | null;
/**
 * One value of an options map under a key with no hint (SIG-1154). A flag is typed: its
 * `transform` is handed a boolean. `WideOption` is every other declaration -- a counter, and an
 * `Option` whose `type` is not a literal -- and gives a `transform` no signature, so the flag's
 * is the only one in the union and the contextual type of an unannotated arrow. It is also what
 * keeps a wide `Record<string, Option>` assignable to the map.
 */
type FlagEntry = string | DescThunk | Option<boolean, "auto" | "bool" | "yesno"> | WideOption | undefined | null;
/**
 * All properties are optional because most of them can be populated by the
 * format key of the `Command.options`.
 */
interface OptionBase {
  [key: string]: unknown;
  alias?: string | string[];
  choices?: readonly unknown[];
  /**
   * Suggests values for a completion menu, from data that is not known until it
   * is asked for. It suggests and never validates: `choices` is what a value is
   * checked against. Like `choices`, it belongs on an option whose format carries a hint,
   * and is refused on one that does not (SIG-1154).
   */
  complete?: CompleteSource;
  default?: unknown;
  /** What the option is for, as help prints it. See {@link DescThunk}. */
  desc?: string | DescThunk;
  env?: string | string[];
  format?: string;
  /**
   * The help section this option is listed under. Options that declare no group
   * share one section; each group named here becomes one of its own, in the
   * order the groups are first seen.
   *
   * The name is a noun and help appends the word, so `'Advanced'` reads as
   * `Advanced options:`.
   */
  group?: string;
  hidden?: boolean;
  hint?: string;
  /**
   * The feature this option belongs to. With the feature off the option does not exist:
   * its spelling is refused rather than passed through `allowUnknownOptions`. See
   * {@link Schema.features}.
   */
  feature?: FeatureName;
  multiple?: boolean;
  name?: string;
  negate?: boolean;
  required?: boolean;
}
/**
 * `In` is what a `transform` is handed (see {@link Transformer}) and `Type` the data types the
 * declaration may name, which a flag narrows to the three it takes.
 */
interface Option<In = any, Type extends string = OptionDataType | (string & {})> extends OptionBase {
  transform?: Transformer<In>;
  /**
   * An option's data type's name. Written `| (string & {})` and not `| string` so the
   * names still complete in an editor -- a bare `string` absorbs them -- while a
   * schema kept in an unannotated variable, whose literals TypeScript widens to
   * `string`, still type-checks. A name that is not a data type is refused when the
   * declaration is initialized, with a message that says so (SIG-1105).
   */
  type?: Type;
}
/**
 * An option whose `transform` has no type to contribute. Everything `Option` has but the
 * signature, so that a declaration with a literal `type: 'count'`, or a wide `Option`, is
 * still a valid entry in a map without adding a second signature for the contextual type of an
 * unannotated arrow to choose between (SIG-1154).
 */
interface WideOption extends OptionBase {
  transform?: unknown;
  type?: OptionDataType | (string & {});
}
interface InternalOption extends Option {
  [Internal]: InternalOptionBase;
  /** Resolved by `initOption()`, so no reader past it meets a thunk. */
  desc?: string;
  name: string;
  type: OptionDataType;
}
interface InternalOptionBase extends InternalBase {
  dest: string;
  envs: Set<string>;
  /** The parser supplied the default, the declaration did not. */
  impliedDefault: boolean;
  isFlag: boolean;
  label: string;
  long: Set<string>;
  /**
   * This option **selects an output format**, which is set on the two
   * `registerFormats()` adds where a command declared `format`. It is how
   * `detectFormat()` tells a format token from any other option, and one field
   * answers for both `--format` and `--json` rather than a second saying which
   * is the sugar.
   *
   * What it deliberately does **not** say is what that token may *name*: that
   * is {@link InternalCommandBase.formats}, read off the chain, and the two are
   * separate because they are two questions -- which tokens are selectors, and
   * what the command that ran presents. Keeping the accepted set here as well
   * was the first shape and it is read from nowhere, because the set has to
   * come off the nearest declaration rather than off whichever registry held
   * the option argv resolved against.
   */
  selectsFormat?: boolean;
  /** The negated flag declared alongside this option, sharing its destination. */
  negatedTwin?: InternalOption;
  /**
   * The parser added this option, rather than the schema declaring it, so its
   * value is the parser's business and never reaches `argv`. `--help` is the
   * only one: a flag always has a value, and an app that never declared this one
   * should not find `help: false` among its parsed values.
   */
  parserOwned?: boolean;
  short: Set<string>;
  /** Another option owns the default for the destination they share. */
  skipDefault: boolean;
}
type ParsedType = "Command" | "Extra" | "Option" | "Passthrough" | "Unknown" | "UnknownOption";
interface ParsedBase {
  inputs: (string | undefined)[];
  /**
   * The token exactly as it appeared in argv, before `--opt=value` was split
   * into separate inputs. Whatever reads this token as something other than an
   * option -- an option's value, a positional argument, an extra argument after
   * `--`, a command name, or a short option's attached value in `-Dfoo=bar` -- needs the
   * original spelling back, otherwise the part after the `=` is silently lost.
   */
  orig?: string;
  type: ParsedType;
}
interface ParsedCommand extends ParsedBase {
  cmd: InternalCommand;
  type: "Command";
}
interface ParsedExtra extends ParsedBase {
  type: "Extra";
}
interface ParsedOption extends ParsedBase {
  option: InternalOption;
  type: "Option";
  value?: unknown;
}
/**
 * Everything after the name of a command that declared `passthrough`, one entry
 * for the lot, each token as it was typed. See {@link Command.passthrough}.
 */
interface ParsedPassthrough extends ParsedBase {
  type: "Passthrough";
}
interface ParsedUnknown extends ParsedBase {
  type: "Unknown";
}
/**
 * An option-like token that no context declared. It still produces a value on
 * `argv` unless `settings.allowUnknownOptions` is `false`.
 */
interface ParsedUnknownOption extends ParsedBase {
  dest: string;
  type: "UnknownOption";
  value: unknown;
}
type ParsedValue = ParsedCommand | ParsedExtra | ParsedOption | ParsedPassthrough | ParsedUnknown | ParsedUnknownOption;
interface ParseState<Argv = Record<string, unknown>> {
  $orig: string[];
  $: ParsedValue[];
  _: unknown[];
  argv: Argv;
  cmd?: InternalCommand;
  contexts: InternalCommand[];
  env: Record<string, string | undefined>;
  /**
   * The values `main({ input })` or `parse({ input })` passed, as given. What
   * they put on `argv` is there already; this is for asking whether one was
   * passed at all, which `argv` cannot say for a flag -- a prompt answered by
   * `--yes` counts a `yes` passed here as said, as it counts one typed.
   */
  input?: Record<string, unknown>;
  /**
   * Set when argv asked for help rather than for work. `main()` prints it and
   * runs nothing; a caller using `parse()` on its own decides for itself.
   */
  help?: HelpRequest;
  /**
   * The output format argv selected, where the command opted in by declaring
   * `format`. The **name**, because that is what argv said and what a hook or a
   * test reads; `main()` resolves the serializer through `formatFor()`, which is
   * the same function the parse judged the name with.
   *
   * Set only when a format was asked for, so an app whose commands never opt in
   * never meets it. `main()` serializes the command's return value to stdout and
   * records quiet process-wide, both of which a caller using `parse()` on its
   * own decides for itself.
   */
  format?: string;
  /**
   * Set when argv asked for no progress. `main()` records it process-wide, which
   * is what makes `--quiet` reach a spinner an app never wired up; a caller
   * using `parse()` on its own decides for itself, through `setQuiet()`.
   */
  quiet?: boolean;
  /**
   * What argv said after the name of a command that declared `passthrough`,
   * each token exactly as typed -- `--foo=bar` is one entry. Set only when such
   * a command was reached, so an app with none never meets it; `[]` when it was
   * reached as a `default` and so was never named. The command's `run()` reads
   * it; `state._` holds none of it.
   */
  passthrough?: string[];
  schema: Schema;
  settings: Settings;
  /**
   * The version to print, set when argv asked for it rather than for work.
   * `main()` writes it and runs nothing. Help outranks it, so the two are
   * never both set.
   */
  version?: string;
}
/**
 * Presents a command's return value as text.
 *
 * Registered on `Schema.formats` under the name `--format` takes, and selected
 * per command through `Command.format`. The value is whatever `run()` returned,
 * or, on the error path, a {@link SerializedError}.
 *
 * **Synchronous**, which is forced rather than preferred: `errorHandler()` is
 * synchronous, and the serialized error has to come from the same function the
 * serialized result does or a script cannot be written against the pair. What
 * it may not represent it should throw about, which is what `json` does for a
 * `BigInt` and a circular structure.
 */
type OutputFormat = (value: unknown) => string;
/**
 * What a serialized error says.
 *
 * Wrapped in `error` rather than being the error's own fields at the top level,
 * because `{"message":…}` is indistinguishable from a command that succeeded and
 * returned a `message` -- and a reader merging the two streams has to be able to
 * tell them apart. Every tool that serializes an error wraps it.
 *
 * `name` is the half a script can branch on, and that is the reason it is here
 * rather than a nicety: **a message is translated and a name is not**, so a
 * script keyed on the message breaks the moment `LANG` moves. It is present
 * wherever the thrown value has one, which is uniform for every `Error` there
 * is -- `Error` included, because a script asking "is this an `Error` or a
 * `TypeError`" needs the field to be there either way, and a rule that omitted
 * the base name would be a field that is absent for the commonest case. A
 * thrown *string* has none, which is the one shape the `?` is for. `exitCode`
 * is deliberately absent -- the process already carries the verdict, and
 * putting it in the payload would be the same fact twice.
 *
 * It is built from the same `message` the human form prints, so the two cannot
 * come to disagree about what the error says.
 */
interface SerializedError {
  error: {
    message: string;
    /** The error's own `name`, where the thrown value has one at all. */
    name?: string;
    /**
     * Which kind of usage error it was, where it was one: `unknown-option`,
     * `missing-argument`, `invalid-value` and the rest of `UsageErrorCode`.
     * Like `name`, it is not translated, so it is what a script branches on.
     */
    code?: string;
  };
}
/**
 * What a command path is spelled with in argv.
 *
 * Two, because those are the two anybody types: a space, which is what this
 * framework reads by default, and a colon, which is oclif's default. Not an
 * open string -- a `.` collides with a version number, a `-` with option
 * syntax, and a separator the parser has to guard against its own grammar is
 * a knob nobody can be given safely. See {@link Schema.topicSeparator}.
 */
type TopicSeparator = " " | ":";
/**
 * What a mounted extension is, decided from what is on disk.
 *
 * `sigil`: a package whose `package.json` has `"sigil": { "extension": "<module>" }`,
 * mounted in-process. `node`: a package `bin` or a bare file ending in `.js`, `.mjs`,
 * `.cjs`, `.ts`, `.mts` or `.cts`, spawned as `node <file>`. `executable`: anything else,
 * spawned directly.
 */
type ExtensionKind = "executable" | "node" | "sigil";
/**
 * One value of `Schema.extensions`: a path to a package directory or to a file, a package
 * name, or an object with either and what to say about the mount.
 *
 * A value starting with `.`, `/`, `\` or `~`, a drive letter, a UNC path, a `file:` URL or a
 * name ending in `.tgz` is a path, relative to `baseDir`; one that is a package name is looked for in `node_modules`
 * from `baseDir` up, so an extension that is a dependency is named and not located. Set `baseDir`
 * when you name one: without it the search starts in the directory the app is run in, so an app run
 * inside a cloned repository runs the repository's package of that name.
 *
 * The object's `path` holds either: `{ path: '@acme/cli-auth' }` is a package name in a field
 * with an older name, and there is no second property for it. A value is read exactly as written,
 * so a path written with a leading `.`, `/`, `\`, `~/` or a drive letter may end in whitespace, which is
 * part of its name (Windows drops it); any other value with whitespace at one end, and any with a
 * control character at one, is refused.
 *
 * It does not name the mount: **the key it is declared under does**, always. That is
 * the opposite of `commands`, where a key over a package registers the package's own
 * name -- the name of a mount is the host's, and a package that renames itself must not
 * move a command of somebody else's app. A sigil extension's own `name` is its program
 * name and never renames the mount either. `desc`, `alias` and `hidden` mean what they
 * do on a command, and `desc` falls back to the manifest's `description`.
 */
type ExtensionDeclaration = string | {
  alias?: string[];
  desc?: string;
  hidden?: boolean;
  name?: never;
  path: string;
};
interface Schema {
  args?: (string | Argument)[];
  /**
   * The features this program has: names a command, an option or an argument can be gated
   * by with `feature: 'name'`, each a boolean the user's environment, config or the app's
   * own code can turn on or off. A feature that is off is **absent** -- the command is an
   * unknown command, the option is refused, and neither is in help, completion, the
   * reference or the surface MCP exposes -- where `hidden` only stops a declaration being
   * listed. An end user is never told a feature exists.
   *
   * ```js
   * features: { newDeploy: { desc: 'The v2 deploy pipeline', default: false } },
   * commands: { deploy2: { feature: 'newDeploy', run() {} } },
   * ```
   *
   * Read in code with `getFeature('newDeploy')`, and `useFeature('newDeploy')` in a
   * full-screen app. A value is resolved from the list variable (`MYCLI_FEATURES=newDeploy,-legacy`),
   * then `features.<name>` in the config handed to `main()`, then `decideFeatures`, then
   * `default`. A name is an identifier -- a letter, `_` or `$`, then those and digits -- and
   * is matched exactly.
   */
  features?: Record<string, FeatureDeclaration>;
  /**
   * The directory this schema's relative paths resolve against.
   *
   * A schema an app wrote inline has no file to be relative to, so without
   * this a relative `commands` resolves from the process's working directory
   * -- which for an installed CLI is wherever the user was standing and has
   * nothing to do with where the command modules live.
   *
   * `sigil build` resolves the same declaration against the *entry module's*
   * directory, so leaving this unset is how one `commands: './commands'` comes
   * to mean two different things: the tree the build bakes in, and the tree the
   * runtime cannot find. `import.meta.dirname` is what closes that, and it
   * keeps `commands` a string literal the build can still read statically:
   *
   * ```js
   * export default {
   *   name: 'mycli',
   *   baseDir: import.meta.dirname,
   *   commands: './commands',
   * };
   * ```
   *
   * A command *loaded from a module* never needs this -- it already resolves
   * against the file that declared it. This is for the one declaration that
   * has no file, which is the one the app hands to `main()`.
   */
  baseDir?: string;
  commands?: string | (string | AnyCommand)[] | Record<string, string | AnyCommand>;
  /**
   * The locale to fall back on when nothing else named one.
   *
   * The bottom of the chain rather than the top: `AppOptions.locale`,
   * `SIGIL_LOCALE`, `LC_ALL`, `LC_MESSAGES` and `LANG` all beat it, and it
   * beats English. So it is the app saying "ship in German unless the machine
   * asks for something else", which is a different statement from
   * `AppOptions.locale`'s "this program's output *is* German" -- two
   * precedences, so two names, because one name meaning both is the trap.
   *
   * This is what `sigil build` writes from `"locale"` in `sigil.json`, beside
   * the version and the baked tree: the runtime cannot read that file, because
   * reading one at startup is what `locales` being a map rather than a
   * directory convention exists to avoid. An unbundled app writes it here
   * itself, and a value written here wins over the one `sigil.json` names --
   * the build fills in only what the schema left out.
   *
   * It is a tag rather than a catalog, so it goes through the same
   * normalization and the same fallback chain: `'de'` serves Austria from one
   * `de` catalog, and a tag no loader is keyed by reads as English.
   */
  defaultLocale?: string;
  /**
   * What the program is for, printed above the usage line.
   *
   * Declared here because help has always printed it -- `Command`'s index
   * signature let it through the types -- and a property help reads should be
   * a property the types name. See {@link DescThunk}.
   */
  desc?: string | DescThunk;
  /**
   * Other programs to mount as commands of this one, keyed by the name each is mounted
   * under. A map and only a map: the key names the mount, so a list has nothing to say.
   *
   * An extension is a separate program that the app lists and does not contain:
   * `mycli deploy ...` runs the `deploy` extension, whose commands live in the
   * extension. What it is is decided from what is on disk, and never by importing
   * it -- see {@link ExtensionDeclaration} and `@ttylabs/sigil/extensions`. A
   * sigil app is mounted in-process, a Node program and a native executable are
   * spawned with the rest of argv, verbatim.
   *
   * ```js
   * export default {
   *   name: 'mycli',
   *   extensions: {
   *     deploy: './node_modules/@acme/deploy',
   *     lint: { path: './tools/lint.js', desc: 'Lint it' },
   *   },
   * };
   * ```
   *
   * Where the paths come from is the app's business, and sigil never goes looking:
   * a config file, an environment variable, or `installedExtensions()` over the
   * directory an installer writes to -- `{ ...installedExtensions(dir), deploy: './deploy' }`.
   * Mounting reads a manifest and nothing more; a
   * sigil extension is imported when argv names it. A relative path is resolved when the
   * app runs, against `baseDir` when the schema sets one and the working directory when it
   * does not -- which is not what `commands` does built, since a build bakes `commands` in
   * and copies no extension, and `import.meta.dirname` is `dist/chunks/` there.
   *
   * An extension that cannot be mounted -- unreadable, or taking the name of one of
   * the app's own commands -- is skipped rather than breaking the app. Naming one that was
   * skipped says why where an unexpected argument would have been -- see the Extensions
   * guide for what that covers. See `src/extensions/AGENTS.md`.
   */
  extensions?: Record<string, ExtensionDeclaration>;
  /**
   * Whether to add a `completion` command, which prints a shell completion
   * script for this app. On unless set to `false`; an app that declares its
   * own `completion` keeps it either way.
   *
   * The script is printed from this schema -- the command tree, every option's
   * spellings, and the `choices` a value is checked against -- so there is
   * nothing to declare to get it and nothing to keep in agreement with the
   * parser. See `src/completion/`.
   */
  completion?: boolean;
  /**
   * Whether to add a `schema` command, which prints each command's input as JSON
   * Schema for an agent or a tool definition to read. On unless set to `false`;
   * an app that declares its own `schema` command keeps it either way.
   *
   * Named after the command, as `help` and `completion` are. See
   * `src/parser/schema-command.ts` and `inputSchemas()` in
   * `@ttylabs/sigil/reference`.
   */
  schema?: boolean;
  /**
   * The serializers this app can present a command's return value with, keyed on
   * the name `--format` takes.
   *
   * `json` is built in and needs no entry, because `JSON.stringify` is free and
   * the zero-dependency constraint is untouched by it. `yaml`, `xml`, `csv` and
   * `tsv` are an app's to bring, which is the same division the config stores
   * draw: the framework ships the plumbing and the one format that costs
   * nothing. An entry named `json` replaces the built-in, which is the
   * declaration-respecting rule every free flag here follows.
   *
   * A serializer is **synchronous**, and that is forced rather than chosen:
   * `errorHandler()` is synchronous, and a serialized error has to come out of
   * the same function a serialized result does -- a script that gets JSON on
   * success and a rendered message on failure cannot be scripted against.
   *
   * ```js
   * import { stringify } from 'yaml';
   *
   * export default {
   *   name: 'mycli',
   *   formats: { yaml: (value) => stringify(value) },
   *   commands: { list: { format: true, run: () => ({ items: [] }) } },
   * };
   * ```
   *
   * Which formats a *command* presents is the command's own `format`. See
   * `src/format.ts`.
   */
  formats?: Record<string, OutputFormat>;
  /**
   * Whether to add `--help` and a `help` command. On unless set to `false`; an
   * app that declares either of them keeps its own either way.
   */
  help?: boolean;
  /**
   * Whether to add `--quiet`, which suppresses progress and not results. On
   * unless set to `false`; an app that declares its own keeps it either way.
   *
   * What the flag reaches is `resolveOutput()`, the one place that decides
   * whether a built-in may draw -- so a spinner, a bar, a typewriter and a
   * decrypt all go quiet without the app wiring anything, and a prompt, an
   * error and `--help` do not, because those are what the command says rather
   * than what it says while working. See `src/style/output.ts`.
   */
  quiet?: boolean;
  /**
   * Whether to check for a newer version of the program and say so.
   *
   * ```js
   * export default { name: 'mycli', version: '1.2.3', updateCheck: true, commands: './commands' };
   * ```
   *
   * That is the whole of it: `main()` starts the check when a command begins,
   * and prints one line to stderr when it ends if the last check found a newer
   * version. The check is `@ttylabs/sigil/updates`' -- a spawned worker, a
   * cache, a day between looks -- so it costs the run nothing, and it needs
   * the schema's `name` and `version` and nothing else. The first run has
   * nothing cached to report, so it says nothing; the next one does.
   *
   * It stays out of the way of anything that is not a person at a terminal,
   * and says nothing in those cases because there is nobody to say it to:
   * stderr is not a terminal, `--quiet` or a `--format` was asked for, `CI` is
   * set, or `NO_UPDATE_NOTIFIER` is. Nothing is fetched in those cases either.
   * It also says nothing for `--help`, `--version`, a parse error or a command
   * that failed -- it speaks after work that succeeded.
   *
   * Pass an object to name the npm package when it is not the program's name,
   * to choose a different checker, or to write the notice yourself. Pass a
   * checker alone -- `updateCheck: githubChecker({ repo: 'acme/mycli' })` -- when
   * where to look is the only thing to say; it is `{ checker }` written shorter.
   * Where a single-file executable looks can also be `updateCheck` in
   * `sigil.json`, which a binary has no default for.
   *
   * **A binary needs `linger: true` unless it runs for a while.** There is no
   * runtime to spawn, so the fetch happens inside the process and finishes only
   * if the process is still alive -- and a CLI that exits in a few milliseconds
   * never lets it. Measured on a packaged Bun binary, the default left the cache
   * empty after every run, so no notice ever appeared. `linger: true` holds the
   * process open until the fetch settles: about 0.4s, on the one run in
   * `checkInterval` that actually looks, and nothing on the others. It is not
   * the default because a network that never answers would then cost `timeout`
   * on every run, and that is a decision for the app rather than the framework.
   */
  updateCheck?: boolean | UpdateChecker | UpdateCheckOptions;
  hooks?: Pick<CommandHooks, "help" | "init" | "parse"> & {
    beforeParse?: SchemaHook;
    afterParse?: SchemaHook;
    /**
     * Fires after the matched command's `run()` has returned or thrown.
     * Commands in the context chain declare their own, and those run first --
     * this is the only one that sees every command *that ran*, which is where
     * telemetry belongs. A run answered by `--help` or `--version`, and a parse
     * that failed before anything ran, reach no `afterRun` at all; the second
     * of those is what `beforeError` is for. See `AfterRunHook`.
     */
    afterRun?: AfterRunHook;
    /**
     * Fires on the way out of any error. Commands in the context chain
     * declare their own, and those run first; see `BeforeErrorHook`.
     */
    beforeError?: BeforeErrorHook;
    /**
     * Fires once each time a top-level command finishes loading. It is the
     * same hook a command declares, reached by the same mechanism -- the
     * schema *is* the root command, so this needs no special case. See
     * `SubcommandLoadedHook`.
     */
    subcommandLoaded?: SubcommandLoadedHook;
  };
  /**
   * A catalog loader per locale, for translating the framework's own messages
   * and the app's own `__` strings.
   *
   * The shape `Command.load` already is, and for its reason: a literal
   * specifier inside a dynamic import is the one thing a bundler can see,
   * follow and split on, so `sigil build` gives each locale a chunk of its
   * own and an app shipping twelve ships twelve and loads one.
   *
   * ```js
   * export default {
   *   name: 'mycli',
   *   locales: {
   *     de: () => import('./locales/de.json', { with: { type: 'json' } }),
   *     ja: () => import('./locales/ja.json', { with: { type: 'json' } }),
   *   },
   * };
   * ```
   *
   * Left out, nothing is loaded and nothing is resolved -- `main()` does not
   * so much as ask `Intl` whether `LANG` names a language, because an app
   * with no catalogs has no question to answer.
   *
   * English is not a catalog: it is the literal already at the call site, so a
   * key no catalog carries renders the English sentence it was keyed on.
   */
  locales?: Locales;
  name?: string;
  options?: OptionDeclarations;
  /**
   * What the app does when argv named no command.
   *
   * The schema **is** the root command -- `parse()` builds `contexts[0]` from
   * it -- so this is that command's `run`, and it is how a single-command app
   * is written: the schema's own `args` and `options` are the command's, and
   * there is no subcommand to name.
   *
   * ```js
   * export default {
   *   name: 'greet',
   *   args: [{ name: '[who]' }],
   *   run({ argv }) {
   *     process.stdout.write(`hello ${argv.who ?? 'world'}\n`);
   *   },
   * };
   * ```
   *
   * Declared here because `main()` dispatches it, which is the reason
   * {@link Schema.desc} is declared: a property the framework reads should be
   * a property the types name. Unlike `Command.run` the `argv` is not
   * inferred, because `main()` takes a `Schema` rather than inferring one from
   * a call -- so the parameter is `any`-wide for `AnyCommand`'s own recorded
   * reason, a narrow-`argv` handler not being assignable to a wide one.
   *
   * A `default` command wins over this, and an app that declares `commands`
   * and no `run` gets the help screen.
   *
   * No `| null`, unlike `Command.run`: `initCommand()` refuses a `run` that is
   * not a function with `Invalid run function`, so that one is a type
   * permitting what the runtime throws on -- recorded in `after-run.test.ts`,
   * where a test named for it passed for the wrong reason. Repeating it here
   * would be repeating a known-wrong type.
   */
  run?: CommandRunHandler<any>;
  /**
   * Whether the root's own `run` changes nothing, may destroy something, or may
   * be retried safely: {@link Command.readOnly}, {@link Command.destructive} and
   * {@link Command.idempotent}, declared on the schema because the schema is the
   * root command and a single-command app has nowhere else to say it (SIG-718).
   */
  readOnly?: boolean;
  /** See {@link Schema.readOnly}. */
  destructive?: boolean;
  /** See {@link Schema.readOnly}. */
  idempotent?: boolean;
  /**
   * How the parser and `main()` behave for this app: unknown options, extra
   * arguments, the error handler, the help exit code and the rest of
   * {@link Settings}.
   *
   * **This is the place for them if the app is built.** `sigil build` generates
   * the executable and calls `main({ schema })` itself, so it carries the schema
   * across whole and never sees the settings an app passes in its own `main()`
   * call -- `allowUnknownOptions: false` refused a typo from source and accepted
   * it built. A schema is what survives the build, so a setting that has to
   * survive it is declared here.
   *
   * ```js
   * export default {
   *   name: 'mycli',
   *   settings: { allowUnknownOptions: false, helpExitCode: 2 },
   * };
   * ```
   *
   * `main({ settings })` and `parse({ settings })` still work, and are laid over
   * these **per key** with the call winning: a flag beats the file. A key the call
   * does not name -- or names as `undefined` -- is the schema's. Neither object is
   * written to.
   *
   * It is the root schema's alone. Nothing is inherited from an enclosing
   * `main()`, so a nested `main()` runs under its own schema's settings and its
   * own call's.
   */
  settings?: Settings;
  /**
   * What a command path may be spelled with, in argv.
   *
   * `' '` is the default and is what this framework has always read:
   * `mycli db migrate up`, one token per command. `':'` adds the oclif
   * spelling of the same path -- `mycli db:migrate:up` -- which Heroku,
   * Salesforce and dokku all read, so it is muscle memory for a lot of people.
   *
   * It **adds** rather than choosing, where oclif's `topicSeparator` picks one
   * of the two: the space form keeps working, and so do the mixed forms
   * (`mycli db:migrate up`). That is not generosity, it is what the splitting
   * rule already means -- a coloned token is split only when **every** segment
   * resolves as a command, so refusing the space form would be code added to
   * take something away.
   *
   * Nothing else moves. Routes are untouched: `db/migrate/up.ts` produces the
   * same tree either way, and this is a spelling over it rather than a second
   * tree. See `src/parser/command/topic.ts`.
   */
  topicSeparator?: TopicSeparator;
  /**
   * The app's version, which adds `-v, --version` and answers it.
   *
   * Declared here rather than handled around `main()` because the schema is
   * what `sigil build` carries across whole: an app that printed its version
   * from its own bin printed nothing once it had been built, since the build
   * generates the executable and calls `main()` itself. Left out, no flag is
   * added and nothing answers.
   *
   * A **function** is called only if `--version` is actually used, and that is
   * the spelling an app reading its own `package.json` wants: doing it eagerly
   * is a file read on every run, and in a bundle it is a file read that throws
   * -- `../package.json` off `import.meta.url` points wherever the bundle was
   * written. `sigil build` replaces this with the literal it read at build
   * time, so the function is the unbundled answer and the string is the built
   * one. A **string** declared here is the app's own statement and is kept:
   * the build fills in the manifest's version only where the schema has no
   * string, so the same app answers the same from source and built.
   */
  version?: string | (() => string);
}
/**
 * Fires for every error on its way out of `parse()` or `main()`, before the
 * error is rendered, handed to a custom handler, or rethrown.
 *
 * A hook may observe the error, mutate it, or return a replacement -- it may
 * never suppress it. Returning `undefined`, which is what a hook that only
 * looks returns, keeps the error as it is; returning anything else makes that
 * value the error from there on. A hook that throws is logged under
 * `DEBUG=sigil:error` and skipped, leaving the error it was given in flight.
 *
 * A hook fires once per error, however many nested `main()` calls the error
 * leaves through, as long as it is an object and the hook is the same function.
 *
 * Neither argument can be narrower than this: anything at all can be thrown,
 * and an error raised before there was a parse state -- an invalid schema, an
 * option format that will not parse -- arrives without one.
 *
 * @param err - The thrown value.
 * @param state - The parse state, when parsing got far enough to produce one.
 * @returns A replacement error, or `undefined` to keep the current one.
 */
type BeforeErrorHook = (err: unknown, state: ParseState | undefined) => unknown | Promise<unknown>;
/**
 * What a run came to: what `main()` resolves with, and what an `afterRun` hook is
 * handed.
 *
 * A discriminated union rather than a value and an optional error beside it,
 * because the two are never both there and a caller reading `error` off a run
 * that returned is asking a question with no answer. `ok` is what narrows it, so
 * `result.error` is unreachable until the caller has said which case it is in.
 *
 * `value` is what `run()` returned, **as it returned it**. `main()` used to answer a
 * command that returned nothing with the parse state, which reported the
 * framework's bookkeeping as the command's value and left a caller unable to tell
 * a failure (`undefined`) from a command with nothing to say. Now a command that
 * returned nothing is `{ ok: true, value: undefined }`, and so is a run no
 * command answered -- `--help`, `--version`, a namespace -- because nothing
 * failed and nothing was returned.
 *
 * `main()` resolves with `{ ok: false, error }` after it **handled** an error, with
 * the error the `beforeError` hooks left and the handler rendered. That is not
 * always the error an `afterRun` hook saw: a hook may replace it in between. An
 * error the app asked to have rethrown (`settings.errorHandler: false`) is not a
 * result at all, and `main()` rejects with it as ever.
 *
 * It says nothing of the exit code. A command may set `process.exitCode` itself
 * and return normally, which is `ok: true` beside a non-zero code, and the code is
 * one value every concurrent call in the process shares, which is why a result is
 * there to read instead.
 */
type RunResult = {
  readonly ok: true;
  readonly value: unknown;
} | {
  readonly ok: false;
  readonly error: unknown;
};
/**
 * Fires after the matched command's `run()` has returned or thrown.
 *
 * This is `finally` and `postrun` in one hook, because they are one moment: a
 * handle to close, a lock to release, a duration to report. It fires on a throw
 * as well as on a return -- which is what makes it a `finally` rather than a
 * success callback -- and it fires **before** the `beforeError` hooks, so a
 * hook can flush a log and the error still reports.
 *
 * It returns nothing, and that is the `catch`-as-recovery refusal written into
 * the type. oclif's `catch` is a recovery hook; this is a reporting one, and
 * what it reports cannot be swapped out. The argument is `beforeError`'s own,
 * one step along: suppression "would have to mean something different at every
 * throw site", and a hook that could turn a failed run into a successful one
 * would have to answer what `main()` returns, what the exit code is, and
 * whether the error was ever an error. Whatever a hook hands back is ignored,
 * and the `result` it is handed is frozen.
 *
 * What that refuses is exactly what the framework is the author of: which case
 * the result is in, which value or error it holds, and the duration. It does
 * **not** seal the insides of objects the app owns -- the value is the
 * command's own, and the error is one `beforeError` is already entitled to
 * mutate -- so a hook can still reach what is rendered the way a `beforeError`
 * hook can. See `run-hooks.ts`, where that line is drawn with the measurements
 * behind it.
 *
 * A hook that throws is logged under `DEBUG=sigil:run` and the next one still
 * runs: every cleanup runs even when one throws, and what it threw is reported
 * rather than replacing the result in flight. That is the owner tree's rule,
 * and it is the only one that keeps a failed cleanup from costing the user the
 * error they actually needed.
 *
 * It fires for a command that **ran**, which is the whole of what it claims: a
 * run answered by `--help` or `--version`, or one whose command has no `run`,
 * has no result to hand over and fires nothing. And "before `beforeError`" is
 * about **this** `main()` call: a nested one has already rendered its own error
 * by the time the outer command returns, which is that call's error path rather
 * than something this ordering could reach.
 *
 * @param data - The command, what its `run()` came to, and how long it took.
 */
type AfterRunHook = (data: AfterRunHookData) => Promise<void> | void;
interface AfterRunHookData {
  /**
   * The command whose `run()` this is about, which for a nested `main()` is
   * the command *that* call matched rather than the one above it.
   */
  readonly cmd: InternalCommand;
  /**
   * How long `run()` took, in milliseconds, off `performance.now()` -- so it is
   * monotonic and sub-millisecond, where `Date.now()` reads zero for anything
   * quick and moves if the system clock does.
   *
   * There is deliberately no exit code beside it, and the reason is narrower
   * than "nothing has set one yet" -- which a review round measured false. A
   * `run()` may set `process.exitCode` itself, and the framework's own
   * `completion` command does: asked for a script with no shell named it
   * writes the reason to stderr, sets `1` and returns, so a hook sees
   * `ok: true` beside an exit code of `1`. What is true is that no code has
   * been **derived from this result** yet: `errorHandler()` runs after every
   * one of these, and what it will set is `errorExitCode()`'s to read off the
   * error. A code here would be this guessing at a decision not yet taken,
   * where `process.exitCode` is there for a hook that wants what has been.
   */
  readonly ms: number;
  /** What it came to. See {@link RunResult}. */
  readonly result: RunResult;
  /** The parse state the command was handed. */
  readonly state: ParseState;
}
type SchemaHook = (() => Promise<void> | void) | ((state: ParseState) => Promise<void> | void);
interface Settings {
  allowExtraArguments?: boolean;
  /**
   * The environment variable that holds the feature list, `newDeploy,-legacyAuth`, where a
   * name turns a feature on and `-name` turns it off. A fixed string, or `false` to read
   * no variable at all, for an app that must not let its users decide a feature.
   *
   * Left out, it is `<NAME>_FEATURES`, from the schema's `name` upper-cased with anything
   * outside `A-Z`, `0-9` and `_` written `_`, and `SIGIL_FEATURES` for a schema with no name.
   * The fallback is shared by every nameless app, so give the schema a `name` or this a
   * value.
   */
  featuresEnv?: string | false;
  allowUnexpectedArguments?: boolean;
  allowUnknownOptions?: boolean;
  assertCwd?: boolean;
  /**
   * What the built-in error handler prints for a crash: an error that is neither a
   * `CLIError` nor a Node system error (`ENOENT`, `EACCES`), which is to say one
   * nobody meant the user to read.
   *
   * - `'stack'`: the error's own name, message and stack, styled, with the frames
   *   inside `node:` and `node_modules` dimmed and the `cause` chain beneath.
   * - `'message'`: one generic line and no stack, which is what a person running
   *   a built app is owed -- and the line says how to get the rest
   *   (`DEBUG=sigil:error`).
   *
   * Unset, an app run from source prints the stack, and `sigil build` bakes
   * `'message'` into the app it writes, so a built app does not. `crashes` in
   * `sigil.json` changes what is baked. A `CLIError` is never a crash, so this has
   * no say over `UsageError` or any error an app throws on purpose.
   */
  crashes?: "message" | "stack";
  /**
   * How `main()` deals with an error thrown by `parse()` or by the matched
   * command's `run()`.
   *
   * Unset, the built-in `errorHandler()` renders the message to stderr, sets
   * `process.exitCode`, and `main()` resolves with `{ ok: false, error }`. Set it to
   * `false` to have `main()` rethrow instead and handle the error yourself,
   * or to a function to replace the built-in handler entirely.
   */
  errorHandler?: ErrorHandler | false;
  /**
   * The exit code `main()` sets after printing help. Defaults to `0`: being
   * asked what a command does and answering is not a failure.
   */
  helpExitCode?: number;
  /**
   * Whether an error about something that did not resolve may offer the
   * nearest thing that would have. Defaults to `true`.
   *
   * `Unexpected argument "buidl"` becomes `Unexpected argument "buidl". Did
   * you mean "build"?`, read off the command and option registries the parse
   * has already built. On by default, because a strictly better error message
   * should not have to be asked for -- and because a feature nobody turns on
   * is a feature nobody has. It is computed only where one of those errors is
   * about to be thrown, and reads no files to do it.
   *
   * Set it to `false` where something other than a person parses the output,
   * and a second sentence is a second thing to match.
   */
  suggestions?: boolean;
}
/**
 * What the error path knows beyond the error itself. Phase 3's help rendering
 * reads the matched command off `state` to print the relevant usage line.
 */
interface ErrorContext {
  /**
   * What a crash prints, as `Settings.crashes` resolved it. Absent is `'stack'`.
   */
  crashes?: "message" | "stack";
  /** The parse state, when parsing got far enough to produce one. */
  state?: ParseState;
  /**
   * The stream the rendered error is bound for, which is what says whether a
   * stack may be colored. Absent, `process.stderr`.
   */
  stderr?: {
    readonly isTTY?: boolean;
    write(text: string): unknown;
  };
}
/**
 * Turns a thrown value into the text written to stderr. Replacing this is how
 * richer rendering -- usage lines, ANSI color -- plugs in.
 */
type ErrorRenderer = (err: unknown, ctx: ErrorContext) => string;
/**
 * A complete replacement for the built-in error handler, set via
 * `Settings.errorHandler`. It owns the output and the exit code. A handler
 * that throws rejects `main()` -- that is a bug in the handler, and hiding
 * it would leave nothing at all reporting the original error.
 */
type ErrorHandler = (err: unknown, ctx: ErrorContext) => Promise<void> | void;
/**
 * What `errorHandler()` takes: the context of the failure, a renderer to replace the default, and
 * the stream to write to.
 */
interface ErrorHandlerOptions extends ErrorContext {
  /** Replaces the default renderer. */
  render?: ErrorRenderer;
  /** Where the rendered error is written. Defaults to `process.stderr`. */
  stderr?: NodeJS.WritableStream;
}
export { ParsedType as $, HelpRenderer as A, InternalOptionBase as B, ErrorRenderer as C, HelpHook as D, ExtensionKind as E, InternalArgument as F, OptionDeclarations as G, MountedExtension as H, InternalArgumentBase as I, ParsedBase as J, OutputFormat as K, InternalCommand as L, HelpSection as M, HelpSections as N, HelpHookData as O, Internal as P, ParsedPassthrough as Q, InternalCommandBase as R, ErrorHandlerOptions as S, ExtensionDeclaration as T, Option as U, InternalState as V, OptionDataType as W, ParsedExtra as X, ParsedCommand as Y, ParsedOption as Z, CompleteSource as _, ArgDataType as a, SchemaHook as at, ErrorContext as b, Command as c, SkippedExtension as ct, CommandHookData as d, TopicSeparator as dt, ParsedUnknown as et, CommandHooks as f, Transformer as ft, CompleteEntry as g, CompleteContext as h, ArgInput as ht, AppOptions as i, Schema as it, HelpRequest as j, HelpRenderContext as k, CommandExample as l, SubcommandLoadedHook as lt, CommandRunHandler as m, CommandDeclaration as mt, AfterRunHookData as n, ParsedValue as nt, Argument as o, SerializedError as ot, CommandLoader as p, OptionRegistry as pt, ParseState as q, AnyCommand as r, RunResult as rt, BeforeErrorHook as s, Settings as st, AfterRunHook as t, ParsedUnknownOption as tt, CommandHook as u, SubcommandLoadedHookData as ut, DataType as v, ErrorState as w, ErrorHandler as x, DescThunk as y, InternalOption as z };