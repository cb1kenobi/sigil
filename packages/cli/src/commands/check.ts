/**
 * `sigil check`: read an app and say what is wrong with it.
 *
 * Everything `sigil build` has to know before it can bundle anything -- does
 * the app type-check, does its command tree resolve, and can every description
 * be read statically -- asked on its own and reported. It is the fast inner
 * loop `tsc --noEmit` and `astro check` are, and it stays that now that
 * building exists rather than being a placeholder for it: `build` runs the same
 * pass through `_inspect.ts`, so a failure here is a failure there and the two
 * cannot come to disagree about what a valid app is.
 *
 * ## It reports rather than refuses
 *
 * A description nobody could read is a `warning`: the command keeps exactly the
 * help it would have had unbundled, which is none until its module loads. A
 * type error, a module with no default export, a directory two routes both
 * claim -- those are errors, because each is an app that would be wrong once
 * built. `isFatal()` is what decides, in one place, so `check` and `build`
 * cannot disagree about what stops a build either.
 *
 * ## It returns data, and a format presents it
 *
 * `format: true` is what gives it `--json` and `--format`, and the report is
 * what `run()` returns: `checkReport()` is the data, and the serializer is the
 * framework's. Without a format selected the same diagnostics are drawn on
 * stderr exactly as they were. With one selected stdout belongs to the
 * serializer, so the report is not also drawn -- the body is the report, once --
 * and the exit code is the text form's:
 * `1` when anything is fatal, which is set here and not thrown, because a
 * thrown error leaves through the serializer's error form and takes the body
 * with it.
 *
 * ## Why the module is loaded rather than declared inline
 *
 * The schema declares `check` with a `desc` and a `load`, which is the same
 * shape `sigil build` generates for an app's own commands -- and the reason is
 * the one the build exists for. This module pulls in `oxc-parser`, which is a
 * native binary; leaving it on the startup path would make `sigil --version`
 * pay for a parser it never uses. The `desc` sits on the placeholder so that
 * `sigil --help` can describe the command without loading any of that, which is
 * precisely the problem the static `desc` lift solves for an app.
 */

import { writeSummary } from '../report.ts';
import {
  appRuns,
  assertBuildable,
  checkConfig,
  checkExtensionKey,
  checkReport,
  commandsFound,
  failure,
  inspect,
  printTree,
  reportDiagnostics,
} from './_inspect.ts';
import { CLIError, command, type AnyCommand } from '@ttylabs/sigil';
import { resolve } from 'node:path';

/**
 * Annotated rather than inferred, which `--isolatedDeclarations` requires of a
 * default export. Nothing is lost by it: `command()` has already typed this
 * literal's own `run`, and a command loaded from a module is one whose `argv`
 * inference the schema above could not have seen into anyway.
 *
 * `AnyCommand` rather than `Command`, for the reason that type exists: a
 * command whose `run` takes a narrow `argv` is not assignable to one whose
 * `run` takes the wide default, because a function parameter is contravariant.
 */
const check: AnyCommand = command({
  args: [{ desc: "The app's root, defaulting to the working directory", name: '[dir]' }],
  desc: 'Check an app without building it',
  examples: [
    { label: 'Check the app in this directory', text: 'sigil check' },
    { label: 'See the commands it found, and the file behind each', text: 'sigil check --tree' },
    { label: 'Report as data, for CI or an agent', text: 'sigil check --json' },
    { label: 'Check an app in a monorepo from its root', text: 'sigil check apps/cli' },
  ],
  // it reads the app and reports, and writes nothing of its own -- `clean()` is
  // the build's -- so an agent may run it freely, and as often as it likes
  // (SIG-718). Measured rather than read: an app copied to a fresh directory is
  // byte for byte unchanged after a check. The one exception is the app's, not
  // this command's: it runs the app's own `tsc`, which writes a
  // `tsconfig.tsbuildinfo` where the app's tsconfig sets `incremental` or
  // `composite` -- a cache the app asked its compiler for, which its own
  // `type-check` script writes too. Found by review
  idempotent: true,
  // `--json` and `--format`, over what `run()` returns (SIG-1267)
  format: true,
  options: {
    '--bin [file]': {
      desc: 'Check the app as sigil build --bin would build it, with an executable of your own',
    },
    '--commands [dir]': {
      desc: "The app's command directory, when its entry does not say",
    },
    '--entry [file]': {
      desc: "The module declaring the app's schema, when the conventions find the wrong one",
    },
    '--tree': {
      desc: 'Print the command tree as it resolved. Not with --json or --format',
      type: 'bool',
    },
  },

  readOnly: true,

  run({ argv, format }) {
    // `--tree` writes a table to stdout, which a selected format owns: refused
    // before anything is read, rather than interleaving the two on one stream
    if (format !== undefined && argv.tree) {
      throw new CLIError(
        '--tree writes a table to stdout, where --json and --format write the report. Choose one: the command tree is not part of the report.'
      );
    }

    const inspected = inspect({
      checkOnly: true,
      commands: argv.commands as string | undefined,
      cwd: String(argv.dir ?? '.'),
      entry: argv.entry as string | undefined,
      ownBin: argv.bin !== undefined,
    });

    // `sigil.json` is part of the app, and `build` refuses a bad one -- so it is
    // reported with the rest rather than found out at the end of a build
    const found = {
      ...inspected,
      diagnostics: [
        ...inspected.diagnostics,
        ...checkConfig(inspected),
        ...checkExtensionKey(inspected),
      ],
    };

    const bin = argv.bin === undefined ? undefined : resolve(found.app.root, String(argv.bin));

    if (format !== undefined) {
      const report = checkReport(found);

      if (report.ok) {
        // after the verdict, as in the text form: a fatal diagnostic ends the run
        // before the `--bin` pairing is asked about
        assertBuildable(found, bin);
      } else {
        process.exitCode = 1;
      }

      return report;
    }

    if (argv.tree) {
      printTree(found.commands, found.app.root);
    }

    const counts = reportDiagnostics(found);

    if (counts.fatal) {
      throw failure(found, counts);
    }

    // what `build --bin` refuses beside this app, through the one function that decides it
    assertBuildable(found, bin);

    writeSummary(
      [
        ...appRuns(found.app),
        `${commandsFound(found)},`,
        // the verdict is the one run whose colour says something: a warning count
        // is the same yellow a warning line carries, and a clean app is green,
        // so the last word of a build log reads at a glance
        counts.warnings
          ? {
              class: 'cli-warning sigil-warn',
              text: `${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`,
            }
          : { class: 'cli-ok sigil-success', text: 'no problems found' },
      ],
      process.stderr
    );
  },
});

export default check;
