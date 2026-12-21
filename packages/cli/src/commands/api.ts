/**
 * `sigil api <name>`: look an export of the installed `@ttylabs/sigil` up.
 *
 * "Which subpath exports `createResource`, and what does it take?" is the question an
 * agent asks most, and the website answers it for whichever version the site is on.
 * This answers it for the one the app has: where the name lives, its signature from that
 * entry's `.d.mts`, its JSDoc, and the section of the README or a guide that shows it.
 * The reading is `src/api/`'s -- the same reader `test/api-surface.test.ts` holds the
 * runtime to -- and this is only what a command does around it.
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

import { lookup, resolveSigil, suggestName, type ApiDeclaration } from '../api/lookup.ts';
import { CLIError, command, type AnyCommand } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { writeOut } from '@ttylabs/sigil/output';

/** The lines of a section's text the text form shows before pointing at `--json`. */
const SECTION_LINES = 30;

/** The text form of one declaration. */
function describe(name: string, found: ApiDeclaration): string {
  const lines = [
    `${name} (${found.kind})`,
    ...found.imports.map(
      (specifier, index) => `${index === 0 ? 'import' : '  also'}: ${specifier}`
    ),
  ];
  if (found.doc !== null) {
    lines.push('', found.doc);
  }
  if (found.signature !== null) {
    lines.push('', found.signature);
  }
  if (found.declaredAs !== null) {
    lines.push('', `(the package's declaration file names it \`${found.declaredAs}\`)`);
  }
  if (found.sections.length > 0) {
    lines.push('', 'Documented in:');
    for (const section of found.sections) {
      lines.push(`  ${[section.page, ...section.trail].join(' > ')}`);
    }
    const first = found.sections[0]!.text.split('\n');
    lines.push('', ...first.slice(0, SECTION_LINES));
    if (first.length > SECTION_LINES) {
      lines.push(`... ${first.length - SECTION_LINES} more lines; --json has the whole section`);
    }
  }
  return lines.join('\n');
}

/**
 * Annotated rather than inferred, which `--isolatedDeclarations` requires of a
 * default export.
 */
const api: AnyCommand = command({
  args: [
    {
      desc: 'An export of @ttylabs/sigil: a function, a constant, an interface or a type alias',
      name: '<name>',
    },
  ],
  desc: 'Look an export of the installed @ttylabs/sigil up: its subpath, signature and docs',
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
    // an explicit --dir is a request for that directory's copy, and says so when it has none
    // rather than answering for another one
    const sigil = resolveSigil(String(argv.dir ?? '.'), argv.dir === undefined);
    if (sigil === undefined) {
      throw new CLIError(
        argv.dir === undefined
          ? 'Cannot find @ttylabs/sigil from here or from the toolchain. Run this in an app that depends on it, or pass --dir.'
          : `Cannot find @ttylabs/sigil from ${escapeControls(String(argv.dir))}. Pass the directory of an app that depends on it.`
      );
    }
    const where = {
      directory: sigil.directory,
      name: '@ttylabs/sigil',
      source: sigil.source,
      version: sigil.version,
    };
    const from = sigil.source === 'project' ? 'installed' : "the toolchain's";

    const found: ApiDeclaration[] = lookup(sigil.directory, name, {
      comments: argv.comments === true,
    });
    const suggestion = found.length === 0 ? suggestName(sigil.directory, name) : undefined;

    if (found.length === 0) {
      const message = `No export named "${escapeControls(name)}" in ${from} @ttylabs/sigil ${sigil.version}.${
        suggestion === undefined ? '' : ` Did you mean "${suggestion}"?`
      }`;
      if (format === undefined) {
        throw new CLIError(message);
      }
      process.exitCode = 1;
      return { error: message, name, ok: false, package: where, suggestion: suggestion ?? null };
    }

    if (format !== undefined) {
      return { declarations: found, name, ok: true, package: where };
    }
    writeOut(
      `@ttylabs/sigil ${sigil.version} (${from} copy, ${sigil.directory})\n\n${found
        .map((one) => describe(name, one))
        .join('\n\n---\n\n')}\n`
    );
  },
});

export default api;
