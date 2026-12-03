import { main, type ParseState, type Schema } from '@ttylabs/sigil';
import { CLIError, errorHandler, escapeControls } from '@ttylabs/sigil/error-handler';
import { guardOutput, writeOut } from '@ttylabs/sigil/output';
import { readFileSync } from 'node:fs';

/**
 * The toolchain's version, read from its own manifest.
 *
 * Read rather than inlined at build time so a globally linked checkout reports
 * what is actually on disk. Read rather than `require`d because the manifest is
 * wanted once and the module cache would hold it for the life of the process.
 *
 * `../package.json` resolves from both `src/index.ts` and the built
 * `dist/index.mjs` because both sit exactly one directory below the package
 * root. That symmetry is load-bearing: moving either entry a level deeper
 * breaks this for one of them and not the other, which is the kind of thing
 * only the published package would notice.
 */
export function version(): string {
  const manifest = new URL('../package.json', import.meta.url);
  return JSON.parse(readFileSync(manifest, 'utf-8')).version as string;
}

/**
 * Reports what the operating system refused as the failure it is.
 *
 * `EACCES`, `ENOENT` and `EEXIST` out of a command that was writing where it was
 * told to are the environment saying no, and the sentence is the whole of what
 * the person running `sigil` needs -- where the same error out of a bug would be
 * a crash, which a built toolchain prints as one generic line. Node tags every
 * system error with a string `code` and a string `syscall`, and nothing else
 * does, which is what tells them apart. Anything else is left alone, so a
 * `TypeError` in the toolchain is still a crash.
 *
 * The message is escaped whole, as `escaped()` escapes a bundle's: it quotes
 * a path, and the path is the user's.
 *
 * @param err - What was thrown.
 * @returns A `CLIError` for a system error, otherwise nothing.
 */
function reportSystemError(err: unknown): CLIError | undefined {
  if (!(err instanceof Error) || err instanceof CLIError) {
    return undefined;
  }

  const { code, syscall } = err as { code?: unknown; syscall?: unknown };
  return typeof code === 'string' && typeof syscall === 'string'
    ? new CLIError(escapeControls(err.message), { cause: err, code })
    : undefined;
}

/**
 * The toolchain's command schema.
 *
 * Declared here rather than inside `run()` so tests can parse against it
 * without going through a process, and so the filesystem router (M2-74) has
 * something to replace rather than something to invent.
 */
export function schema(): Schema {
  return {
    name: 'sigil',
    // the function rather than the string: reading the manifest eagerly is a
    // file read on every run, and `sigil build` replaces this with the literal
    // it read at build time anyway
    version,
    // The commands are the files in `src/commands/`, which is what SIG-74 is
    // for and what `sigil build` reads out of an app. `baseDir` is what makes
    // './commands' mean *this* directory rather than the one the user was
    // standing in.
    //
    // No `commands.json` beside them: `sigil build` lifts the descriptions
    // out of those modules and bakes them into the tree it generates, which
    // is the same lift a hand-run script used to do here. Running from source
    // lists by name alone until a module is loaded, which is what an unbuilt
    // filesystem tree does without one -- and writing one would be every
    // description said twice, for a toolchain whose users only run it built.
    baseDir: import.meta.dirname,
    commands: './commands',

    // A typo is refused rather than taken as a value: `--lint` and `--js` were
    // renamed, and an old script that still said either got the default, exit 0
    // and nothing said. On the schema rather than in a `main()` call, because the
    // built executable is generated -- it calls `main({ schema })` and never
    // reaches `run()` -- so a setting passed there refused in `node src/sigil.ts`
    // and nowhere that is shipped. The schema is what the build carries across.
    // No command here reads an option it did not declare, which was checked rather
    // than assumed: see "The toolchain refuses unknown options" in AGENTS.md
    settings: { allowUnknownOptions: false },

    // what the file system refused is reported rather than crashed on, for every
    // command at once (SIG-602)
    hooks: { beforeError: reportSystemError },
  };
}

/**
 * Whether argv is nothing but a request for the version.
 *
 * `sigil --version` has no use for the command tree, and since the toolchain
 * started routing its own commands off the filesystem it was paying for one:
 * building the schema reads `src/commands/` and pulls the route reader onto the
 * startup path, which is about 4ms to answer a question that needs neither.
 * Answered before the schema is built rather than after the parse, which is
 * where `run()` used to ask.
 *
 * Deliberately narrow: the *whole* of argv, rather than the flag appearing
 * anywhere in it. Every other spelling is a question with a second half, and
 * the parser already answers those in ways a scan here would have to reproduce
 * to avoid changing -- `--help --version` is help, because help outranks
 * everything; `check --version` runs `check`; `--version extra` is an error
 * about `extra`. Reproducing that is writing a second parser, and a second
 * parser that disagrees with the first is worse than four milliseconds.
 *
 * @param argv - The arguments.
 * @returns Whether to answer with the version and nothing else.
 */
function isVersionOnly(argv: readonly string[]): boolean {
  return argv.length === 1 && (argv[0] === '-v' || argv[0] === '--version');
}

/**
 * Runs the toolchain.
 *
 * `--version` is answered from the returned state rather than from an
 * `afterParse` hook: that hook fires at the end of the argv walk, before
 * `processOptions()` writes anything, so `state.argv` is still empty inside it.
 *
 * A run that named no command gets the help screen. A CLI that is all
 * subcommands has nothing to do without one, and printing nothing at all is the
 * one answer that tells the reader neither what went wrong nor what is
 * available. It exits zero and writes to stdout, the same as `--help`: being
 * asked what the program does and answering is not a failure, and the two
 * spellings of that question should not differ in where the answer goes.
 *
 * @param argv - Arguments, defaulting to the process's.
 * @returns Whatever `main()` resolves with.
 */
export async function run(argv?: string[]): Promise<ParseState | unknown> {
  if (isVersionOnly(argv ?? process.argv.slice(2))) {
    // answered before `main()` exists, which is what puts the guard on the streams
    // for every other run (SIG-538)
    guardOutput();
    try {
      writeOut(`${version()}\n`);
    } catch (err) {
      // `main()` renders what a command throws, and this is answered before it
      // exists: a cut-off version is still an error somebody should be told about
      errorHandler(err);
    }
    return undefined;
  }

  // everything else is the schema's: `--version`, and the help screen a run
  // that named no command gets, are both `main()`'s now rather than this
  // wrapper's. That is what makes `node src/sigil.ts` and `node dist/sigil.mjs`
  // the same program -- `sigil build` generates the executable and calls
  // `main()` itself, so whatever a bin did around it was not in the bundle
  return main({ argv, schema: schema() });
}
