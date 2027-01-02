import { r as LineLexer, t as HighlightSpan } from "./token-abc79e87.mjs";
/** A language `highlightCode()` reads, by the name it is filed under. */
type CodeLanguage = "diff" | "js" | "json" | "markdown" | "sh" | "ts" | "yaml";
/** Every language `highlightCode()` reads. */
declare const CODE_LANGUAGES: readonly CodeLanguage[];
/**
 * The language a name stands for, if it is one `highlightCode()` reads.
 *
 * Case does not matter and space around the name is ignored, so a fence opened with
 * three backticks and `TypeScript` is read as `ts`. A name it does not know is
 * `undefined` rather than a guess: a highlighter that guessed would colour a block
 * of prose as though it were code.
 *
 * @param name - A language name, an alias, or a file extension without its dot.
 * @returns The language, or `undefined`.
 */
declare function codeLanguage(name: string | undefined): CodeLanguage | undefined;
/** `highlightCode()`: a whole value in, spans out, and the same a line at a time as `lines`. */
interface CodeHighlighter {
  (code: string, lang?: string): HighlightSpan[];
  /** The same answer a line at a time, for the languages that can give it. */
  readonly lines: LineLexer;
}
/**
 * Says which stretches of some code are which tokens, in the shape every highlight
 * seam takes.
 *
 * The tokens are the seven every highlighter emits -- `comment`, `function`,
 * `invalid`, `keyword`, `number`, `string` and `type` -- and `constant`, `regexp`,
 * `property` and `variable` for code, `heading`, `link` and `code` for Markdown, and
 * `inserted`, `deleted`, `meta` and `hunk` for a patch. Each of those draws in a
 * role, which `TOKEN_ROLE` says, so the theme colours the code; `emphasis` and
 * `strong` in Markdown draw in none and are there for an app's sheet.
 *
 * A language it does not know -- or none -- answers with no spans, which every seam
 * draws as code nobody highlighted.
 *
 * @param code - The code.
 * @param lang - Its language: a name `codeLanguage()` knows.
 * @returns The spans, in order, none overlapping.
 */
declare const highlightCode: CodeHighlighter;
export { highlightCode as a, codeLanguage as i, CodeHighlighter as n, CodeLanguage as r, CODE_LANGUAGES as t };