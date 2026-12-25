/**
 * `sigil api <name>`: look an export of the installed `@ttylabs/sigil` up.
 *
 * "Which subpath exports `createResource`, and what does it take?" is the question an
 * agent asks most, and the website answers it for whichever version the site is on.
 * This answers it for the one the app has: where the name lives, its signature from that
 * entry's `.d.mts`, its JSDoc, and the section of the README or a guide that shows it.
 * The reading is `src/api/`'s -- the same reader `test/api-surface.test.ts` holds the
 * runtime to -- and this is only what a command does around it. An argument that starts
 * with `.` or `@` is a subpath (`sigil api ./components`) and lists what it exports. The
 * `api_lookup` tool of `sigil mcp` asks the same `answer()`.
 *
 * ## Which `@ttylabs/sigil`, and the answer says
 *
 * It is the one the app resolves: from the working directory, or from `--dir`, and
 * failing that the toolchain's own, since `@ttylabs/sigil` is the toolchain's peer.
 * Every answer names the version and where it came from, because an answer for the
 * wrong version is the one failure the reader cannot see.
 *
 * ## It returns data, and a format presents it
 *
 * `format: true` gives it `--json` and `--format`, as `check` has, over what `run()`
 * returns. A name that is not exported is a report with `ok: false` and the exit code
 * `1` in a format -- set here and not thrown, since a thrown error leaves through the
 * serializer's error form and takes the body with it -- and a `CLIError` in the text
 * form. Either way it carries a "did you mean" from `@ttylabs/sigil/suggest`, so an
 * agent that misspelled a name is told the right one rather than guessing again.
 *
 * ## Loaded on demand
 *
 * The module reads declarations with `oxc-parser`, a native binary, so the schema
 * declares `api` with a `desc` and a `load` like `check` and `sigil --version` does not
 * pay for a parser.
 */

import { answer, NoSigilError, renderAnswer } from '../api/answer.ts';
import { CLIError, command, type AnyCommand } from '@ttylabs/sigil';
import { writeOut } from '@ttylabs/sigil/output';

/**
 * Annotated rather than inferred, which `--isolatedDeclarations` requires of a
 * default export.
 */
const api: AnyCommand = command({
  args: [
    {
      desc: 'An export of @ttylabs/sigil (a function, a constant, an interface or a type alias), or a subpath such as ./components to list what it exports',
      name: '<name>',
    },
  ],
  desc: 'Look an export of the installed @ttylabs/sigil up, or list a subpath: its subpath, signature and docs',
  examples: [
    {
      label: 'Find which subpath exports a name, and what it takes',
      text: 'sigil api createResource',
    },
    { label: 'List what a subpath exports', text: 'sigil api ./signals' },
    {
      label: "Keep the notes on an interface's members",
      text: 'sigil api WhichOptions --comments',
    },
    { label: 'Answer as data, for an agent or a script', text: 'sigil api which --json' },
  ],
  // it reads the installed package and writes nothing
  idempotent: true,
  format: true,
  options: {
    '--comments': {
      desc: 'Keep the JSDoc of the members inside the signature, where it describes them',
      type: 'bool',
    },
    '--dir [dir]': {
      desc: 'Resolve @ttylabs/sigil from here instead of the working directory',
    },
  },

  readOnly: true,

  run({ argv, format }) {
    const name = String(argv.name);
    let answered;
    try {
      // an explicit --dir is a request for that directory's copy, and says so when it has none
      // rather than answering for another one
      answered = answer({
        comments: argv.comments === true,
        fallback: argv.dir === undefined,
        from: String(argv.dir ?? '.'),
        query: name,
      });
    } catch (err) {
      throw err instanceof NoSigilError ? new CLIError(err.message) : err;
    }

    if (!answered.ok) {
      if (format === undefined) {
        throw new CLIError(answered.error);
      }
      process.exitCode = 1;
      return answered;
    }
    if (format !== undefined) {
      return answered;
    }
    writeOut(renderAnswer(answered));
  },
});

export default api;
