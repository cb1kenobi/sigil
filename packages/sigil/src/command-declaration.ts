import type { InferArgv } from './infer.js';
import type {
  Argument,
  CommandExample,
  CommandHooks,
  CommandLoader,
  CommandRunHandler,
  DescThunk,
  HelpRenderer,
  ExtensionDeclaration,
  FeatureName,
  OptionDeclarations,
  AnyCommand,
} from './types.js';

/*
 * Not exported from the package (SIG-1237). `types.ts` is re-exported whole, so a type
 * that is only there because `command()`'s parameter is it cannot sit in that file and
 * stay out of the root; `Command` is the type an app writes, and extends this.
 */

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
export interface CommandDeclaration<
  O extends OptionDeclarations = OptionDeclarations,
  A extends readonly (string | Argument)[] = readonly (string | Argument)[],
  Args = readonly (string | Argument)[],
  // The default is the conditional `Command.options` uses. `command()` passes `O` on the
  // constituent it infers from, because 5.0 does not read a `const` type parameter
  // through that conditional, and 5.0 through 5.2 lose the literal when that constituent
  // is intersected with the wide map (SIG-1168).
  Options = 0 extends 1 & O ? OptionDeclarations : O,
> {
  [key: string]: unknown; // custom data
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
  // `any` is what `AnyCommand` instantiates, and an `any` here is a contextual type for
  // nothing: a bare command under `Schema.commands` would give an unannotated
  // `transform` parameter no type (SIG-1136). The default of `Options` is that check.
  // `command()` passes `O` itself on the constituent it infers from, so a `const` type
  // parameter is not behind it. The other constituent intersects the wide map, which
  // keeps an explicit `command<O>` checking this property against `O`. An explicit
  // `command<any>` is checked by an intersection on the whole parameter, because
  // `any` here absorbs the other constituent (SIG-1168).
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
