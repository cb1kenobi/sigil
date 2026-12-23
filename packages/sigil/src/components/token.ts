/**
 * The highlight seam: what a highlighter says, what it is turned into, and the
 * classes a token's cells carry.
 *
 * Every component that draws code -- `codeView()`, `markdown()`, `diff()`,
 * `TextArea()` and the prompts -- asks a `Highlighter` and reads the answer
 * through `tokensOf()`, and none of them needs the rest of `prompt.ts` to do it.
 * It was written there, so each of them imported the prompt stack to reach one
 * function (SIG-597). `prompt.ts` re-exports every name below, so none moved.
 */

import { escapeControls } from '../error-handler-entry.js';
import { PromptError } from './prompt-error.js';

/**
 * A stretch of a multiline value that a `highlight` hook says is a token.
 *
 * Offsets into the **whole value** rather than into one line, so a block comment
 * or a string that runs over a line break can be one span -- which a hook handed
 * one line at a time cannot say at all. A highlighter that does work line by line
 * is a `split('\n')` and a running offset away from this shape; one that needs
 * the lines above it has no way back from the other.
 */
export interface HighlightSpan {
  /** The offset the span ends before. */
  end: number;
  /** The offset the span starts at. */
  start: number;
  /**
   * What it is, which becomes the class `sigil-token-<token>` on the cells it
   * covers. `comment`, `function`, `invalid`, `keyword`, `number`, `string` and
   * `type` also draw in a role, so they are coloured with no stylesheet at all;
   * any other name is a hook for the app's own sheet. A letter, then letters,
   * digits and dashes.
   */
  token: string;
}

/**
 * Reads code one line at a time, carrying what a line leaves open to the next, so
 * that an edit costs the lines it changed and not the length of the value (SIG-382).
 *
 * What an editor does: lex from the first changed line, starting from the state the
 * line before it ended in, and stop as soon as a line ends in the state it ended in
 * before -- every line after it is then what it was. A text area drives one of these
 * when the `Highlighter` it was given carries it as `lines`; every other seam asks
 * for the whole value, as it always did.
 *
 * It is a protocol rather than a lexer's internals, so anything can implement it that
 * can say what it carries across a line break: a regular-expression lexer carries a
 * handful of flags, and a tree-sitter highlighter (SIG-380) carries a parse tree it
 * edits in place and answers with the spans of the lines asked about. `State` is
 * whatever the implementation likes, **immutable once returned**: the area keeps one
 * per line and hands the same one back after the line above it changed.
 */
export interface LineLexer<State = unknown> {
  /**
   * What the first line of a value starts in, or `undefined` where this cannot read
   * `lang` a line at a time -- the area then asks the whole value instead, so a
   * highlighter can be incremental for the languages it can and whole for the rest.
   *
   * @param lang - The language the area was given, if it was given one.
   */
  start(lang?: string): State | undefined;
  /**
   * The spans of one line, and what it leaves open.
   *
   * Spans are offsets into **the line**, not the value. A span that runs on over the
   * line break ends one past the end of the line, which stands for the break, and the
   * next line's first span for it starts at `0` with the same token -- so a block
   * comment is a span per line and a whole-value consumer joins them by adjacency.
   * Spans come out in order and never overlap, as every highlighter's do.
   *
   * It must be a function of its arguments, and of nothing else: the same line in
   * the same state is the same answer, which is what lets the area keep it.
   *
   * @param text - The line, without its line break.
   * @param state - What the line before it left, or `start()` for the first.
   * @param next - The line after it, passed only where `peeks()` said it is read.
   */
  line(
    text: string,
    state: State,
    next?: string
  ): { spans: readonly HighlightSpan[]; state: State };
  /**
   * Whether two states are the same, which is what decides where re-lexing stops: a
   * line that ends in the state it ended in before leaves every line after it as it
   * was. `Object.is` where omitted, so a primitive state needs nothing, and so does
   * one that hands back the object it was given while nothing changed. Saying two
   * states differ when they do not costs lines lexed and never correctness; the
   * other mistake is a wrong highlight that persists.
   */
  equal?(a: State, b: State): boolean;
  /**
   * Told what an edit did to the value, once, before `line()` is asked about any line
   * of it -- which is how a lexer that keeps a parse of the whole value (SIG-1257)
   * learns the value changed, since `line()` is handed one line at a time and never
   * an edit.
   *
   * It is the one call the area makes that is not a pure question, so what it does
   * is bounded: it may change what the lexer holds for the value that `state` belongs
   * to, and nothing the area holds. The area still re-lexes the lines it always did,
   * from the first one the edit changed and on as far as a state differs.
   *
   * A value just set -- the area starting over, with the state `start()` answered --
   * is reported as that start state's one empty line replaced by the whole value:
   * `first` is `0`, `removed` is `1` and `inserted` is the number of lines there are.
   *
   * @param state - The state the first replaced line began in, before the edit.
   * @param first - The first line the edit replaced.
   * @param removed - How many lines of the value before it the edit replaced.
   * @param inserted - How many lines it put there, which is at least one.
   * @param lines - Every line of the value as it now is. Read it and do not keep it:
   * the area changes the array it holds in place.
   * @returns The first line above `first` whose spans the edit may have changed, where
   * there is one, and the area lexes from there. A line is a function of the lines
   * around it for a lexer that reads the value as a tree, and the area has no way to
   * know which. Nothing, or a line not above `first`, leaves it at `first`.
   */
  edited?(
    state: State,
    first: number,
    removed: number,
    inserted: number,
    lines: readonly string[]
  ): number | void;
  /**
   * Whether `line()` reads `next` when it is called in this state. A unified diff
   * needs it to tell a `---` header from a removed line that starts with `--`, so a
   * line there depends on the one after it, and the area re-lexes the line above an
   * edit to keep it right. Absent, no line reads one.
   */
  peeks?(state: State): boolean;
}

/**
 * Says which stretches of some code are which tokens -- the one shape every
 * highlight seam takes: `multiline()`, `TextArea()`, `diff()` and `markdown()`.
 *
 * `lang` is what the component knows of the language, and it says where that came
 * from: a code block's fence, a file name's extension in a diff, or the `lang` the
 * app gave. It is `undefined` where nothing said, and a highlighter that only reads
 * one language ignores it. `highlightCode()`, from
 * `@ttylabs/sigil/components/highlight`, is one, for a handful of languages; an
 * app's own is anything else of this shape.
 *
 * A highlighter **may also carry `lines`**, a `LineLexer`, which is the same answer
 * given a line at a time with its state carried over. It is optional and nothing but
 * `TextArea()` reads it: a plain function is a `Highlighter` as it always was, and
 * one with `lines` is still callable with the whole value, so every seam that takes
 * one works with either. The area uses `lines` for the languages that say they can
 * (`start(lang)` answers a state) and the function for the rest.
 *
 * @param code - The code: a whole value, side or block, line endings made `\n`.
 * @param lang - Its language, where the component knows one.
 * @returns The spans, as offsets into `code`.
 */
export interface Highlighter {
  (code: string, lang?: string): readonly HighlightSpan[];
  /** The same answer a line at a time, for a text area to keep up with an edit. */
  readonly lines?: LineLexer;
}

/**
 * What a token may be called, which is what a class may be called.
 *
 * Refused rather than cleaned up, because a name is spliced into a class list:
 * `'a b'` would be two classes and reach rules written for neither, and a name
 * that has to be rewritten to be usable is one a sheet cannot be written against.
 */
const TOKEN_NAME = /^[A-Za-z][\w-]*$/;

/**
 * The token each offset of a value is, from what a `highlight` hook said.
 *
 * **Clipped rather than refused**, which is the other half of the rule above and
 * differs from it on purpose: an offset is arithmetic a highlighter does over a
 * value it was just handed, and one a little past the end is a slip that marks
 * nothing, while a bad name is a bug in a sheet nobody can write. A `NaN` offset
 * marks nothing either, since every comparison against one is false.
 *
 * @param value - What the spans are offsets into.
 * @param spans - What the hook said.
 * @returns A token per offset, `undefined` where none was named.
 * @throws {PromptError} When a span names a token no class can carry.
 */
export function tokensOf(value: string, spans: readonly HighlightSpan[]): (string | undefined)[] {
  const tokens: (string | undefined)[] = Array.from({ length: value.length });

  for (const span of spans) {
    if (typeof span.token !== 'string' || !TOKEN_NAME.test(span.token)) {
      throw new PromptError(
        `A highlight span names a token no class can carry: ${escapeControls(JSON.stringify(span.token))}`
      );
    }
    const to = Math.min(value.length, span.end);
    for (let at = Math.max(0, Math.ceil(span.start)); at < to; at++) {
      tokens[at] = span.token;
    }
  }

  return tokens;
}

/**
 * The classes a token's cells carry: `sigil-token` and `sigil-token-<token>` for an
 * app's sheet, and a role beside them where there is one.
 *
 * One spelling for the three places that draw a token -- the prompt's layer, the
 * text area's and a code view's run -- which each wrote it out, so that a change to
 * it was three edits and the one missed was a theme that reached two of them.
 *
 * The role is **asked for rather than looked up**: `TOKEN_ROLE` is the theme's, and
 * this module is the one a code view reaches without the theme's graph behind it
 * (SIG-597). Every caller says `TOKEN_ROLE.get(token)` -- or a role of its own, as
 * a diff's context lines do -- which is the one line each already had.
 *
 * @param token - The token.
 * @param role - The role to draw in, if it has one.
 * @returns The class list, space separated.
 */
export function tokenClasses(token: string, role?: string): string {
  return `sigil-token sigil-token-${token}${role ? ` ${role}` : ''}`;
}
