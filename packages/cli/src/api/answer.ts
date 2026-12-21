/**
 * What `sigil api` and the `api_lookup` tool of `sigil mcp` answer, and how each is
 * written down (SIG-1274, SIG-1353).
 *
 * The command and the tool are two doors onto one function: a question is a name -- where
 * does `createResource` live -- or a subpath -- what does `./components` export -- and
 * the answer is data, which the command presents in a format and the tool returns as
 * structured content beside the same text. Neither has a lookup of its own, so they
 * cannot come to disagree about which package answered or what it says.
 */

import {
  listSubpath,
  lookup,
  resolveSigil,
  subpathQuery,
  suggestName,
  suggestSubpath,
  type ApiDeclaration,
  type ApiSubpath,
} from './lookup.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';

/** The lines of a section's text the text form shows before pointing at `--json`. */
const SECTION_LINES = 30;

/** Which `@ttylabs/sigil` answered, as an answer carries it. */
export interface AnsweredBy {
  readonly directory: string;
  readonly name: '@ttylabs/sigil';
  readonly source: 'project' | 'toolchain';
  readonly version: string;
}

/** Where a name is, what it is declared as and what documents it. */
export interface NameAnswer {
  readonly declarations: readonly ApiDeclaration[];
  readonly name: string;
  readonly ok: true;
  readonly package: AnsweredBy;
}

/** What a subpath exports. */
export interface SubpathAnswer extends ApiSubpath {
  readonly ok: true;
  readonly package: AnsweredBy;
}

/** A name or a subpath that is not there, with the nearest one that is. */
export interface Miss {
  readonly error: string;
  readonly name: string;
  readonly ok: false;
  readonly package: AnsweredBy;
  readonly suggestion: string | null;
}

/** Everything a question can be answered with. */
export type Answer = NameAnswer | SubpathAnswer | Miss;

/** What there is to ask a question of. */
export interface Question {
  /** Whether the toolchain's own copy answers where `dir` and the working directory have none. */
  readonly fallback: boolean;
  /** Where `@ttylabs/sigil` is resolved from. */
  readonly from: string;
  /** A name or a subpath. */
  readonly query: string;
  /** Whether the JSDoc of a declaration's members stays in its signature. */
  readonly comments?: boolean;
}

/** No `@ttylabs/sigil` to ask: a failure of the setup and not of the question. */
export class NoSigilError extends Error {}

/**
 * Answers one question.
 *
 * @param question - What to look up, and where from.
 * @returns The answer, which is a {@link Miss} for a name or a subpath that is not exported.
 * @throws {NoSigilError} Where no `@ttylabs/sigil` is reachable.
 */
export function answer(question: Question): Answer {
  const sigil = resolveSigil(question.from, question.fallback);
  if (sigil === undefined) {
    throw new NoSigilError(
      question.fallback
        ? 'Cannot find @ttylabs/sigil from here or from the toolchain. Run this in an app that depends on it, or pass --dir.'
        : `Cannot find @ttylabs/sigil from ${escapeControls(question.from)}. Pass the directory of an app that depends on it.`
    );
  }
  const where: AnsweredBy = {
    directory: sigil.directory,
    name: '@ttylabs/sigil',
    source: sigil.source,
    version: sigil.version,
  };
  const from = sigil.source === 'project' ? 'installed' : "the toolchain's";

  const subpath = subpathQuery(question.query);
  if (subpath !== undefined) {
    const listed = listSubpath(sigil.directory, subpath);
    if (listed !== undefined) {
      return { ...listed, ok: true, package: where };
    }
    const suggestion = suggestSubpath(sigil.directory, subpath);
    return {
      error: `No subpath "${escapeControls(question.query)}" in ${from} @ttylabs/sigil ${sigil.version}.${
        suggestion === undefined ? '' : ` Did you mean "${suggestion}"?`
      }`,
      name: question.query,
      ok: false,
      package: where,
      suggestion: suggestion ?? null,
    };
  }

  const found = lookup(sigil.directory, question.query, { comments: question.comments === true });
  if (found.length > 0) {
    return { declarations: found, name: question.query, ok: true, package: where };
  }
  const suggestion = suggestName(sigil.directory, question.query);
  return {
    error: `No export named "${escapeControls(question.query)}" in ${from} @ttylabs/sigil ${sigil.version}.${
      suggestion === undefined ? '' : ` Did you mean "${suggestion}"?`
    }`,
    name: question.query,
    ok: false,
    package: where,
    suggestion: suggestion ?? null,
  };
}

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

/** The text form of a subpath's exports: a line each, the kind and its first sentence. */
function describeSubpath(found: SubpathAnswer): string {
  const width = Math.max(0, ...found.exports.map((one) => one.name.length));
  return [
    `${found.subpath} (${found.exports.length} exports)`,
    `import: ${found.import}`,
    '',
    ...found.exports.map((one) =>
      `${one.name.padEnd(width)}  ${one.kind.padEnd(5)}${one.summary === null ? '' : `  ${one.summary}`}`.trimEnd()
    ),
  ].join('\n');
}

/**
 * The text form of an answer that found something.
 *
 * @param found - The answer.
 * @returns What the command prints and the tool returns as text.
 */
export function renderAnswer(found: NameAnswer | SubpathAnswer): string {
  const from = found.package.source === 'project' ? 'installed' : "the toolchain's";
  const body =
    'declarations' in found
      ? found.declarations.map((one) => describe(found.name, one)).join('\n\n---\n\n')
      : describeSubpath(found);
  return `@ttylabs/sigil ${found.package.version} (${from} copy, ${found.package.directory})\n\n${body}\n`;
}
