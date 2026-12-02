/**
 * Reading the structure of some code without parsing it: where the brackets are
 * that matter, whether it ends inside a template literal, and which statements
 * at the top level begin with a declaration.
 *
 * The lexer is `highlightCode()`, which is what colours the line as well -- so
 * "a bracket inside a string" is the same answer to the editor and to this. It is a
 * lexer and not a grammar, which is all any of this needs: a bracket that closes,
 * and a keyword at the start of a statement.
 */

import { strip } from './strip.ts';
import { highlightCode } from '@ttylabs/sigil/components/highlight';
import vm from 'node:vm';

/** What a scan of some code found. */
export interface Scan {
  /** How many brackets are open at the end. Negative when there are more closes than opens. */
  readonly open: number;
  /**
   * The code with every string, comment and regular expression blanked to spaces, so
   * a position means the same here as in the code. A template literal's `${` and the
   * `}` that closes it are kept, as a `{` and a `}`, so that the brackets balance.
   */
  readonly skeleton: string;
  /** Bracket depth before each character, or after it for a closing one. */
  readonly depth: readonly number[];
  /** Whether the code ends inside a template literal or a block comment. */
  readonly unfinished: boolean;
}

/** Tokens whose characters are not code. */
const BLANK = new Set(['comment', 'regexp', 'string']);

/** A backtick that is not escaped, which closes a template. */
function closes(text: string): boolean {
  if (text.length < 2 || !text.endsWith('`')) {
    return false;
  }
  let slashes = 0;
  for (let i = text.length - 2; i >= 0 && text[i] === '\\'; i--) {
    slashes++;
  }
  return slashes % 2 === 0;
}

/**
 * Scans some code.
 *
 * @param code - TypeScript or JavaScript.
 * @param lang - Which, for the lexer.
 * @returns What was found.
 */
export function scan(code: string, lang = 'ts'): Scan {
  const chars = code.split('');
  let unfinished = false;
  for (const span of highlightCode(code, lang)) {
    if (!BLANK.has(span.token)) {
      continue;
    }
    const text = code.slice(span.start, span.end);
    for (let i = span.start; i < span.end; i++) {
      if (chars[i] !== '\n') {
        chars[i] = ' ';
      }
    }
    if (span.token === 'string') {
      // `a${` opens an expression and `}b` closes one: the brackets of a template
      if (text.startsWith('}')) {
        chars[span.start] = '}';
      }
      if (text.endsWith('${')) {
        chars[span.end - 1] = '{';
      }
      const template = text.startsWith('`') || text.startsWith('}');
      if (span.end === code.length && template && !closes(text) && !text.endsWith('${')) {
        unfinished = true;
      }
    } else if (
      span.token === 'comment' &&
      span.end === code.length &&
      text.startsWith('/*') &&
      !(text.length >= 4 && text.endsWith('*/'))
    ) {
      unfinished = true;
    }
  }

  const skeleton = chars.join('');
  const depth: number[] = [];
  let open = 0;
  for (const char of skeleton) {
    if (char === '(' || char === '[' || char === '{') {
      depth.push(open);
      open++;
    } else if (char === ')' || char === ']' || char === '}') {
      open--;
      depth.push(open);
    } else {
      depth.push(open);
    }
  }
  return { depth, open, skeleton, unfinished };
}

/**
 * Whether Enter should start another row rather than run what is there: a bracket is
 * still open, or a template literal or a block comment is.
 *
 * That is all it says, as `isContinued()` does not parse: `x +` at the end of a line is
 * for the evaluator to answer, with the error it gives. **The lexer is asked first and
 * the engine second for brackets**: a lexer cannot tell a division from a regular
 * expression after a `)` (`if (ok) /\(/.test(s)`), so a bracket it counts open may be
 * inside a regex, and a line that compiles is a finished line whatever was counted. A
 * line that does not compile is held, which is the answer for every real open bracket
 * and the one that cannot trap anybody: Ctrl-C clears it.
 *
 * @param text - Every row so far, joined with a line break.
 * @returns Whether it is unfinished.
 */
export function isContinued(text: string): boolean {
  const found = scan(text, 'ts');
  if (found.unfinished) {
    return true;
  }
  if (found.open <= 0) {
    return false;
  }
  try {
    // compiled and not run; a top-level `await` only compiles in a function
    const js = strip(text);
    new vm.Script(/\bawait\b/.test(found.skeleton) ? `(async () => {\n${js}\n})` : js);
    return false;
  } catch {
    return true;
  }
}

/** A declaration at the start of a statement at the top level. */
export interface Declaration {
  /** `const`, `let`, `var`, `function` or `class` -- `async function` is `function`. */
  readonly keyword: 'class' | 'const' | 'function' | 'let' | 'var';
  /** Where the statement starts, which is where its keyword does. */
  readonly start: number;
  /** Where the keyword ends and what it declares begins. */
  readonly after: number;
  /**
   * Where the statement ends: its `;`, a line break at the top level, or the end -- and for
   * a function or a class, the brace that closes its body.
   */
  readonly end: number;
}

const START = /^(?:async\s+function|const|let|var|function|class)(?![\w$])\s*/;

/**
 * The statements that begin with a declaration, at the top level of the code.
 *
 * @param found - The scan of the code.
 * @returns Them, in order.
 */
export function declarations(found: Scan): Declaration[] {
  const { depth, skeleton } = found;
  const out: Declaration[] = [];
  let boundary = true;
  for (let i = 0; i < skeleton.length; i++) {
    const char = skeleton.charAt(i);
    if (/\s/.test(char)) {
      if (char === '\n' && depth[i] === 0) {
        boundary = true;
      }
      continue;
    }
    if (boundary && depth[i] === 0) {
      const match = START.exec(skeleton.slice(i));
      if (match !== null) {
        const after = i + match[0].length;
        const word = match[0].trim().split(/\s+/).at(-1) as Declaration['keyword'];
        // a function or a class declaration ends at its body's brace, and what follows it
        // on the line is a statement of its own: `function f() {} const x = await f()`
        const body =
          word === 'function' || word === 'class' ? bodyOf(skeleton, after, depth) : undefined;
        let end = body?.end ?? after;
        if (body === undefined) {
          while (
            end < skeleton.length &&
            !(depth[end] === 0 && /[;\n]/.test(skeleton.charAt(end)))
          ) {
            end++;
          }
        }
        out.push({ after, end, keyword: word, start: i });
        i = end - 1;
        boundary = body !== undefined;
        continue;
      }
    }
    boundary = depth[i] === 0 && (char === ';' || char === '}');
  }
  return out;
}

/**
 * The body of a function or a class declaration: from the first `{` at the top level
 * after its keyword to just past the `}` that closes it. Its parameters and an `extends`
 * call are inside a bracket, so the first braces at the top level are the body's own.
 *
 * @param skeleton - The scan's skeleton of the code.
 * @param from - Where the keyword ends.
 * @param depth - The scan's bracket depth at each character.
 * @returns The range, or `undefined` where the body is not closed.
 */
export function bodyOf(
  skeleton: string,
  from: number,
  depth: readonly number[]
): { start: number; end: number } | undefined {
  let start: number | undefined;
  for (let i = from; i < skeleton.length; i++) {
    if (depth[i] !== 0) {
      continue;
    }
    if (start === undefined && skeleton[i] === '{') {
      start = i;
    } else if (start !== undefined && skeleton[i] === '}') {
      return { start, end: i + 1 };
    }
  }
  return undefined;
}

/**
 * The names a pattern binds: `a`, `{ a, b: c }` and `[a, , b]`, one level deep.
 *
 * @param pattern - What stands between the keyword and its `=`.
 * @returns The names, or `undefined` where it nests deeper than this reads.
 */
export function patternNames(pattern: string): string[] | undefined {
  const text = pattern.trim();
  if (/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(text)) {
    return [text];
  }
  if (!/^[{[]/.test(text)) {
    return undefined;
  }
  const names: string[] = [];
  const inner = text.slice(1, -1);
  if (/[{[]/.test(inner)) {
    return undefined;
  }
  for (const part of inner.split(',')) {
    const piece = part.split('=')[0]?.trim() ?? '';
    const target = (piece.includes(':') ? piece.slice(piece.indexOf(':') + 1) : piece)
      .replace(/^\.\.\./, '')
      .trim();
    if (target === '') {
      continue;
    }
    if (!/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(target)) {
      return undefined;
    }
    names.push(target);
  }
  return names;
}

/**
 * The names bound by `const`, `let` and `class` at the top level of some code: the ones
 * that are lexical, and so shadow a property of the global of the same name.
 *
 * @param js - Code that has had its types stripped.
 * @returns The names.
 */
export function lexicalNames(js: string): string[] {
  const found = scan(js, 'js');
  const names: string[] = [];
  for (const declaration of declarations(found)) {
    if (['class', 'const', 'let'].includes(declaration.keyword)) {
      names.push(...declaredIn(found, declaration));
    }
  }
  return [...new Set(names)];
}

/**
 * Every name the declarations at the top level of some code bind, where they can be
 * read. A pattern nested deeper than `patternNames()` reads is left out: this is for
 * completion, and a name that is missing from a list is a smaller failure than one that
 * is invented.
 *
 * @param js - Code that has had its types stripped.
 * @returns The names.
 */
export function declaredNames(js: string): string[] {
  const found = scan(js, 'js');
  const names: string[] = [];
  for (const declaration of declarations(found)) {
    names.push(...declaredIn(found, declaration));
  }
  return [...new Set(names)];
}

/** The names one declaration binds. */
function declaredIn(found: Scan, declaration: Declaration): string[] {
  const rest = found.skeleton.slice(declaration.after, declaration.end);
  if (declaration.keyword === 'function' || declaration.keyword === 'class') {
    const name = /^\*?\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(rest)?.[1];
    return name === undefined ? [] : [name];
  }
  // each declarator: what is before its `=`, up to a comma at the top level
  const names: string[] = [];
  let from = declaration.after;
  for (let at = declaration.after; at <= declaration.end; at++) {
    const char = at === declaration.end ? ',' : found.skeleton.charAt(at);
    if (char === ',' && (at === declaration.end || found.depth[at] === 0)) {
      const declarator = found.skeleton.slice(from, at);
      const equals = declarator.indexOf('=');
      names.push(...(patternNames(equals < 0 ? declarator : declarator.slice(0, equals)) ?? []));
      from = at + 1;
    }
  }
  return names;
}
