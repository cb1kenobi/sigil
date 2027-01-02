import { $ as ParsedType, A as HelpRenderer, B as InternalOptionBase, C as ErrorRenderer, D as HelpHook, E as ExtensionKind, F as InternalArgument, G as OptionDeclarations, H as MountedExtension, I as InternalArgumentBase, J as ParsedBase, K as OutputFormat, L as InternalCommand, M as HelpSection, N as HelpSections, O as HelpHookData, P as Internal, Q as ParsedPassthrough, R as InternalCommandBase, S as ErrorHandlerOptions, T as ExtensionDeclaration, U as Option, V as InternalState, W as OptionDataType, X as ParsedExtra, Y as ParsedCommand, Z as ParsedOption, _ as CompleteSource, a as ArgDataType, at as SchemaHook, b as ErrorContext, c as Command, ct as SkippedExtension, d as CommandHookData, dt as TopicSeparator, et as ParsedUnknown, f as CommandHooks, ft as Transformer, g as CompleteEntry, h as CompleteContext, ht as ArgInput, i as AppOptions, it as Schema, j as HelpRequest, k as HelpRenderContext, l as CommandExample, lt as SubcommandLoadedHook, m as CommandRunHandler, mt as CommandDeclaration, n as AfterRunHookData, nt as ParsedValue, o as Argument, ot as SerializedError, p as CommandLoader, q as ParseState, r as AnyCommand, rt as RunResult, s as BeforeErrorHook, st as Settings, t as AfterRunHook, tt as ParsedUnknownOption, u as CommandHook, ut as SubcommandLoadedHookData, v as DataType, w as ErrorState, x as ErrorHandler, y as DescThunk, z as InternalOption } from "./types-72169566.mjs";
import { a as FeatureName, i as FeatureInfo, n as FeatureDecider, o as FeatureNames, r as FeatureDeclaration, s as FeatureSource, t as FeatureConfig } from "./types-21cb3bdd.mjs";
import { n as CLIErrorOptions, t as CLIError } from "./cli-error-30545554.mjs";
/** A quote that can hold a word's text: `'`, `"` or the `$'` of an escaped string. */
type WordQuote = "'" | "\"" | "$'";
/**
 * What a line can be left inside: a quote, or a backslash with nothing after it.
 */
type Unfinished = WordQuote | "\\";
/** One word of a line. */
interface Word {
  /** The word as a shell would hand it to a program: the quotes and escapes taken off. */
  value: string;
  /** Where the word starts in the line, at its first character or its opening quote. */
  start: number;
  /** Where the word ends, one past its last character or its closing quote. */
  end: number;
  /** The quote the word opens with, or `undefined` for one that starts bare. */
  quote: WordQuote | undefined;
}
/** What `splitWords()` returns. */
interface Split {
  /** The words, in order. */
  words: Word[];
  /**
   * What the line ends inside, or `undefined` when it ends in the clear. Only the
   * last word can be unfinished, and it holds the text typed so far.
   */
  open: Unfinished | undefined;
}
/** What `wordAt()` returns. */
interface WordAt {
  /** The whole word under the cursor, as `splitWords()` would read it. */
  value: string;
  /** What of it was typed before the cursor, read the same way: the text a candidate has to match. */
  before: string;
  /** Where the word starts in the line. */
  start: number;
  /** Where the word ends, which is past the cursor when the cursor is inside it. */
  end: number;
  /**
   * Where a replacement starts. It runs from here to the cursor, and what follows
   * the cursor stays: just after the opening quote when the cursor is inside the
   * quote the word opened with, and the word's `start` otherwise.
   */
  from: number;
  /**
   * The quote the cursor is inside and the replacement begins just after, so
   * `quoteWord(candidate, quote)` writes the text to put there and the user's own
   * quoting survives. `undefined` is a replacement that is a whole word.
   */
  quote: WordQuote | undefined;
}
/**
 * Splits a line into the words a shell would, with no expansion.
 *
 * The grammar and what it leaves alone are in this module's header. `value` is
 * what a program would be handed; `start` and `end` are where the word is in
 * `line`; `quote` is how it began. The line is left unchanged -- a `Word` is a
 * reading of it, so a caller can put back exactly what was typed.
 *
 * @param line - The line.
 * @returns The words and what the line ends inside.
 */
export declare function splitWords(line: string): Split;
/**
 * The word the cursor is in, and where a completion for it goes.
 *
 * A cursor touching a word -- at its start, inside it, or just after its last
 * character -- is in it; anywhere else it is at the start of a word that has
 * not been typed yet, which is `value` and `before` both `''` with nothing to
 * replace. `before` is the word's text up to the cursor, read the way the whole
 * is, which is what a candidate is matched against: the `\ ` in `two\ w` is a
 * space, as it is for a shell.
 *
 * A replacement runs from `from` to `cursor`. Where the cursor is inside the
 * quote the word opened with, `from` is just after that quote and `quote` names
 * it, so `quoteWord(candidate, quote)` is the text to put there and the user's
 * own quoting is kept. Everywhere else `from` is the start of the word and
 * `quoteWord(candidate)` replaces all of it.
 *
 * @param line - The line.
 * @param cursor - Where the cursor is: an index from `0` to `line.length`.
 * @returns The word under the cursor and its replacement range.
 * @throws {RangeError} When `cursor` is not an index into the line.
 */
export declare function wordAt(line: string, cursor: number): WordAt;
/**
 * A value as the text that `splitWords()` reads back as that value.
 *
 * With no `context` it is a whole word, and a value that cannot be misread is
 * left bare: a letter, a digit or one of `_@%+=:,./-` is all that is safe, so
 * `deploy` and `--tag=v1.2` are written as they are (a leading `=` is the one
 * exception: zsh expands `=ls` to a path, and the line should read the same there) and `my file`, `~/x`, `a|b`
 * and the empty string are quoted. That class is the one the generated bash
 * script tests a candidate against before it quotes it, and the rest is what
 * `bashQuote()` does: single quotes, with `'` written `'\''`.
 *
 * A character that is a control character or one that draws as nothing -- a
 * bidi override, a zero-width joiner, a variation selector -- is never written
 * raw. It is written as its UTF-8 bytes inside `$'...'`, one `\xNN` each, which
 * is the only way a POSIX-shaped quote has of saying one, and the same spelling
 * the installer prints a path in. A line holding one is therefore the line
 * somebody can read, and one a terminal does not act on.
 *
 * A NUL is written the same way, as `$'\x00'`, and is the one character a shell
 * does not agree about: no argv can hold one, so bash cuts a `$'...'` at it and
 * zsh keeps it. The line reads as the value to `splitWords()` and to zsh, and as
 * less than the value to bash. That is a limit of what a shell can say rather than
 * of this writer, and it is not refused: a candidate has no business holding one,
 * and throwing from a completion would be a worse answer than a word bash reads short.
 *
 * With a `context` the line already holds a quote, opened before this text and
 * not yet closed -- which is what `wordAt()` reports -- and the result is what
 * goes after it. The quote is **left open** at the end, so the caller adds the
 * closing one when the word is final and not when it is only a common prefix.
 * Inside `'` the one thing that cannot be said is `'`, which closes and reopens;
 * inside `"` a backslash, `"`, `$` and a backtick take a backslash; inside `$'`
 * a backslash and `'` do. Anything unsafe steps out into its own `$'...'` and
 * back, so `"` + `quoteWord(x, '"')` + `"` is always the word `x`.
 *
 * @param value - The text to write.
 * @param context - The quote the text goes inside, where there is one.
 * @returns The text to insert.
 * @throws {TypeError} When `context` is not `'`, `"` or `$'`.
 */
export declare function quoteWord(value: string, context?: WordQuote): string;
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
type ArgumentUntyped = Argument & {
  transform?: undefined;
};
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
type ArgumentsOf<N extends readonly unknown[], M extends readonly unknown[]> = { [I in keyof N]: string | (Argument<ArgInput<N[I], I extends keyof M ? M[I] : unknown>> & {
  name: N[I];
}); } | { [I in keyof M]: string | (ArgumentUntyped & {
  multiple?: M[I];
}); };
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
export declare function command<const O extends OptionDeclarations = {}, const A extends readonly (string | Argument)[] = [], const N extends readonly unknown[] = readonly unknown[], const M extends readonly unknown[] = readonly unknown[]>(decl: (CommandDeclaration<O, A, A | readonly (string | ArgumentUntyped)[], O> | (CommandDeclaration<O, A, ArgumentsOf<N, M>> & {
  options?: OptionDeclarations;
})) & (0 extends 1 & O ? {
  options?: OptionDeclarations;
} : unknown)): Uninferred<EmptyAsCommand<O, A>>;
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
type EmptyAsCommand<O extends OptionDeclarations, A extends readonly (string | Argument)[]> = 0 extends 1 & O ? Command<O, A> : 0 extends 1 & A ? Command<O, A> : {} extends O ? [keyof O] extends [never] ? [A] extends [readonly []] ? Command & Command<O, A> : Command<O, A> : Command<O, A> : Command<O, A>;
/**
 * Reads a feature.
 *
 * Synchronous, because the answer was settled before argv was walked. A name nothing
 * declared reads `false`, without consulting the environment or the config, and is logged
 * under `DEBUG=sigil:features` -- the call is legal, since a built app may have removed the
 * feature, and answering `false` is what a feature that is gone would say.
 *
 * @param name - The feature.
 * @returns Whether it is on.
 */
export declare function getFeature(name: FeatureName): boolean;
/**
 * Turns a feature on or off for the rest of the run, over every source.
 *
 * It moves what `getFeature()` answers and what a `useFeature()` cell follows. It does not
 * rebuild the command tree: a declaration was admitted or left out when it was built, so a
 * command gated off at the start stays absent until a tree is built again, which a REPL
 * does for every line it reads. An app that polls for changes calls this with what it learns.
 *
 * @param name - A declared feature.
 * @param value - On or off.
 * @throws If `value` is not a boolean, or the name is not declared.
 */
export declare function setFeature(name: FeatureName, value: boolean): void;
/**
 * Every declared feature and what it is now. For the app's own code -- a debug screen, a
 * log line at startup -- and never for something an end user reads.
 *
 * @returns The features, in declaration order.
 */
export declare function listFeatures(): FeatureInfo[];
/**
 * Declares a reusable set of options, keeping the literal types of what it was
 * given.
 *
 * At runtime this hands back exactly what it was handed. It exists for the types,
 * and for one thing a bare object literal loses: `const g = { '--port <n>': {
 * type: 'int' } }` widens `type` to `string`, and once it is `string` nothing can
 * tell that `--port` produces a number. A `const` type parameter keeps it `'int'`,
 * so a group stays worth inferring from wherever it ends up.
 *
 * A group is a value, so it goes wherever options go -- on the schema, on a
 * command, or spread into a command's own list:
 *
 * ```js
 * const global = options({
 *   '-v, --verbose': 'Say more',
 *   '--port <n>': { type: 'int', default: 8080 },
 * });
 *
 * await main({
 *   schema: {
 *     options: global,
 *     commands: {
 *       build: command({
 *         options: { '-w, --watch': 'Rebuild on change' },
 *         run({ argv }) {
 *           argv.watch;    // boolean
 *           argv.verbose;  // unknown -- declared above this command, not here
 *         },
 *       }),
 *     },
 *   },
 * });
 * ```
 *
 * Declaring a group on the schema is enough for every command to *resolve* those
 * options -- they resolve across the whole context chain -- but not for a command
 * to have their types, because a command is typed at its own `command()` call and
 * nothing there knows where in the tree it will be mounted. A command that wants
 * them typed declares them, by spreading the group into its own options:
 *
 * ```js
 * options: { ...global, '-w, --watch': 'Rebuild on change' }
 * ```
 *
 * which types `argv.verbose` as `boolean`, at the cost of the command owning a
 * declaration of its own: it shadows the one above it, and help lists it among the
 * command's options rather than under "Global options".
 *
 * @param decl - The options, keyed by format string.
 * @returns The same object.
 */
export declare function options<const T extends OptionDeclarations>(decl: T): T;
/**
 * The default error renderer: the message, or the error serialized in the
 * format argv selected.
 *
 * A `CLIError` is a failure somebody reported on purpose, and its message is the
 * user-facing text: printed alone, with no stack. A Node system error -- a string
 * `code` and a string `syscall`, `ENOENT` and `EACCES` -- is printed the same way,
 * its message escaped because it quotes the person's path: it is the file system
 * refusing what they asked for, which is not the author's bug to hide. Anything
 * else is a **crash**,
 * and what a crash prints depends on how the program runs (`Settings.crashes`): a
 * styled stack from source, one generic line when built. The whole error, stack
 * and all, is logged through the debug logger either way, so `DEBUG=sigil:error`
 * brings it back when a stack is actually wanted.
 *
 * ## The third form through the seam that already had two
 *
 * `report.ts` in the toolchain keeps a two-forms discipline -- a laid-out form
 * for a terminal and one line per record for a pipe -- and a serialized error
 * is a third form through the same seam rather than a new mechanism. The reason
 * it has to exist at all is the one the whole feature rests on: a script that
 * gets JSON on success and a rendered message on failure cannot be scripted
 * against, so the two forms of a run's answer have to come out of one
 * selection. The exit code still carries the verdict.
 *
 * It reads the format off the state, which is what makes it work for a parse
 * error too: `--json` on a command that was not given a required option is a
 * failure the user asked to receive as JSON, and `Missing required options:
 * --port` comes out as a payload.
 *
 * ## Where the seam is, measured rather than described
 *
 * `detectFormat()` runs after argv has been **walked** and before it is
 * **judged**, which is the window `afterParse` is documented for -- so which
 * side of the seam a parse error falls on is which of those two it came out of,
 * and it is not the side the first version of this comment claimed. Measured on
 * the one it named: `--port eight` on an `int` is `Invalid integer: eight` as a
 * **plain line**, in either token order, because a value its type rejects
 * throws while argv is being read and nothing had yet said which format.
 * `Missing required options` and `Unexpected argument "extra"` are both
 * payloads, because those are judgements.
 *
 * Which is the same boundary the help rule already draws in the same place:
 * help wins over a *missing* required option, and an invalid value "failed on
 * the way in, while argv was being read, and there was never a question to
 * answer". Moving `detectFormat()` earlier would not close it -- the throw is
 * inside the pass that reads the option, so there is no earlier point that has
 * both the token and a settled chain. Recorded rather than guarded, because
 * what it costs is a plain line where a script wanted a payload and the
 * **exit code still carries the verdict**, which is the half a script keys on.
 *
 * A serializer that throws on the payload falls back to the message rather
 * than replacing the error with its own: a broken serializer must not cost the
 * reader the error they actually needed. That fallback is this function's own
 * rather than `errorHandler()`'s, and the reason is reachability: this is
 * exported for a caller to wrap, so `decorate(renderError(err, ctx))` has to
 * get text rather than a throw -- and `errorHandler()`'s catch falls back to
 * *this* function, so without one here a broken serializer would throw twice
 * and escape the error path entirely.
 *
 * This is also the extension point for richer rendering: pass a replacement as
 * `ErrorHandlerOptions.render` (or wrap this one) to add a usage line and
 * color. The renderer is handed the `ParseState` on `ctx`, when parsing got far
 * enough to produce one, which is where the matched command -- and therefore
 * the usage line to print -- comes from.
 *
 * @param err - The thrown value.
 * @param ctx - What the error path knows, which is where the selected format
 * comes from. Absent, or carrying no format, gives the message.
 * @returns The text to write to stderr.
 */
export declare function renderError(err: unknown, ctx?: ErrorContext): string;
/**
 * Resolves the process exit code an error asks for.
 *
 * An `exitCode` property is honored when it is an integer in the range a
 * process exit code can actually carry. An explicit `0` is honored too: that
 * is how a future `--help` short-circuit exits cleanly. Anything else -- a
 * string, a float, out of range, a getter that throws -- falls back.
 *
 * @param err - The thrown value.
 * @param fallback - The code to use when the error does not name a valid one.
 * @returns The exit code to set.
 */
export declare function errorExitCode(err: unknown, fallback?: number): number;
/**
 * Renders an error for the person running the CLI and sets the process exit
 * code. This is the single place `main()` turns a thrown value into output.
 *
 * It never calls `process.exit()` -- it sets `process.exitCode` so buffered
 * stdout still flushes.
 *
 * @param err - The thrown value.
 * @param opts - Rendering options: the `render` extension point, the
 * `ParseState` to hand it, and the stream to write to.
 */
export declare function errorHandler(err: unknown, opts?: ErrorHandlerOptions): void;
/**
 * Extracts a user-facing message from anything that can be thrown.
 *
 * Parser errors are plain `Error`s whose messages are written for the person
 * running the CLI, so the message is all that is wanted. Everything else --
 * a thrown string, a plain object, `null` -- still has to render as something
 * rather than crash the code that is reporting it, which is what the inline
 * `err instanceof Error ? err.message : String(err)` did for an object with no
 * prototype: `String(Object.create(null))` is a `TypeError`, thrown from
 * inside the `catch` that was handling the first one.
 *
 * @param err - The thrown value.
 * @returns A single-line-ish message, never empty.
 */
export declare function errorMessage(err: unknown): string;
/**
 * Which kind of usage error it is. Stable, and not translated: a message is
 * rendered in the reader's locale, and a script or a `beforeError` hook
 * branches on this instead.
 *
 * - `unknown-option`: an option nothing declared, with `allowUnknownOptions: false`,
 *   or one that exists but is refused where it is typed (`completion --live` inside
 *   a host's `commandLine()`).
 * - `unknown-command`: a command name that did not resolve, as in `help buidl`.
 * - `unexpected-argument`: a positional with nothing to take it.
 * - `extra-arguments`: what follows `--`, where that is not allowed.
 * - `missing-value`: an option that takes a value, given none.
 * - `missing-argument`: a required argument that was not given.
 * - `missing-option`: a required option that was not given.
 * - `invalid-value`: a value its data type rejects, or one outside `choices`.
 * - `unsupported-format`: an output format the command does not present.
 */
type UsageErrorCode = "extra-arguments" | "invalid-value" | "missing-argument" | "missing-option" | "missing-value" | "unexpected-argument" | "unknown-command" | "unknown-option" | "unsupported-format";
/**
 * What the user typed was not something the app can run.
 *
 * A `CLIError` of the kind about argv, with a closed `code` and the exit code
 * `2`. Thrown by the parser for every problem with argv, and by an app's own
 * `transform` or `run()` that wants the same treatment: the message alone is
 * rendered, with no stack. Anything that is _not_ a `CLIError` -- a `TypeError`
 * out of `run()`, an invalid schema -- is a defect in the program rather than in
 * how it was invoked, and is reported as a crash.
 *
 * `exitCode` is an ordinary property, so a hook can change what one exits with.
 */
export declare class UsageError extends CLIError {
  /** Which kind of usage error this is. */
  readonly code: UsageErrorCode;
  /**
   * @param message - What to tell the user, already translated.
   * @param code - Which kind of usage error it is.
   * @param options - A `cause`, when the error wraps another.
   */
  constructor(message: string, code: UsageErrorCode, options?: {
    cause?: unknown;
  });
}
/**
 * Parses argv against the schema and runs the command that wins.
 *
 * Resolves with a {@link RunResult}, which says how the run went without a caller reading
 * `process.exitCode` -- one value every concurrent call shares:
 *
 * - `{ ok: true, value }` when the command's `run()` returned, with `value` as it
 *   returned it;
 * - `{ ok: true, value: undefined }` when it returned nothing, or when no command ran
 *   because argv asked for `--help` or `--version`, or named a namespace;
 * - `{ ok: false, error }` after an error was handled, with `error` the one the
 *   `beforeError` hooks left, which is the one that was rendered.
 *
 * Errors thrown by `parse()` or by the command's `run()` are rendered by
 * `errorHandler()` -- the message, no stack trace -- and turned into a
 * non-zero `process.exitCode`; `main()` then resolves rather than rejecting. A
 * bin script is the expected caller, so failing loudly through an unhandled
 * rejection is the wrong default. Set `settings.errorHandler` to `false` to
 * have the error rethrown instead, or to a function to render it yourself.
 *
 * @param opts - The app options.
 * @returns What the run came to.
 */
export declare function main(opts?: AppOptions): Promise<RunResult>;
export { AfterRunHook, AfterRunHookData, AnyCommand, AppOptions, ArgDataType, Argument, BeforeErrorHook, CLIError, type CLIErrorOptions, Command, CommandExample, CommandHook, CommandHookData, CommandHooks, CommandLoader, CommandRunHandler, CompleteContext, CompleteEntry, CompleteSource, DataType, DescThunk, ErrorContext, ErrorHandler, ErrorHandlerOptions, ErrorRenderer, ErrorState, ExtensionDeclaration, ExtensionKind, type FeatureConfig, type FeatureDecider, type FeatureDeclaration, type FeatureInfo, type FeatureName, type FeatureNames, type FeatureSource, HelpHook, HelpHookData, HelpRenderContext, HelpRenderer, HelpRequest, HelpSection, HelpSections, Internal, InternalArgument, InternalArgumentBase, InternalCommand, InternalCommandBase, InternalOption, InternalOptionBase, InternalState, MountedExtension, Option, OptionDataType, OptionDeclarations, OutputFormat, ParseState, ParsedBase, ParsedCommand, ParsedExtra, ParsedOption, ParsedPassthrough, ParsedType, ParsedUnknown, ParsedUnknownOption, ParsedValue, RunResult, Schema, SchemaHook, SerializedError, Settings, SkippedExtension, type Split, SubcommandLoadedHook, SubcommandLoadedHookData, TopicSeparator, Transformer, type Unfinished, type UsageErrorCode, type Word, type WordAt, type WordQuote };