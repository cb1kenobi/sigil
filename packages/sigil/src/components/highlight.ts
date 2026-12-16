/**
 * Syntax highlighting: a small lexer per language, written here, answering with the
 * spans every highlight seam takes.
 *
 * `multiline()`, `TextArea()`, `diff()` and `markdown()` each ask a `Highlighter`
 * which stretches of some code are which tokens, and draw a token in its class and,
 * where `TOKEN_ROLE` gives one, its role. This is a highlighter to hand them:
 *
 * ```js
 * import { highlightCode } from '@ttylabs/sigil/components/highlight';
 *
 * markdown(source, { highlight: highlightCode });
 * TextArea({ highlight: highlightCode, lang: 'ts' });
 * ```
 *
 * **A lexer, not a grammar.** Each language is one forward pass that knows what a
 * comment, a string, a number and a keyword look like, which is what a reader scans
 * code for; it builds no tree and never asks what an expression means. So a regular
 * expression in JavaScript is told from a division by what came before it, a YAML
 * key by the colon after it, and a shell command by where it stands -- the same
 * guesses every editor's quick highlighter makes, and wrong in the same corners.
 * Tree-sitter is a dependency and lives in a package of its own if anywhere: see
 * "Syntax highlighting" in `src/components/AGENTS.md`.
 *
 * **Linear, whatever it is handed.** A highlighter runs on every keystroke in a text
 * area and on whatever a user pipes into a diff, so every scan either consumes what
 * it read or remembers that it failed: a regular expression that does not close on
 * its line is not looked for again on that line, a search for a closing delimiter
 * that found none is not repeated, and no pattern here can backtrack over more than
 * the token it is matching. `test/components/highlight.test.ts` reads a
 * list of pathological inputs at two sizes rather than trusting this sentence.
 *
 * **Spans come out in order and never overlap**, which is what lets a text area file
 * them by line with a step or two rather than a search.
 */

import type { HighlightSpan, LineLexer } from './token.js';

/** A language `highlightCode()` reads, by the name it is filed under. */
export type CodeLanguage = 'diff' | 'js' | 'json' | 'markdown' | 'sh' | 'ts' | 'yaml';

/** Every language `highlightCode()` reads. */
export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  'diff',
  'js',
  'json',
  'markdown',
  'sh',
  'ts',
  'yaml',
];

/**
 * Every name a language goes by: a fence's info word, a file's extension, or what
 * somebody would type. A `Map`, since a name is the app's or the document's and
 * `constructor` reads back truthy off a plain object.
 */
const ALIASES: ReadonlyMap<string, CodeLanguage> = new Map([
  ['bash', 'sh'],
  ['cjs', 'js'],
  ['cts', 'ts'],
  ['diff', 'diff'],
  ['javascript', 'js'],
  ['js', 'js'],
  ['json', 'json'],
  ['jsonc', 'json'],
  ['jsx', 'js'],
  ['markdown', 'markdown'],
  ['md', 'markdown'],
  ['mjs', 'js'],
  ['mts', 'ts'],
  ['patch', 'diff'],
  ['sh', 'sh'],
  ['shell', 'sh'],
  ['ts', 'ts'],
  ['tsx', 'ts'],
  ['typescript', 'ts'],
  ['yaml', 'yaml'],
  ['yml', 'yaml'],
  ['zsh', 'sh'],
]);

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
export function codeLanguage(name: string | undefined): CodeLanguage | undefined {
  return typeof name === 'string' ? ALIASES.get(name.trim().toLowerCase()) : undefined;
}

/**
 * A language read a line at a time: a `LineLexer`, and the same lexer written to a
 * sink, which is what `highlightCode()` folds over a whole value.
 *
 * `line()` is the protocol, and answers a list of spans of its own for every line,
 * which is what an implementation outside this module writes and what a text area
 * keeps. `step()` is the one definition both are made of: it writes the spans of a
 * line into a `Spans` that already knows where the line is, and answers the state
 * alone, so reading a value once costs no list, no span copied out of one and no
 * result object per line (SIG-850). It is internal -- `LineLexer` is the interface an
 * external implementer writes to, and it stays as simple as it was.
 */
interface StepLexer<State = any> extends LineLexer<State> {
  step(text: string, state: State, next: string | undefined, out: Spans): State;
}

/** A `StepLexer`, with the `line()` its `step()` makes. */
function stepLexer<State>(
  lexer: Pick<LineLexer<State>, 'equal' | 'peeks' | 'start'> & {
    step(text: string, state: State, next: string | undefined, out: Spans): State;
  }
): StepLexer<State> {
  return {
    ...lexer,
    line: (text, state, next) => {
      const out = new Spans();
      const done = lexer.step(text, state, next, out);
      return { spans: out.list, state: done };
    },
  };
}

/**
 * Every language, read a line at a time: JavaScript and TypeScript, JSON, the shell,
 * a diff, YAML and Markdown. Each is one lexer that `highlightCode()` folds over the
 * lines of a value, so the whole answer and the incremental one are the same code and
 * cannot disagree. Markdown carries a fence and the state of the lexer inside it --
 * see "Syntax highlighting" in `src/components/AGENTS.md`.
 */
const LINE_LEXERS: Record<CodeLanguage, StepLexer> = {
  diff: stepLexer({
    peeks: () => true,
    start: () => false,
    step: (text, header: boolean, next, out) => lexDiffLine(text, header, next, out),
  }),
  js: stepLexer({
    equal: sameScript,
    start: () => SCRIPT_START,
    step: (text, state: ScriptState, _next, out) => lexScriptLine(text, state, false, out),
  }),
  json: stepLexer({
    peeks: () => true,
    start: () => false,
    step: (text, comment: boolean, next, out) => lexJsonLine(text, comment, next, out),
  }),
  markdown: stepLexer({
    equal: sameMarkdown,
    peeks: (state: MarkdownState) => state.fence !== null,
    start: () => MARKDOWN_START,
    step: (text, state: MarkdownState, next, out) => lexMarkdownLine(text, state, next, out),
  }),
  sh: stepLexer({
    equal: sameShell,
    start: () => SHELL_START,
    step: (text, state: ShellState, _next, out) => lexShellLine(text, state, out),
  }),
  ts: stepLexer({
    equal: sameScript,
    start: () => SCRIPT_START,
    step: (text, state: ScriptState, _next, out) => lexScriptLine(text, state, true, out),
  }),
  yaml: stepLexer({
    start: () => -1,
    step: (text, block: number, _next, out) => lexYamlLine(text, block, out),
  }),
};

/** The spans of a whole value in a language this module reads. */
function lexWhole(language: CodeLanguage, code: string): HighlightSpan[] {
  return lexLines(LINE_LEXERS[language], code);
}

/** Whether two states of one lexer are the same, which is what its `equal` or `Object.is` says. */
function sameState(lexer: LineLexer, a: unknown, b: unknown): boolean {
  return lexer.equal === undefined ? Object.is(a, b) : lexer.equal(a, b);
}

/**
 * A value read a line at a time and put back together: each line's spans written
 * where the line is, and a span that ran on over a line break joined to the next
 * line's by `Spans`, which merges what touches.
 */
function lexLines(lexer: StepLexer, code: string): HighlightSpan[] {
  const n = code.length;
  // one past a line's end is its break, which on the last line is not there
  const out = new Spans(n);
  const peeks = lexer.peeks;
  let state = lexer.start();
  let at = 0;
  let end = lineEnd(code, 0);
  while (at <= n) {
    const next =
      end < n && peeks !== undefined && peeks(state)
        ? code.slice(end + 1, lineEnd(code, end + 1))
        : undefined;
    out.base = at;
    state = lexer.step(code.slice(at, end), state, next, out);
    at = end + 1;
    end = lineEnd(code, at);
  }
  return out.list;
}

/** What `highlightCode()` carries to a state: which lexer, and what it is in. */
interface LexState {
  readonly lexer: LineLexer;
  readonly state: unknown;
}

/**
 * `highlightCode()` a line at a time: the `lines` a text area drives, so that typing in
 * a long TypeScript file lexes the line typed on and not the file. A language it does
 * not read answers no state, and the area asks for the whole value as it did before.
 */
const LINES: LineLexer = {
  equal: (a: LexState, b: LexState) =>
    a === b || (a.lexer === b.lexer && sameState(a.lexer, a.state, b.state)),
  line: (text: string, from: LexState, next?: string) => {
    const done = from.lexer.line(text, from.state, next);
    return {
      spans: done.spans,
      state: done.state === from.state ? from : { lexer: from.lexer, state: done.state },
    };
  },
  peeks: (from: LexState) => from.lexer.peeks?.(from.state) === true,
  start: (lang?: string): LexState | undefined => {
    const language = codeLanguage(lang);
    const lexer = language === undefined ? undefined : LINE_LEXERS[language];
    return lexer === undefined ? undefined : { lexer, state: lexer.start() };
  },
};

/** `highlightCode()`: a whole value in, spans out, and the same a line at a time as `lines`. */
export interface CodeHighlighter {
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
export const highlightCode: CodeHighlighter = Object.assign(
  (code: string, lang?: string): HighlightSpan[] => {
    const language = codeLanguage(lang);
    return language === undefined || typeof code !== 'string' ? [] : lexWhole(language, code);
  },
  { lines: LINES }
);

/**
 * The spans of one pass, merging a span into the one before it where they are the
 * same token and touch, so a run of bad characters is one span and not forty.
 *
 * It can be told where the line being read is: `base` is added to every offset it is
 * given and nothing goes past `limit`, so a fold writes each line's spans at their
 * place in the whole value as the lexer says them, and not into a list of their own
 * to be copied out of (SIG-850).
 */
class Spans {
  /** Added to every offset. */
  base = 0;
  readonly list: HighlightSpan[] = [];
  /**
   * The offset no span goes past. A fold lowers it for a line that ends something, and
   * puts it back.
   */
  limit: number;

  constructor(limit = Infinity) {
    this.limit = limit;
  }

  add(start: number, end: number, token: string): void {
    start += this.base;
    end = Math.min(end + this.base, this.limit);
    if (end <= start) {
      return;
    }
    const last = this.list[this.list.length - 1];
    if (last !== undefined && last.token === token && last.end === start) {
      last.end = end;
      return;
    }
    this.list.push({ end, start, token });
  }
}

/**
 * Where the next `needle` is at or after an offset, for offsets that only move
 * forward -- which is what makes a search for a closer that is not there cost one
 * scan, however many openers ask.
 *
 * @param code - What to search.
 * @param needle - What to find.
 * @returns A search: the offset, or `-1` for none.
 */
function finder(code: string, needle: string): (from: number) => number {
  let asked = -1;
  let found = -1;
  return (from) => {
    // nothing between `asked` and `found`, and nothing at all past `asked` if none
    if (asked >= 0 && from >= asked && (found === -1 || found >= from)) {
      return found;
    }
    asked = from;
    found = code.indexOf(needle, from);
    return found;
  };
}

/** Where the line an offset is on ends: its `\n`, or the end of the code. */
function lineEnd(code: string, at: number): number {
  const end = code.indexOf('\n', at);
  return end === -1 ? code.length : end;
}

/** Space that is not a line break. */
function isBlank(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v';
}

// -- JavaScript and TypeScript ----------------------------------------------------

const JS_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'export',
  'extends',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'let',
  'new',
  'of',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

/** TypeScript's own words, which are identifiers in JavaScript. */
const TS_KEYWORDS = new Set([
  'abstract',
  'accessor',
  'asserts',
  'declare',
  'enum',
  'implements',
  'infer',
  'interface',
  'is',
  'keyof',
  'namespace',
  'override',
  'private',
  'protected',
  'public',
  'readonly',
  'satisfies',
  'unique',
]);

const TS_TYPES = new Set([
  'any',
  'bigint',
  'boolean',
  'never',
  'number',
  'object',
  'string',
  'symbol',
  'unknown',
]);

const JS_CONSTANTS = new Set(['Infinity', 'NaN', 'false', 'null', 'true', 'undefined']);

/** Keywords that end an expression, after which a `/` divides. */
const JS_VALUE_KEYWORDS = new Set(['super', 'this']);

/** Keywords whose next name is a type: `class Foo`, `new Foo`. */
const JS_TYPE_NEXT = new Set([
  'class',
  'enum',
  'extends',
  'implements',
  'interface',
  'new',
  'type',
]);

const IDENT = /[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*/uy;
const JS_NUMBER =
  /(?:0[xX][\da-fA-F_]*|0[oO][0-7_]*|0[bB][01_]*|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)n?/y;

/**
 * What a line of JavaScript or TypeScript leaves open for the next one.
 *
 * Everything the old whole-document pass kept in locals, which is the whole of what
 * reading on from a line start needs: what a `/` would be, the keyword before a name,
 * whether a name is a member, how deep the braces are and which of those opened a
 * template's `${`, and the four things that carry over a line break -- a block
 * comment, a template's text, a string whose line ended in a backslash, and a `#!`
 * that only the first line may hold.
 */
interface Hole {
  /** The brace depth the `${` opened at. */
  readonly at: number;
  /** The holes around it. */
  readonly rest: Hole | null;
  /** A hash of this hole and every one around it, which says two stacks differ in O(1). */
  readonly hash: number;
}

interface ScriptState {
  /** Inside a block comment. */
  readonly comment: boolean;
  /** Brace depth. */
  readonly depth: number;
  /** Still on the first line of the document, where a `#!` is a comment. */
  readonly first: boolean;
  /** For each open `${`, the depth it opened at, innermost first. */
  readonly holes: Hole | null;
  /** The keyword before this name, for `class Foo` and `function foo`. */
  readonly lastKeyword: string;
  /** Whether the last thing read was a `.`, so a name is a member. */
  readonly member: boolean;
  /** Whether a `/` here would start a regular expression rather than divide. */
  readonly operand: boolean;
  /** The quote of a string whose line ended in a backslash, or nothing. */
  readonly quote: string;
  /** Inside a template's text, not in one of its holes. */
  readonly template: boolean;
}

const SCRIPT_START: ScriptState = {
  comment: false,
  depth: 0,
  first: true,
  holes: null,
  lastKeyword: '',
  member: false,
  operand: true,
  quote: '',
  template: false,
};

function sameScript(a: ScriptState, b: ScriptState): boolean {
  if (a === b) {
    return true;
  }
  if (
    a.comment !== b.comment ||
    a.depth !== b.depth ||
    a.first !== b.first ||
    a.lastKeyword !== b.lastKeyword ||
    a.member !== b.member ||
    a.operand !== b.operand ||
    a.quote !== b.quote ||
    a.template !== b.template
  ) {
    return false;
  }
  return sameHoles(a.holes, b.holes);
}

/**
 * Whether two stacks of holes are the same. They are lists that share their tails, so
 * this stops at the first one they share, and a stack is never copied to change it:
 * `${` on every line of a file is a stack as deep as the file, and a copy per line
 * would be the square of it. Two stacks that share nothing are told apart by their
 * hashes before any walk, for the same reason: an edit to the bottom of a stack that
 * is as deep as the file is compared once per line after it, and a walk per
 * comparison is the square again.
 */
function sameHoles(a: Hole | null, b: Hole | null): boolean {
  while (a !== b) {
    if (a === null || b === null || a.at !== b.at || a.hash !== b.hash) {
      return false;
    }
    a = a.rest;
    b = b.rest;
  }
  return true;
}

/**
 * Reads template text from `from` to its closing backtick or to a `${`, and says
 * which. Past the end of the line -- `end` is one more than its length -- it has not
 * closed, and the next line carries on in it.
 *
 * @param text - The line.
 * @param from - Just inside the backtick, or just after a hole's `}`.
 * @returns Where the text stopped, after the backtick or the `${`.
 */
function templateEnd(text: string, from: number): { end: number; hole: boolean } {
  const n = text.length;
  let j = from;
  while (j < n) {
    const c = text[j];
    if (c === '\\') {
      j += 2;
    } else if (c === '`') {
      return { end: j + 1, hole: false };
    } else if (c === '$' && text[j + 1] === '{') {
      return { end: j + 2, hole: true };
    } else {
      j++;
    }
  }
  return { end: n + 1, hole: false };
}

/**
 * Where a quoted string ends on its line: after its closing quote, or at the end of
 * the line where it has none, so one unclosed quote colours one line rather than the
 * file. A backslash that ends the line escapes the line break, and the string goes on
 * into the next -- `end` is one more than the line's length.
 *
 * @param text - The line.
 * @param from - Where to read from, just inside the opening quote.
 * @param quote - Which quote.
 * @returns The offset after it.
 */
function stringEnd(text: string, from: number, quote: string): number {
  const n = text.length;
  for (let j = from; j < n; j++) {
    const c = text[j];
    if (c === '\\') {
      if (j === n - 1) {
        return n + 1;
      }
      j++;
    } else if (c === quote) {
      return j + 1;
    }
  }
  return n;
}

/**
 * One line of JavaScript, or of TypeScript with `ts`.
 *
 * What it reads: comments, a `#!` line, the three kinds of string with a template's
 * `${}` holes lexed as code (to any depth), regular expressions where an operand is
 * expected, numbers in every base, keywords (TypeScript's too, with `type` only where
 * a name follows it), the literal constants, a name before `(` as a `function`, a
 * name after `class`, `new` or `extends` as a `type`, and a capitalized name as a
 * `type` and an upper-case one as a `constant`, which is the convention rather than
 * the language. A name after `.` is a property, and only a call makes it anything.
 * JSX tags are read as the operators and names they are spelled with.
 *
 * A span that runs on past the end of the line ends one past it, which is the line
 * break -- the same offsets the whole document gave it.
 *
 * @param text - The line, without its line break.
 * @param from - What the line before it left open.
 * @param ts - Whether TypeScript's words are words.
 * @param out - Where the spans go, as offsets into the line.
 * @returns What the line leaves open.
 */
function lexScriptLine(text: string, from: ScriptState, ts: boolean, out: Spans): ScriptState {
  const n = text.length;
  let { comment, depth, lastKeyword, member, operand, quote } = from;
  let holes = from.holes;
  /** Where template text resumes, or `-1` outside one. */
  let tmplFrom = from.template ? 0 : -1;
  /** Where the span of the template text being read starts. */
  let tmplStart = 0;
  /** A regular expression that did not close: none is looked for again before here. */
  let noRegexBefore = -1;
  let i = 0;

  if (from.first && text.startsWith('#!')) {
    out.add(0, n, 'comment');
    i = n;
  } else if (comment) {
    const close = text.indexOf('*/');
    if (close === -1) {
      out.add(0, n + 1, 'comment');
      i = n;
    } else {
      out.add(0, close + 2, 'comment');
      i = close + 2;
      comment = false;
    }
  } else if (quote !== '') {
    const end = stringEnd(text, 0, quote);
    out.add(0, end, 'string');
    if (end <= n) {
      quote = '';
      operand = false;
      member = false;
    }
    i = Math.min(end, n);
  }

  for (;;) {
    if (tmplFrom >= 0) {
      const piece = templateEnd(text, tmplFrom);
      if (piece.end > n) {
        out.add(tmplStart, n + 1, 'string');
        break;
      }
      out.add(tmplStart, piece.end, 'string');
      i = piece.end;
      tmplFrom = -1;
      if (piece.hole) {
        holes = { at: depth, hash: (Math.imul(holes?.hash ?? 0, 31) + depth + 1) | 0, rest: holes };
        depth++;
        operand = true;
      } else {
        operand = false;
      }
    }
    if (i >= n) {
      break;
    }
    const c = text[i]!;

    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }

    if (c === '/') {
      const next = text[i + 1];
      if (next === '/') {
        out.add(i, n, 'comment');
        i = n;
        continue;
      }
      if (next === '*') {
        const close = text.indexOf('*/', i + 2);
        if (close === -1) {
          out.add(i, n + 1, 'comment');
          comment = true;
          i = n;
        } else {
          out.add(i, close + 2, 'comment');
          i = close + 2;
        }
        continue;
      }
      if (operand && i >= noRegexBefore) {
        const end = scanRegex(text, i);
        if (end > 0) {
          out.add(i, end, 'regexp');
          i = end;
          operand = false;
          member = false;
          continue;
        }
        noRegexBefore = n;
      }
      i++;
      operand = true;
      member = false;
      continue;
    }

    if (c === '"' || c === "'") {
      const end = stringEnd(text, i + 1, c);
      out.add(i, end, 'string');
      if (end > n) {
        quote = c;
        i = n;
      } else {
        i = end;
      }
      operand = false;
      member = false;
      continue;
    }

    if (c === '`') {
      member = false;
      tmplStart = i;
      tmplFrom = i + 1;
      continue;
    }

    if (c === '{') {
      depth++;
      i++;
      operand = true;
      member = false;
      continue;
    }

    if (c === '}') {
      if (holes !== null && holes.at === depth - 1) {
        // the `}` that closes a hole is part of the template's text again
        holes = holes.rest;
        depth--;
        tmplStart = i;
        tmplFrom = i + 1;
        continue;
      }
      depth = Math.max(0, depth - 1);
      i++;
      operand = false;
      member = false;
      continue;
    }

    const digit = c >= '0' && c <= '9';
    if (digit || (c === '.' && text[i + 1]! >= '0' && text[i + 1]! <= '9')) {
      JS_NUMBER.lastIndex = i;
      const found = JS_NUMBER.exec(text);
      const end = found ? i + found[0].length : i + 1;
      out.add(i, end, 'number');
      i = end;
      operand = false;
      member = false;
      continue;
    }

    IDENT.lastIndex = i;
    const word = IDENT.exec(text)?.[0];
    if (word !== undefined) {
      const end = i + word.length;
      const token = member ? memberToken(text, end) : scriptWord(text, word, end, ts, lastKeyword);
      if (token !== undefined) {
        out.add(i, end, token);
      }
      const keyword = token === 'keyword';
      lastKeyword = keyword ? word : '';
      operand = keyword && !JS_VALUE_KEYWORDS.has(word);
      member = false;
      i = end;
      continue;
    }

    // punctuation and operators: a `.` makes the next name a member, a closer ends
    // an operand, and anything else expects one
    member = c === '.' && text[i - 1] !== '.' && text[i + 1] !== '.';
    operand = c !== ')' && c !== ']';
    if (c !== '.') {
      lastKeyword = '';
    }
    i++;
  }

  const template = tmplFrom >= 0;
  const same =
    !from.first &&
    comment === from.comment &&
    depth === from.depth &&
    lastKeyword === from.lastKeyword &&
    member === from.member &&
    operand === from.operand &&
    quote === from.quote &&
    template === from.template &&
    sameHoles(holes, from.holes);
  return same
    ? from
    : { comment, depth, first: false, holes, lastKeyword, member, operand, quote, template };
}

/**
 * What a name after `.` is: a `function` where it is called, and nothing otherwise.
 *
 * @param code - The code.
 * @param end - Where the name ends.
 * @returns The token, or `undefined`.
 */
function memberToken(code: string, end: number): string | undefined {
  return calledAt(code, end) ? 'function' : undefined;
}

/**
 * Whether a `(` follows, past any space on the same line.
 *
 * @param code - The code.
 * @param at - Where to look from.
 * @returns Whether it is a call.
 */
function calledAt(code: string, at: number): boolean {
  let j = at;
  while (code[j] === ' ' || code[j] === '\t') {
    j++;
  }
  return code[j] === '(';
}

/**
 * What a name in script is.
 *
 * @param code - The code.
 * @param word - The name.
 * @param end - Where it ends.
 * @param ts - Whether TypeScript's words are words.
 * @param after - The keyword just before it, if one was.
 * @returns The token, or `undefined` for a plain name.
 */
function scriptWord(
  code: string,
  word: string,
  end: number,
  ts: boolean,
  after: string
): string | undefined {
  if (JS_CONSTANTS.has(word)) {
    return 'constant';
  }
  if (JS_KEYWORDS.has(word)) {
    return 'keyword';
  }
  if (word === 'from') {
    // `import x from 'y'`, and a variable called `from` everywhere else
    let j = end;
    while (code[j] === ' ' || code[j] === '\t') {
      j++;
    }
    return code[j] === '"' || code[j] === "'" ? 'keyword' : undefined;
  }
  if (ts) {
    if (TS_KEYWORDS.has(word)) {
      return 'keyword';
    }
    if (word === 'type') {
      // `type Name =`, and a property or variable called `type` everywhere else
      let j = end;
      while (code[j] === ' ' || code[j] === '\t') {
        j++;
      }
      IDENT.lastIndex = j;
      if (j > end && IDENT.test(code)) {
        return 'keyword';
      }
    }
    if (TS_TYPES.has(word)) {
      return 'type';
    }
  }
  if (after === 'function') {
    return 'function';
  }
  if (JS_TYPE_NEXT.has(after)) {
    return 'type';
  }
  if (calledAt(code, end)) {
    return 'function';
  }
  const first = word[0]!;
  if (first >= 'A' && first <= 'Z') {
    return word.toUpperCase() === word ? (word.length > 1 ? 'constant' : 'type') : 'type';
  }
  return undefined;
}

/**
 * Where a regular expression starting at `/` ends, or `0` when it does not end on
 * its line -- in which case the `/` was a division after all.
 *
 * @param code - The code.
 * @param start - The opening `/`.
 * @returns The offset after its flags, or `0`.
 */
function scanRegex(code: string, start: number): number {
  let inClass = false;
  for (let j = start + 1; j < code.length; j++) {
    const c = code[j];
    if (c === '\n' || c === '\r') {
      return 0;
    }
    if (c === '\\') {
      j++;
    } else if (c === '[') {
      inClass = true;
    } else if (c === ']') {
      inClass = false;
    } else if (c === '/' && !inClass) {
      let end = j + 1;
      while (/[a-z]/.test(code[end] ?? '')) {
        end++;
      }
      return end;
    }
  }
  return 0;
}

/**
 * Where a quoted string ends: after its closing quote, or at the end of its line
 * where it has none, so one unclosed quote colours one line rather than the file.
 *
 * @param code - The code.
 * @param start - The opening quote.
 * @param quote - Which quote.
 * @returns The offset after it.
 */
function scanQuoted(code: string, start: number, quote: string): number {
  for (let j = start + 1; j < code.length; j++) {
    const c = code[j];
    if (c === '\\') {
      j++;
    } else if (c === quote) {
      return j + 1;
    } else if (c === '\n') {
      return j;
    }
  }
  return code.length;
}

// -- JSON -------------------------------------------------------------------------

const JSON_NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const JSON_WORD = /[^\s{}[\],:"/]+/y;

/**
 * One line of JSON, with the comments JSONC allows -- the format sigil's own config
 * is read in.
 *
 * A string followed by a `:` is a `property`, `true`, `false` and `null` are
 * constants, and anything JSON has no reading of is `invalid`, so a stray word or a
 * single-quoted string shows where a file stopped being JSON. An unclosed string is
 * a string to the end of its line. A `:` is looked for past the string's own line, on
 * the next one, which is what makes a line depend on the one after it: a key with its
 * colon two blank lines down is read as a string.
 *
 * @param text - The line, without its line break.
 * @param comment - Whether the line before it left a block comment open.
 * @param next - The line after it, if there is one.
 * @param out - Where the spans go, as offsets into the line.
 * @returns Whether a block comment is open.
 */
function lexJsonLine(
  text: string,
  comment: boolean,
  next: string | undefined,
  out: Spans
): boolean {
  const n = text.length;
  let i = 0;

  if (comment) {
    const close = text.indexOf('*/');
    if (close === -1) {
      out.add(0, n + 1, 'comment');
      return true;
    }
    out.add(0, close + 2, 'comment');
    i = close + 2;
  }

  while (i < n) {
    const c = text[i]!;
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '{' || c === '}' || c === '[' || c === ']' || c === ',' || c === ':') {
      i++;
      continue;
    }
    if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
      if (text[i + 1] === '/') {
        out.add(i, n, 'comment');
        i = n;
        continue;
      }
      const close = text.indexOf('*/', i + 2);
      if (close === -1) {
        out.add(i, n + 1, 'comment');
        return true;
      }
      out.add(i, close + 2, 'comment');
      i = close + 2;
      continue;
    }
    if (c === '"') {
      const end = scanQuoted(text, i, '"');
      let j = end;
      while (text[j] === ' ' || text[j] === '\t' || text[j] === '\r') {
        j++;
      }
      let colon = text[j] === ':';
      if (j >= n && next !== undefined) {
        // nothing but space after the string: the colon may start the next line
        let k = 0;
        while (next[k] === ' ' || next[k] === '\t' || next[k] === '\r') {
          k++;
        }
        colon = next[k] === ':';
      }
      out.add(i, end, colon ? 'property' : 'string');
      i = end;
      continue;
    }
    JSON_NUMBER.lastIndex = i;
    const number = JSON_NUMBER.exec(text)?.[0];
    JSON_WORD.lastIndex = i;
    const word = JSON_WORD.exec(text)?.[0] ?? c;
    const end = i + word.length;
    if (number !== undefined && number.length === word.length) {
      out.add(i, end, 'number');
    } else if (word === 'true' || word === 'false' || word === 'null') {
      out.add(i, end, 'constant');
    } else {
      out.add(i, end, 'invalid');
    }
    i = end;
  }

  return false;
}

// -- shell ------------------------------------------------------------------------

const SH_KEYWORDS = new Set([
  'case',
  'coproc',
  'do',
  'done',
  'elif',
  'else',
  'esac',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'select',
  'then',
  'time',
  'until',
  'while',
  '[[',
]);

/** Keywords after which a command is expected. */
const SH_COMMAND_NEXT = new Set(['do', 'elif', 'else', 'if', 'then', 'time', 'until', 'while']);

/** Keywords after which a name is expected: a loop variable, or a function's. */
const SH_NAME_NEXT = new Set(['case', 'for', 'function', 'select']);

const SH_ASSIGN = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/;
const SH_NAME = /[A-Za-z_]\w*/y;
const SH_WORD_END = /[\s;&|()<>'"`$]/;

/** What an open parenthesis was. */
type ShellParen = 'group' | 'string' | 'sub';

/**
 * What each open parenthesis was, innermost first. A list that shares its tail, for
 * the reason `Hole` is one: `(` on every line of a file is a stack as deep as the
 * file, and a copy per line would be the square of it. The hash says two stacks
 * that share nothing differ without a walk.
 */
interface ParenStack {
  readonly hash: number;
  readonly kind: ShellParen;
  readonly rest: ParenStack | null;
}

/** A here-document waiting for its body: its delimiter, and whether leading tabs may precede it. */
interface HereDoc {
  readonly strip: boolean;
  readonly word: string;
}

/**
 * The here-documents whose bodies are still to come, oldest first: the entries of
 * `docs` from `from` up to `to`. The array is shared between states and only ever
 * grows past the `to` of the state that grew it, so a state is never changed by
 * another's `<<` and a queue that is added to on every line -- `<<a '` closed and
 * reopened by each -- is not copied for each one.
 */
interface HereQueue {
  readonly docs: HereDoc[];
  readonly from: number;
  readonly to: number;
}

/**
 * Where a line starts, which is what the line before it left open: inside a `'...'`,
 * a `"..."` (or one that resumed after a substitution's `)`, which differs in what
 * follows it), a `$'...'` whose line ended in a backslash, the rest of a word that
 * did, or nowhere.
 */
type ShellMode = 'again' | 'ansi' | 'code' | 'double' | 'single' | 'word';

/**
 * What a shell line carries to the next: the locals the whole-value lexer had across the
 * value. `command`, `naming` and `wantIn` start every line afresh -- a line break is
 * the end of a command -- except where it is inside a string or a word, which is
 * why they are here at all.
 */
interface ShellState {
  /** How many `case`s are open. */
  readonly cases: number;
  /** Whether the next word is a command's name. */
  readonly command: boolean;
  /** What the rest of a word that ran over the line break is drawn as. */
  readonly cont: string;
  readonly heredocs: HereQueue;
  readonly mode: ShellMode;
  /** The keyword the next word is a name for: `for`, `function`. */
  readonly naming: string;
  readonly parens: ParenStack | null;
  /** Whether the next word is a `case` pattern. */
  readonly pattern: boolean;
  /** The keyword an `in` here belongs to, after `for x` or `case $x`. */
  readonly wantIn: string;
}

const NO_HEREDOCS: HereQueue = { docs: [], from: 0, to: 0 };

const SHELL_START: ShellState = {
  cases: 0,
  command: true,
  cont: '',
  heredocs: NO_HEREDOCS,
  mode: 'code',
  naming: '',
  parens: null,
  pattern: false,
  wantIn: '',
};

/** Past this many here-documents queued, two queues of different arrays are called different. */
const SAME_QUEUE_WALK = 16;

/**
 * Whether two queues are the same. Ones that share an array are told apart by their
 * bounds. Ones that do not are walked up to a few entries and called different past
 * that -- which is allowed ("two states differ when they do not" costs lines lexed
 * and never correctness), and is what keeps an edit to a line that queued thousands
 * from walking the queue once for each line of their bodies.
 */
function sameQueue(a: HereQueue, b: HereQueue): boolean {
  if (a === b) {
    return true;
  }
  const size = a.to - a.from;
  if (size !== b.to - b.from) {
    return false;
  }
  if (a.docs === b.docs && a.from === b.from) {
    return true;
  }
  if (size > SAME_QUEUE_WALK) {
    return false;
  }
  for (let k = 0; k < size; k++) {
    const x = a.docs[a.from + k]!;
    const y = b.docs[b.from + k]!;
    if (x.strip !== y.strip || x.word !== y.word) {
      return false;
    }
  }
  return true;
}

/** Whether two stacks of parentheses are the same, without walking what they share. */
function sameParens(a: ParenStack | null, b: ParenStack | null): boolean {
  while (a !== b) {
    if (a === null || b === null || a.kind !== b.kind || a.hash !== b.hash) {
      return false;
    }
    a = a.rest;
    b = b.rest;
  }
  return true;
}

function sameShell(a: ShellState, b: ShellState): boolean {
  return (
    a === b ||
    (a.cases === b.cases &&
      a.command === b.command &&
      a.cont === b.cont &&
      a.mode === b.mode &&
      a.naming === b.naming &&
      a.pattern === b.pattern &&
      a.wantIn === b.wantIn &&
      // the queue first: it is bounded, and two stacks that are equal but share no
      // nodes -- every line of a re-lex pushes its own -- are walked in full
      sameQueue(a.heredocs, b.heredocs) &&
      sameParens(a.parens, b.parens))
  );
}

function pushParen(rest: ParenStack | null, kind: ShellParen): ParenStack {
  const code = kind === 'group' ? 1 : kind === 'sub' ? 2 : 3;
  return { hash: (Math.imul(rest?.hash ?? 0, 31) + code) | 0, kind, rest };
}

function queued(queue: HereQueue, doc: HereDoc): HereQueue {
  if (queue.from === queue.to) {
    return { docs: [doc], from: 0, to: 1 };
  }
  if (queue.docs.length === queue.to) {
    queue.docs.push(doc);
    return { docs: queue.docs, from: queue.from, to: queue.to + 1 };
  }
  return {
    docs: [...queue.docs.slice(queue.from, queue.to), doc],
    from: 0,
    to: queue.to - queue.from + 1,
  };
}

/**
 * Where the `$'...'` that starts at `from` ends on its line: after its closing
 * quote, at the end of the line where it has none, or one past it where a backslash
 * ended the line -- which is a string that goes on, as it does in a value read whole.
 */
function ansiEnd(text: string, from: number): number {
  const n = text.length;
  let j = from;
  for (; j < n; j++) {
    const c = text[j];
    if (c === '\\') {
      j++;
    } else if (c === "'") {
      return j + 1;
    }
  }
  return j > n ? n + 1 : n;
}

/**
 * POSIX shell, and the bash and zsh most of it is written in, a line at a time.
 *
 * The first word of a command is a `function` -- what is being run -- or a keyword,
 * or an assignment whose name is a `variable`; `$name`, `${...}` and the special
 * parameters are variables inside double quotes as well as outside them; quotes of
 * both kinds and `$'...'` are strings; a `#` that starts a word starts a comment; and
 * a here-document's body is a string up to its delimiter. A `$(...)` inside double
 * quotes is read as the command it is, quotes and all, and the string carries on
 * after it; a `case` pattern is a word and not a command. What is not read:
 * arithmetic as anything but operators, and the command inside a backquoted
 * substitution, which stays plain.
 *
 * @param text - The line, without its line break.
 * @param from - What the line before it left.
 * @param out - Where the spans go, as offsets into the line.
 * @returns What this line leaves.
 */
function lexShellLine(text: string, from: ShellState, out: Spans): ShellState {
  const n = text.length;
  let { cases, command, cont, heredocs, mode, naming, parens, pattern, wantIn } = from;
  /** The next `}` at or after what was last asked: see `finder()`. */
  let asked = -1;
  let found = -1;
  let i = 0;

  if (mode === 'code' && heredocs.from < heredocs.to) {
    // a here-document's body, which is a string up to a line that is its delimiter
    const doc = heredocs.docs[heredocs.from]!;
    const line = text.endsWith('\r') ? text.slice(0, -1) : text;
    if ((doc.strip ? line.replace(/^\t+/, '') : line) !== doc.word) {
      out.add(0, n + 1, 'string');
      return from;
    }
    const rest = { docs: heredocs.docs, from: heredocs.from + 1, to: heredocs.to };
    return { ...from, heredocs: rest.from === rest.to ? NO_HEREDOCS : rest };
  }

  /**
   * Where a `$` expansion ends, or `at` itself where the `$` starts none.
   *
   * @param at - The `$`.
   * @returns The offset after it.
   */
  const expansion = (at: number): number => {
    const next = text[at + 1];
    if (next === '{') {
      if (!(asked >= 0 && at + 2 >= asked && (found === -1 || found >= at + 2))) {
        asked = at + 2;
        found = text.indexOf('}', at + 2);
      }
      return found === -1 ? at + 2 : found + 1;
    }
    if (next !== undefined && /[A-Za-z_]/.test(next)) {
      SH_NAME.lastIndex = at + 1;
      return at + 1 + SH_NAME.exec(text)![0].length;
    }
    if (next !== undefined && /[\d@*#?$!-]/.test(next)) {
      return at + 2;
    }
    return at;
  };

  /**
   * A double-quoted string, with what it expands cut out of it as variables, read
   * to its close quote or to a `$(` -- whose command is read as a command, quotes
   * and all, before the string carries on after its `)`.
   *
   * @param start - Where the string's text starts: its quote, or just after a `)`.
   * @param at - Where to read from.
   * @param resumed - Whether it is the string a `)` went back to.
   * @returns Where reading stopped; past the line where the string goes on.
   */
  const doubleQuoted = (start: number, at: number, resumed: boolean): number => {
    let j = at;
    mode = 'code';
    while (j < n) {
      const c = text[j];
      if (c === '\\') {
        j += 2;
      } else if (c === '"') {
        out.add(start, j + 1, 'string');
        return j + 1;
      } else if (c === '$' && text[j + 1] === '(') {
        out.add(start, j, 'string');
        parens = pushParen(parens, 'string');
        command = text[j + 2] !== '(';
        return j + 2;
      } else if (c === '$' && expansion(j) > j) {
        const end = expansion(j);
        out.add(start, j, 'string');
        out.add(j, end, 'variable');
        start = end;
        j = end;
      } else {
        j++;
      }
    }
    out.add(start, n + 1, 'string');
    mode = resumed ? 'again' : 'double';
    return n;
  };

  // where the line before it left off, if it left off inside something
  if (mode === 'single') {
    const close = text.indexOf("'");
    out.add(0, close === -1 ? n + 1 : close + 1, 'string');
    i = close === -1 ? n : close + 1;
    mode = close === -1 ? 'single' : 'code';
  } else if (mode === 'double' || mode === 'again') {
    i = doubleQuoted(0, 0, mode === 'again');
    if (from.mode === 'again') {
      // the call this carries on was a `)`'s, which sets what follows it once it returns
      command = false;
    }
  } else if (mode === 'ansi') {
    const end = ansiEnd(text, 0);
    out.add(0, end, 'string');
    i = Math.min(end, n);
    mode = end > n ? 'ansi' : 'code';
  } else if (mode === 'word') {
    let j = 0;
    while (j < n && !SH_WORD_END.test(text[j]!)) {
      j += text[j] === '\\' ? 2 : 1;
    }
    if (cont !== '') {
      out.add(0, Math.min(j, n + 1), cont);
    }
    i = Math.min(j, n);
    mode = j > n ? 'word' : 'code';
    cont = j > n ? cont : '';
  }

  while (i < n) {
    const c = text[i]!;

    if (isBlank(c)) {
      i++;
      continue;
    }
    if (c === '#') {
      out.add(i, n, 'comment');
      i = n;
      continue;
    }
    if ((c === "'" || c === '"' || c === '$') && naming !== '') {
      // `case "$x" in`: the subject is a quoted word or an expansion, not a name
      wantIn = naming === 'function' ? '' : naming;
      naming = '';
    }
    if (c === "'") {
      const close = text.indexOf("'", i + 1);
      out.add(i, close === -1 ? n + 1 : close + 1, 'string');
      i = close === -1 ? n : close + 1;
      mode = close === -1 ? 'single' : 'code';
      command = false;
      continue;
    }
    if (c === '"') {
      command = false;
      i = doubleQuoted(i, i + 1, false);
      continue;
    }
    if (c === '$') {
      if (text[i + 1] === "'") {
        const end = ansiEnd(text, i + 2);
        out.add(i, end, 'string');
        i = Math.min(end, n);
        mode = end > n ? 'ansi' : 'code';
        command = false;
        continue;
      }
      if (text[i + 1] === '(') {
        const arithmetic = text[i + 2] === '(';
        parens = pushParen(parens, 'sub');
        i += 2;
        command = !arithmetic;
        continue;
      }
      const end = expansion(i);
      if (end > i) {
        out.add(i, end, 'variable');
        i = end;
      } else {
        i++;
      }
      command = false;
      continue;
    }
    if (c === '`') {
      i++;
      command = true;
      continue;
    }
    if ((c === ';' || c === '&' || c === '|') && !(c === '&' && text[i + 1] === '>')) {
      // `;;`, `;&` and `;;&` end a `case` branch, and a pattern comes next
      const branch = c === ';' && (text[i + 1] === ';' || text[i + 1] === '&');
      i += branch ? (text[i + 2] === '&' ? 3 : 2) : 1;
      command = true;
      naming = '';
      wantIn = '';
      pattern = branch && cases > 0;
      continue;
    }
    if (c === '(') {
      parens = pushParen(parens, 'group');
      i++;
      command = true;
      continue;
    }
    if (c === ')') {
      // a substitution's close leaves an argument, or the rest of the string it
      // was in; a group's, or a `case` pattern's, leaves a command
      const opened = parens?.kind;
      parens = parens?.rest ?? null;
      i++;
      if (opened === 'string') {
        i = doubleQuoted(i, i, true);
        command = false;
        continue;
      }
      command = opened !== 'sub';
      pattern = false;
      continue;
    }
    if (c === '<' || c === '>' || c === '&') {
      if (text.startsWith('<<', i) && text[i + 2] !== '<') {
        const read = heredoc(text, i);
        if (read.doc !== undefined) {
          heredocs = queued(heredocs, read.doc);
        }
        i = read.end;
      } else {
        // `>`, `>>`, `&>`, `>|`, and a `>&2` or `<&-` that names a descriptor
        i++;
        while (text[i] === '<' || text[i] === '>' || text[i] === '&' || text[i] === '|') {
          i++;
        }
        if (text[i - 1] === '&') {
          while ((text[i]! >= '0' && text[i]! <= '9') || text[i] === '-') {
            i++;
          }
        }
      }
      command = false;
      continue;
    }
    if ((c === '{' || c === '}') && (i + 1 >= n || /[\s;]/.test(text[i + 1]!))) {
      i++;
      command = c === '{';
      continue;
    }

    // a word: everything up to a separator, with a backslash escaping the next --
    // and at least one character, since a space the cases above do not name is one.
    // A backslash at the end of the line escapes the break, and the word goes on
    let j = i;
    while (j < n && !SH_WORD_END.test(text[j]!)) {
      j += text[j] === '\\' ? 2 : 1;
    }
    j = Math.max(j, i + 1);
    const word = text.slice(i, Math.min(j, n));
    /** What the rest of the word is drawn as, if it goes on over the break. */
    let token = '';

    if (naming !== '') {
      token = naming === 'function' ? 'function' : 'variable';
      out.add(i, j, token);
      wantIn = naming === 'function' ? '' : naming;
      naming = '';
      command = false;
    } else if (wantIn !== '' && word === 'in') {
      out.add(i, j, 'keyword');
      if (wantIn === 'case') {
        cases++;
        pattern = true;
      }
      wantIn = '';
      command = false;
    } else if (word === 'esac' && cases > 0) {
      out.add(i, j, 'keyword');
      cases--;
      pattern = false;
      command = false;
    } else if (pattern) {
      // a `case` pattern is a word to match, up to the `)` that ends it
    } else if (word === ']]' || (command && SH_KEYWORDS.has(word))) {
      out.add(i, j, 'keyword');
      naming = SH_NAME_NEXT.has(word) ? word : '';
      command = SH_COMMAND_NEXT.has(word);
    } else if (command && SH_ASSIGN.test(word)) {
      // `NAME=value` before a command: the name is a variable and a command follows
      SH_NAME.lastIndex = i;
      out.add(i, i + SH_NAME.exec(text)![0].length, 'variable');
    } else if (command) {
      token = 'function';
      out.add(i, j, token);
      command = false;
    } else if (/^\d+$/.test(word)) {
      out.add(i, j, 'number');
    }
    if (j > n) {
      mode = 'word';
      cont = token;
    }
    i = Math.min(j, n);
  }

  if (mode === 'code') {
    // the line break is the end of a command, and queues the bodies that follow it
    command = true;
    naming = '';
    wantIn = '';
  }
  const same =
    cases === from.cases &&
    command === from.command &&
    cont === from.cont &&
    heredocs === from.heredocs &&
    mode === from.mode &&
    naming === from.naming &&
    pattern === from.pattern &&
    wantIn === from.wantIn &&
    parens === from.parens;
  return same ? from : { cases, command, cont, heredocs, mode, naming, parens, pattern, wantIn };
}

/**
 * Reads a `<<` or `<<-` and the delimiter after it.
 *
 * @param text - The line.
 * @param at - The `<<`.
 * @returns The offset after the delimiter, and the here-document it queues, if it names one.
 */
function heredoc(text: string, at: number): { doc: HereDoc | undefined; end: number } {
  let j = at + 2;
  const strip = text[j] === '-';
  if (strip) {
    j++;
  }
  while (text[j] === ' ' || text[j] === '\t') {
    j++;
  }
  const quote = text[j] === "'" || text[j] === '"' ? text[j] : undefined;
  if (quote !== undefined) {
    j++;
  }
  SH_NAME.lastIndex = j;
  const word = SH_NAME.exec(text)?.[0];
  if (word === undefined) {
    return { doc: undefined, end: at + 2 };
  }
  j += word.length;
  if (quote !== undefined && text[j] === quote) {
    j++;
  }
  return { doc: { strip, word }, end: j };
}

// -- YAML -------------------------------------------------------------------------

const YAML_CONSTANT = /^(?:true|false|yes|no|on|off|null|~)$/i;
const YAML_NUMBER =
  /^[-+]?(?:\d[\d_]*(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|0x[\da-fA-F]+|0o[0-7]+|\.inf|\.Inf|\.INF|\.nan|\.NaN|\.NAN)$/;

/**
 * One line of YAML.
 *
 * A key before its `:` is a `property`, a quoted scalar a string, a plain one a
 * `constant` or a `number` where it reads as one and nothing otherwise, an anchor and
 * an alias `variable`s, a tag a `type`, a `---` or `...` a `meta`, and a block
 * scalar's lines -- everything indented under a `|` or a `>` -- a string. Inside a
 * flow collection, `{` and `[`, each item is read the same way. What is not read: a
 * quoted scalar folded over several lines, which is a string to the end of its first,
 * and the `?` complex key.
 *
 * @param code - The line, without its line break.
 * @param block - The indentation of the line that opened the block scalar this line
 *   may be in, or -1 outside one.
 * @param out - Where the spans go, as offsets into the line.
 * @returns The block scalar left open.
 */
function lexYamlLine(code: string, block: number, out: Spans): number {
  const end = code.length;
  let i = 0;
  while (code[i] === ' ') {
    i++;
  }
  const indent = i;
  let stop = end;
  while (stop > i && isBlank(code[stop - 1])) {
    stop--;
  }

  if (block >= 0) {
    if (i >= stop || indent > block) {
      out.add(i, stop, 'string');
      return block;
    }
    block = -1;
  }

  if ((code.startsWith('---', i) || code.startsWith('...', i)) && indent === 0) {
    const after = code[i + 3];
    if (after === undefined || isBlank(after)) {
      out.add(i, i + 3, 'meta');
      i += 3;
    }
  }

  // `- ` list markers, any number of them
  for (;;) {
    while (isBlank(code[i])) {
      i++;
    }
    if (code[i] === '-' && (i + 1 >= stop || isBlank(code[i + 1]))) {
      i++;
    } else {
      break;
    }
  }

  if (code[i] === '#') {
    out.add(i, stop, 'comment');
    return block;
  }

  // a block scalar ends at the first line indented no deeper than the node
  // that holds it: the key, whose column is past any `- ` markers -- so in
  // `- run: |` the item's next key, `env:`, ends it -- or, for a bare `- |`
  // with no key, the line itself
  const keyAt = i;
  i = yamlKey(code, i, stop, out);
  if (yamlValue(code, i, stop, out)) {
    block = i > keyAt ? keyAt : indent;
  }
  return block;
}

/**
 * Reads a key and its `:` if the line has one there, and colours it.
 *
 * @returns Where the value starts: after the `:`, or `at` where there is no key.
 */
function yamlKey(code: string, at: number, stop: number, out: Spans): number {
  const c = code[at];
  if (c === '"' || c === "'") {
    const end = yamlQuoted(code, at, stop);
    let j = end;
    while (isBlank(code[j]) && j < stop) {
      j++;
    }
    if (code[j] === ':' && (j + 1 >= stop || isBlank(code[j + 1]))) {
      out.add(at, end, 'property');
      return j + 1;
    }
    return at;
  }
  if (c === '{' || c === '[' || c === '|' || c === '>' || c === undefined) {
    return at;
  }
  for (let j = at; j < stop; j++) {
    const here = code[j];
    if (here === '#' && j > at && isBlank(code[j - 1])) {
      return at;
    }
    if (here === ':' && (j + 1 >= stop || isBlank(code[j + 1]))) {
      let keyEnd = j;
      while (keyEnd > at && isBlank(code[keyEnd - 1])) {
        keyEnd--;
      }
      out.add(at, keyEnd, 'property');
      return j + 1;
    }
  }
  return at;
}

/**
 * Where a quoted scalar ends on its line: `''` is a quote inside single quotes and a
 * backslash escapes inside double ones.
 */
function yamlQuoted(code: string, at: number, stop: number): number {
  const quote = code[at];
  for (let j = at + 1; j < stop; j++) {
    const c = code[j];
    if (quote === '"' && c === '\\') {
      j++;
    } else if (c === quote) {
      if (quote === "'" && code[j + 1] === "'") {
        j++;
      } else {
        return j + 1;
      }
    }
  }
  return stop;
}

/**
 * Reads a value to the end of its line and colours it.
 *
 * @returns Whether it opened a block scalar, whose lines follow.
 */
function yamlValue(code: string, at: number, stop: number, out: Spans): boolean {
  let i = at;
  let flow = 0;

  while (i < stop) {
    const c = code[i]!;
    if (isBlank(c)) {
      i++;
      continue;
    }
    if (c === '#' && (i === at || isBlank(code[i - 1]))) {
      out.add(i, stop, 'comment');
      return false;
    }
    if (c === '"' || c === "'") {
      const end = yamlQuoted(code, i, stop);
      let j = end;
      while (isBlank(code[j]) && j < stop) {
        j++;
      }
      out.add(i, end, flow > 0 && code[j] === ':' ? 'property' : 'string');
      i = end;
      continue;
    }
    if (c === '{' || c === '[') {
      flow++;
      i++;
      continue;
    }
    if (c === '}' || c === ']') {
      flow = Math.max(0, flow - 1);
      i++;
      continue;
    }
    if (c === ',' || (c === ':' && flow > 0)) {
      i++;
      continue;
    }
    if (flow === 0 && (c === '|' || c === '>')) {
      let j = i + 1;
      while (j < stop && /[-+0-9]/.test(code[j]!)) {
        j++;
      }
      while (isBlank(code[j]) && j < stop) {
        j++;
      }
      if (j >= stop || code[j] === '#') {
        if (j < stop) {
          out.add(j, stop, 'comment');
        }
        return true;
      }
    }

    // a plain scalar, or an anchor, an alias or a tag: one word in a flow, and the
    // rest of the line before a comment outside one
    let j = i;
    while (j < stop) {
      const here = code[j]!;
      if (here === '#' && isBlank(code[j - 1])) {
        break;
      }
      if (flow > 0 && (here === ',' || here === '}' || here === ']')) {
        break;
      }
      if (flow > 0 && here === ':' && (j + 1 >= stop || isBlank(code[j + 1]))) {
        break;
      }
      if ((c === '&' || c === '*' || c === '!') && isBlank(here)) {
        break;
      }
      j++;
    }
    let end = j;
    while (end > i && isBlank(code[end - 1])) {
      end--;
    }
    const word = code.slice(i, end);
    if (c === '&' || c === '*') {
      out.add(i, end, 'variable');
    } else if (c === '!') {
      out.add(i, end, 'type');
    } else if (flow > 0 && code[j] === ':') {
      out.add(i, end, 'property');
    } else if (YAML_CONSTANT.test(word)) {
      out.add(i, end, 'constant');
    } else if (YAML_NUMBER.test(word)) {
      out.add(i, end, 'number');
    }
    i = Math.max(j, i + 1);
  }

  return false;
}

// -- Markdown ---------------------------------------------------------------------

const MD_FENCE = /^ {0,3}(`{3,}|~{3,})/;
const MD_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const MD_RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|={3,}[ \t]*)$/;
const MD_LIST = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)/;
const MD_AUTOLINK = /<[A-Za-z][\w+.-]*:[^\s<>]*>/y;

/**
 * What a line of Markdown leaves to the next: a fence, and the lexer inside it, or an
 * HTML comment still open. Immutable, like every state a `LineLexer` carries.
 */
interface MarkdownState {
  /** Inside a comment that began at the start of a line and has not been closed. */
  readonly comment: boolean;
  /** Inside a fenced block, or `null`. */
  readonly fence: MarkdownFence | null;
}

/** A fenced block that is open: what closes it, and how its body is read. */
interface MarkdownFence {
  /** A backtick or a `~`, which is the only character that closes it. */
  readonly char: string;
  /** How many of them opened it, which is the fewest that close it. */
  readonly length: number;
  /** The lexer of the language the info string names, or `undefined` where the body is `code`. */
  readonly lexer: StepLexer | undefined;
  /** What the lexer is in, at the start of the next line. */
  readonly state: unknown;
}

const MARKDOWN_START: MarkdownState = { comment: false, fence: null };

function sameMarkdown(a: MarkdownState, b: MarkdownState): boolean {
  if (a === b) {
    return true;
  }
  const x = a.fence;
  const y = b.fence;
  if (a.comment !== b.comment || (x === null) !== (y === null)) {
    return false;
  }
  return (
    x === y ||
    (x!.char === y!.char &&
      x!.length === y!.length &&
      x!.lexer === y!.lexer &&
      (x!.lexer === undefined || sameState(x!.lexer, x!.state, y!.state)))
  );
}

/** Whether a line, trimmed, is the end of the fence that is open. */
function endsFence(trimmed: string, fence: MarkdownFence): boolean {
  if (trimmed.length < fence.length || trimmed[0] !== fence.char) {
    return false;
  }
  for (let i = 1; i < trimmed.length; i++) {
    if (trimmed[i] !== fence.char) {
      return false;
    }
  }
  return true;
}

/**
 * One line of Markdown source, which is what an editor for a README shows.
 *
 * A heading line is a `heading`, a thematic break or a setext underline a `meta`, a
 * fenced block's fences `meta` and its body `code` -- or the body highlighted in its
 * own language, where the fence names one this module reads, so a JSON block in a
 * README is coloured as JSON. Inline: a code span is `code`, a link's text `link`
 * and its destination a `string`, an autolink a `link`, `**strong**` and `*emphasis*`
 * their own names, and an HTML comment a `comment`. A list marker and a quote's `>`
 * are left plain. Indented code is not told from a list's continuation and is left
 * as text.
 *
 * What crosses a line break is a fenced block, which runs to its closing fence or to
 * the end of the value, with the lexer of its language and that lexer's own state;
 * and an HTML comment that begins a line, which runs to its `-->`. Every inline scan
 * is bounded by its line, so the rest of a line is read from the line alone.
 *
 * @param text - The line.
 * @param from - What the line before it left.
 * @param next - The line after it, read only inside a fence, to know it is the last.
 * @param out - Where its spans go.
 * @returns What it leaves.
 */
function lexMarkdownLine(
  text: string,
  from: MarkdownState,
  next: string | undefined,
  out: Spans
): MarkdownState {
  const fence = from.fence;
  if (fence !== null) {
    return fencedLine(text, from, fence, next, out);
  }

  if (from.comment) {
    const close = text.indexOf('-->');
    if (close === -1) {
      out.add(0, text.length + 1, 'comment');
      return from;
    }
    out.add(0, close + 3, 'comment');
    return MARKDOWN_START;
  }

  const opener = MD_FENCE.exec(text);
  if (opener) {
    const marker = opener[1]!;
    const info = text.trim().slice(marker.length).trim().split(/\s/, 1)[0];
    const language = codeLanguage(info);
    // a fence of Markdown in Markdown is code, which is not read again
    const lexer =
      language === undefined || language === 'markdown' ? undefined : LINE_LEXERS[language];
    out.add(0, text.length, 'meta');
    return {
      comment: false,
      fence: { char: marker[0]!, length: marker.length, lexer, state: lexer?.start() },
    };
  }

  if (text.trimStart().startsWith('<!--')) {
    const open = text.indexOf('<!--');
    const close = text.indexOf('-->', open + 4);
    if (close === -1) {
      out.add(open, text.length + 1, 'comment');
      return { comment: true, fence: null };
    }
    // what follows the comment on its line is not read
    out.add(open, close + 3, 'comment');
    return MARKDOWN_START;
  }

  if (MD_HEADING.test(text)) {
    out.add(0, text.length, 'heading');
  } else if (MD_RULE.test(text)) {
    out.add(text.length - text.trimStart().length, text.length, 'meta');
  } else {
    // the quote markers, then the list marker, are skipped as plain
    let at = 0;
    while (text[at] === ' ' || text[at] === '>') {
      at++;
    }
    // SIG-1251 TEMPORARY PLANT: a quadratic in the quote path, on only while a test says so
    if (text[0] === '>' && (globalThis as unknown as { __PLANT?: boolean }).__PLANT === true) {
      let sink = 0;
      for (let k = 0; k < out.base; k += 32) {
        sink += k;
      }
      (globalThis as unknown as { __SINK?: number }).__SINK = sink;
    }
    const list = MD_LIST.exec(text.slice(at));
    if (list) {
      at += list[0].length;
    }
    inline(text, at, text.length, out, closers(text));
  }
  return from;
}

/**
 * A line inside a fenced block: its closing fence, or a line of its body.
 *
 * The fences are `meta`; the body is highlighted in the language the info string
 * names, where this module reads it and it is not Markdown again, and is `code`
 * otherwise. A fence that never closes runs to the end, as CommonMark says. The break
 * before the closing fence is the fence's and not the body's, which is why the last
 * line of a body has to know the line after it is the fence -- `peeks()` -- and ends
 * its spans where the line does and not one past.
 */
function fencedLine(
  text: string,
  from: MarkdownState,
  fence: MarkdownFence,
  next: string | undefined,
  out: Spans
): MarkdownState {
  if (endsFence(text.trim(), fence)) {
    out.add(0, text.length, 'meta');
    return MARKDOWN_START;
  }

  const last = next !== undefined && endsFence(next.trim(), fence);
  const limit = out.limit;
  if (last) {
    out.limit = Math.min(limit, out.base + text.length);
  }
  let state = fence.state;
  if (fence.lexer === undefined) {
    out.add(0, text.length + 1, 'code');
  } else {
    // the body is a value of its own, so its last line has no line after it
    const peek = !last && fence.lexer.peeks?.(state) === true ? next : undefined;
    state = fence.lexer.step(text, state, peek, out);
  }
  out.limit = limit;
  return state === fence.state ? from : { comment: false, fence: { ...fence, state } };
}

/** Where the next `needle` is at or after `at` and before `end`, or -1. */
type Closer = (needle: string, at: number, end: number) => number;

/**
 * The searches for a closing delimiter, one per delimiter, over the text it is made for.
 *
 * Made once per line, over that line's own text: a search that finds nothing is
 * remembered, so a line of a thousand unclosed `*`s costs one scan for a `*` and not a
 * thousand, and no search can run past the line it was asked about.
 */
function closers(code: string): Closer {
  const finders = new Map<string, (at: number) => number>();
  return (needle, at, end) => {
    let find = finders.get(needle);
    if (find === undefined) {
      find = finder(code, needle);
      finders.set(needle, find);
    }
    const found = find(at);
    return found === -1 || found + needle.length > end ? -1 : found;
  };
}

/**
 * The inline marks of one line of text.
 *
 * Every search for a closer is bounded by the line and remembered once it fails, so
 * a line of a thousand unclosed `*`s costs one scan for a `*` rather than a thousand.
 */
function inline(code: string, from: number, end: number, out: Spans, find: Closer): void {
  const next = (needle: string, at: number): number => find(needle, at, end);
  const ticks = backtickRuns(code, from, end, find);
  let i = from;

  while (i < end) {
    const c = code[i]!;

    if (c === '\\') {
      i += 2;
      continue;
    }

    if (c === '`') {
      const run = ticks.closer(i);
      if (run.close === -1) {
        i += run.length;
      } else {
        out.add(i, run.close + run.length, 'code');
        i = run.close + run.length;
      }
      continue;
    }

    if (c === '<') {
      if (code.startsWith('<!--', i)) {
        const close = next('-->', i + 4);
        if (close !== -1) {
          out.add(i, close + 3, 'comment');
          i = close + 3;
          continue;
        }
      }
      MD_AUTOLINK.lastIndex = i;
      const link = MD_AUTOLINK.exec(code)?.[0];
      if (link !== undefined && i + link.length <= end) {
        out.add(i, i + link.length, 'link');
        i += link.length;
        continue;
      }
      i++;
      continue;
    }

    if (c === '[' || (c === '!' && code[i + 1] === '[')) {
      const open = c === '!' ? i + 1 : i;
      const shut = next(']', open + 1);
      if (shut !== -1 && code[shut + 1] === '(') {
        const paren = next(')', shut + 2);
        if (paren !== -1) {
          out.add(i, shut + 1, 'link');
          out.add(shut + 1, paren + 1, 'string');
          i = paren + 1;
          continue;
        }
      }
      i = open + 1;
      continue;
    }

    if (c === '*' || c === '_') {
      const double = code[i + 1] === c;
      const marker = double ? c + c : c;
      const after = code[i + marker.length];
      const before = code[i - 1];
      const opens =
        after !== undefined &&
        !/\s/.test(after) &&
        !(c === '_' && before !== undefined && /[\p{L}\p{N}]/u.test(before));
      if (opens) {
        const close = next(marker, i + marker.length + 1);
        if (close !== -1 && !/\s/.test(code[close - 1]!)) {
          out.add(i, close + marker.length, double ? 'strong' : 'emphasis');
          i = close + marker.length;
          continue;
        }
      }
      i += marker.length;
      continue;
    }

    i++;
  }
}

/**
 * The backtick runs of a line, read once, and the closer of each.
 *
 * A code span is closed by the next run of exactly as many backticks, so a line of
 * runs of every length would be a search per run; reading the runs once and walking
 * a cursor per length makes it one pass.
 */
function backtickRuns(
  code: string,
  from: number,
  end: number,
  find: Closer
): { closer: (at: number) => { close: number; length: number } } {
  const byLength = new Map<number, number[]>();
  const lengthAt = new Map<number, number>();
  for (let j = find('`', from, end); j !== -1;) {
    let k = j;
    while (k < end && code[k] === '`') {
      k++;
    }
    const length = k - j;
    lengthAt.set(j, length);
    let list = byLength.get(length);
    if (list === undefined) {
      list = [];
      byLength.set(length, list);
    }
    list.push(j);
    j = find('`', k, end);
  }
  const cursor = new Map<number, number>();

  return {
    closer: (at) => {
      const length = lengthAt.get(at) ?? 1;
      const list = byLength.get(length) ?? [];
      let index = cursor.get(length) ?? 0;
      while (index < list.length && list[index]! <= at) {
        index++;
      }
      cursor.set(length, index);
      return { close: index < list.length ? list[index]! : -1, length };
    },
  };
}

// -- diff -------------------------------------------------------------------------

const DIFF_META =
  /^(?:diff |index |new file mode|deleted file mode|old mode|new mode|similarity index|dissimilarity index|rename from|rename to|copy from|copy to|Binary files )/;

/**
 * One line of a unified diff, as `diff -u` and `git diff` print it.
 *
 * An added line is `inserted`, a removed one `deleted`, a file header -- `---`
 * followed by `+++`, which is what tells it from a removed line that starts `--` --
 * and git's own lines are `meta`, a hunk's `@@ ... @@` is a `hunk` and the heading
 * after it plain, and `\ No newline at end of file` a `comment`. The diff view draws
 * a patch itself; this is for a patch in a text area, a document or a pager.
 *
 * The one lexer whose answer for a line depends on the line after it: a `---` is a
 * header only when a `+++` follows, so it reads `next`.
 *
 * @param text - The line, without its line break.
 * @param header - Whether this line is the `+++` of a header whose `---` was the line before.
 * @param next - The line after it, if there is one.
 * @param out - Where the spans go, as offsets into the line.
 * @returns Whether the next line is a `+++`.
 */
function lexDiffLine(text: string, header: boolean, next: string | undefined, out: Spans): boolean {
  const end = text.length;
  let opens = false;

  if (header) {
    out.add(0, end, 'meta');
  } else if (text.startsWith('--- ') && next !== undefined && next.startsWith('+++ ')) {
    out.add(0, end, 'meta');
    opens = true;
  } else if (text.startsWith('@@')) {
    const close = text.indexOf('@@', 2);
    out.add(0, close === -1 ? end : close + 2, 'hunk');
  } else if (text[0] === '+') {
    out.add(0, end, 'inserted');
  } else if (text[0] === '-') {
    out.add(0, end, 'deleted');
  } else if (text[0] === '\\') {
    out.add(0, end, 'comment');
  } else if (DIFF_META.test(text)) {
    out.add(0, end, 'meta');
  }

  return opens;
}
