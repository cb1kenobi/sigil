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

import { strip, TypeScriptError } from './strip.ts';
import { highlightCode } from '@ttylabs/sigil/components/highlight';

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
  /** Where each comment is, which the skeleton cannot tell from a string. */
  readonly comments: readonly { readonly start: number; readonly end: number }[];
}

/** Tokens whose characters are not code. */
const BLANK = new Set(['comment', 'regexp', 'string']);

/** A backtick that is not escaped, which closes a template. */
function closes(text: string, quote = '`'): boolean {
  if (text.length < 2 || !text.endsWith(quote)) {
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
  const comments: { start: number; end: number }[] = [];
  let unfinished = false;
  for (const span of highlightCode(code, lang)) {
    if (!BLANK.has(span.token)) {
      continue;
    }
    const text = code.slice(span.start, span.end);
    if (span.token === 'comment') {
      comments.push({ end: span.end, start: span.start });
    }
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
  return { comments, depth, open, skeleton, unfinished };
}

/**
 * The primitive literal that ends at a place in some code, if one does: a string, a
 * template without a substitution, a number or `true` or `false`, bare or in parentheses.
 *
 * What it answers is a stand-in of the same kind -- `''`, `0` or `0n` -- and not the value
 * the code wrote, since the only use is to ask what the wrapper's prototype has and nothing
 * here may evaluate a thing the person typed. A number that is only digits is not one when a
 * dot follows, as `42.` is the number and the dot a decimal point; `42..`, `1.5.` and
 * `(42).` are numbers with a member after them. A template that is tagged is a call.
 *
 * @param code - TypeScript, as typed.
 * @param end - Where the literal would end: the index of the dot after it.
 * @returns Where the literal starts and a value of its kind, or `undefined`.
 */
export function literalEndingAt(
  code: string,
  end: number
): { readonly start: number; readonly value: unknown } | undefined {
  const spans = highlightCode(code, 'ts');
  const read = (to: number): { start: number; value: unknown } | undefined => {
    if (code.charAt(to - 1) === ')') {
      let inner = to - 1;
      while (inner > 0 && /\s/.test(code.charAt(inner - 1))) {
        inner--;
      }
      const found = read(inner);
      if (found === undefined) {
        return undefined;
      }
      let open = found.start;
      while (open > 0 && /\s/.test(code.charAt(open - 1))) {
        open--;
      }
      // `f(42)`, `a[0](42)`, `f?.(42)`, `f<T>(42)`, `f!(42)` and `function () {}(42)` are calls, and
      // what is in the parentheses is an argument
      let before = open - 1;
      while (before > 0 && /\s/.test(code.charAt(before - 1))) {
        before--;
      }
      const prior = code.charAt(before - 1);
      // a `>` or a `!` that touches the paren and a name is a type argument list or an assertion;
      // one with space round it is a comparison or a negation, and `=>` is an arrow
      const attached = before === open - 1;
      const name = /[\p{ID_Continue}$)\]]/u;
      const call =
        name.test(prior) ||
        prior === '}' ||
        (prior === '.' && code.charAt(before - 2) === '?') ||
        (attached && prior === '>' && /[\p{ID_Continue}$>)\]]/u.test(code.charAt(before - 2))) ||
        (attached && prior === '!' && name.test(code.charAt(before - 2)));
      return code.charAt(open - 1) === '(' && !call
        ? { start: open - 1, value: found.value }
        : undefined;
    }
    const span = spans.find((s) => s.end === to);
    if (span === undefined) {
      return undefined;
    }
    const text = code.slice(span.start, span.end);
    if (span.token === 'number') {
      // a number of only digits is followed by its own decimal point, not a member
      if (/^[\d_]+$/.test(text) && code.charAt(to) === '.') {
        return undefined;
      }
      return { start: span.start, value: text.endsWith('n') ? 0n : 0 };
    }
    if (span.token === 'constant') {
      // `a.true` is a property that is called that
      return (text === 'true' || text === 'false') && code.charAt(span.start - 1) !== '.'
        ? { start: span.start, value: false }
        : undefined;
    }
    if (span.token !== 'string' || text.length < 2) {
      return undefined;
    }
    const quote = text.charAt(0);
    if ((quote !== '"' && quote !== "'" && quote !== '`') || !closes(text, quote)) {
      return undefined;
    }
    if (quote === '`') {
      // a tag makes it a call
      let before = span.start;
      while (before > 0 && /\s/.test(code.charAt(before - 1))) {
        before--;
      }
      if (/[\p{ID_Continue}$)\]]/u.test(code.charAt(before - 1))) {
        return undefined;
      }
    }
    return { start: span.start, value: '' };
  };
  return read(end);
}

/**
 * Whether the stripper's error is about running out of text rather than about a character.
 *
 * The stripper prints the line the error is on, and under it a row of `^` at the character
 * it did not accept -- and no row at all where the input ended, since there is no character
 * to point at. That is the one place a position is given (the error has no other field than
 * its message), so it is what is read. Where the shape is not there -- a Node that prints
 * it differently -- the answer is "ran out", which is the one that holds the line.
 *
 * @param error - What `strip()` threw.
 */
function ranOut(error: unknown): boolean {
  if (!(error instanceof SyntaxError)) {
    return !(error instanceof TypeScriptError);
  }
  const cause = error.cause as { stack?: string } | undefined;
  // what is printed before the error's own line: `:2`, the line before the one it is on where
  // there is one, that line, and under it the carets. A line of nothing but `^` in the code
  // would read as one; it is not worth a second reading of the text to tell
  const stack = cause?.stack ?? '';
  const end = stack.indexOf('\n\nSyntaxError');
  const shown = end < 0 ? stack : stack.slice(0, end);
  const rows = shown.split('\n');
  return !(/^:\d+$/.test(rows[0] ?? '') && rows.slice(1).some((row) => /^\s*\^+\s*$/.test(row)));
}

/**
 * Whether Enter should start another row rather than run what is there: a bracket is
 * still open, or a template literal or a block comment is.
 *
 * That is all it says, as `isContinued()` does not parse: `x +` at the end of a line is
 * for the evaluator to answer, with the error it gives. **The lexer is asked first and
 * the stripper second for brackets**: a lexer cannot tell a division from a regular
 * expression after a `)` (`if (ok) /\(/.test(s)`), so a bracket it counts open may be
 * inside a regex. A line the stripper parses is a finished line whatever was counted. One it
 * does not is held only where its error is at the end of the text, which is every real open
 * bracket -- and an error at a character is one more rows could not mend, so the line is
 * run and the error is shown (`if (ok) /\(/.test(s) foo bar`).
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
  // `{ a: 1, b: {` is an object to the evaluator and a block to the stripper, which reads
  // the error in it at a character; it is held if it is unfinished as either
  const object = text.trimStart().startsWith('{');
  // a text that is whole as either is finished; one that is not is held if it ran out in
  // either, and the object reading is left open at its end, which is where it ran out
  for (const whole of object ? [text, `(${text}\n)`] : [text]) {
    try {
      strip(whole);
      return false;
    } catch {
      // not this one
    }
  }
  let held = false;
  for (const open of object ? [text, `(${text}`] : [text]) {
    try {
      strip(open);
    } catch (error) {
      held ||= ranOut(error);
    }
  }
  return held;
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
   * Where the statement ends: its `;`, a line break at the top level unless the line ended in
   * a `,`, or the end -- and for a function or a class, the brace that closes its body.
   */
  readonly end: number;
  /** Set for a `var` below the top level, which a function does not scope. */
  readonly nested?: true;
  /** Set for a `var` that heads a `for` over `of` or `in`, which the loop assigns. */
  readonly head?: true;
}

/**
 * Whether a statement ends at a place in the skeleton, which the caller has found to be at the
 * statement's own bracket depth: at a `;`, or at a line break unless the line ended in a `,`,
 * which is a declarator list that goes on -- `var a = 1,\n b` declares both. The skeleton has
 * blanked comments and strings, so a trailing `, // note` ends in a comma once the blank is
 * trimmed.
 */
function endsAt(skeleton: string, at: number): boolean {
  const char = skeleton.charAt(at);
  return char === ';' || (char === '\n' && !skeleton.slice(0, at).trimEnd().endsWith(','));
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
          while (end < skeleton.length && !(depth[end] === 0 && endsAt(skeleton, end))) {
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

/** What stands before a block's brace that makes it one a function does not scope. */
const BLOCK_WORD = /(?:^|[^\p{ID_Continue}$.])(?:else|try|finally|do|catch)$/u;

/** The keywords whose parenthesis is followed by a block. */
const BLOCK_HEAD = /(?:^|[^\p{ID_Continue}$.])(?:if|for|while|switch|catch|with)$/u;

/** Whether the brace at an index opens a block, as opposed to a function, a class or an object. */
function opensBlock(found: Scan, at: number): boolean {
  const { skeleton } = found;
  const before = skeleton.slice(0, at).trimEnd();
  if (before === '' || /[;{}]$/.test(before) || BLOCK_WORD.test(before)) {
    return true;
  }
  if (!before.endsWith(')')) {
    // `=>` is a function, and `=`, `(`, `,`, `:` and a name are an object, a class or a function
    return false;
  }
  const head = skeleton.slice(0, openOf(found, before.length - 1)).trimEnd();
  return BLOCK_HEAD.test(head) || FOR_AWAIT.test(head);
}

/** The `(` a `)` closes: the nearest one before it at its own depth. */
function openOf(found: Scan, close: number): number {
  let open = close;
  while (
    open >= 0 &&
    !(found.skeleton.charAt(open) === '(' && found.depth[open] === found.depth[close])
  ) {
    open--;
  }
  return open;
}

const FOR_AWAIT = /(?:^|[^\p{ID_Continue}$.])for\s+await$/u;

/** The keywords whose head, or word, is followed by a statement and not a block. */
const STATEMENT_HEAD = /(?:^|[^\p{ID_Continue}$.])(?:if|for|while|with)$/u;

/**
 * Whether what is before a place is the head of a statement that has not got its body yet:
 * `if (x)`, `for (...)`, `while (x)`, `else` and `do`. A statement that starts there is that
 * body, which a line break after the head does not end.
 *
 * @param found - The scan of the code.
 * @param at - A place in it.
 */
export function takesStatement(found: Scan, at: number): boolean {
  const before = found.skeleton.slice(0, at).trimEnd();
  if (/(?:^|[^\p{ID_Continue}$.])(?:else|do)$/u.test(before)) {
    return true;
  }
  if (!before.endsWith(')')) {
    return false;
  }
  const head = found.skeleton.slice(0, openOf(found, before.length - 1)).trimEnd();
  return STATEMENT_HEAD.test(head) || FOR_AWAIT.test(head);
}

/** Where a `var` is, and not the `var` of a property called that, nor a longer name. */
const VAR = /(?<![\p{ID_Continue}$.])var(?![\p{ID_Continue}$])\s*/uy;

/**
 * The `var` declarations that are not at the top level but are still the line's own: in a
 * block, a branch, a loop, a `switch` or the head of a `for`, and in no function. A `var` is
 * scoped to the function around it and a line that runs as the body of one would keep it
 * there, so these are the ones that are the program's and not the function's. Which brace
 * is a block and which a function is read off what stands before it -- `if (x) {` against
 * `foo(x) {` and `=> {` -- and what is neither is treated as a function, which leaves a
 * `var` alone and is the safe way to be wrong.
 *
 * @param found - The scan of the code.
 * @param tops - The declarations `declarations()` already found, which are not these.
 * @returns Them, in order.
 */
export function nestedVars(found: Scan, tops: readonly Declaration[]): Declaration[] {
  const { depth, skeleton } = found;
  const out: Declaration[] = [];
  const known = new Set(tops.map((d) => d.start));
  const stack: number[] = [];
  for (let i = 0; i < skeleton.length; i++) {
    const char = skeleton.charAt(i);
    if (char === '(' || char === '[' || char === '{') {
      stack.push(i);
      continue;
    }
    if (char === ')' || char === ']' || char === '}') {
      stack.pop();
      continue;
    }
    if (char !== 'v' || known.has(i)) {
      continue;
    }
    VAR.lastIndex = i;
    const match = VAR.exec(skeleton);
    if (match === null) {
      continue;
    }
    const innermost = stack.at(-1);
    const inHead =
      innermost !== undefined &&
      skeleton.charAt(innermost) === '(' &&
      /(?:^|[^\p{ID_Continue}$.])for(?:\s+await)?$/u.test(skeleton.slice(0, innermost).trimEnd());
    const scoped = stack.some(
      (open, index) =>
        !(skeleton.charAt(open) === '{' && opensBlock(found, open)) &&
        !(inHead && index === stack.length - 1)
    );
    if (scoped) {
      continue;
    }
    // at the start of a statement, and not in the middle of something
    const before = skeleton.slice(0, i);
    const gap = /\s*$/.exec(before)?.[0] ?? '';
    const prior = before.slice(0, before.length - gap.length);
    const starts =
      prior === '' ||
      gap.includes('\n') ||
      /[;{}):]$/.test(prior) ||
      BLOCK_WORD.test(prior) ||
      (inHead && prior.endsWith('('));
    if (!starts) {
      continue;
    }
    const after = i + match[0].length;
    const level = depth[i] ?? 0;
    let end = after;
    while (
      end < skeleton.length &&
      !((depth[end] ?? 0) === level && endsAt(skeleton, end)) &&
      (depth[end] ?? 0) >= level
    ) {
      end++;
    }
    const loop =
      inHead &&
      /^(?:[\p{ID_Start}$_][\p{ID_Continue}$]*|[{[][^]*[}\]])\s+(?:of|in)(?![\p{ID_Continue}$])/u.test(
        skeleton.slice(after, end)
      );
    out.push({
      after,
      end,
      keyword: 'var',
      nested: true,
      start: i,
      ...(loop ? { head: true } : {}),
    });
    i = after - 1;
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

/** A whole identifier, which is the only thing a pattern binds in the end. */
const NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u;

/**
 * Where the first of some characters is in a text that is code with its strings blanked,
 * outside every bracket of its own.
 *
 * @param text - The code, from the skeleton.
 * @param chars - The characters to find.
 * @returns The index, or -1.
 */
export function indexOfTop(text: string, chars: string): number {
  let open = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (open === 0 && chars.includes(char)) {
      return i;
    }
    if ('([{'.includes(char)) {
      open++;
    } else if (')]}'.includes(char)) {
      open--;
    }
  }
  return -1;
}

/** A text split at its commas that are not inside a bracket. */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  for (let at = indexOfTop(rest, ','); at >= 0; at = indexOfTop(rest, ',')) {
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + 1);
  }
  parts.push(rest);
  return parts;
}

/**
 * The names a pattern binds: `a`, `{ a, b: c = 1, ...d }` and `[a, , [b]]`, to any depth.
 *
 * @param pattern - What stands between the keyword and its `=`, with its strings blanked.
 * @returns The names, or `undefined` where it is not a pattern of names.
 */
export function patternNames(pattern: string): string[] | undefined {
  const text = pattern.trim();
  if (NAME.test(text)) {
    return [text];
  }
  if (
    !(text.startsWith('{') && text.endsWith('}')) &&
    !(text.startsWith('[') && text.endsWith(']'))
  ) {
    return undefined;
  }
  const object = text.startsWith('{');
  const names: string[] = [];
  for (const part of splitTop(text.slice(1, -1))) {
    let piece = part.trim().replace(/^\.\.\./, '');
    // `key: target` for an object, and then a default for the target; `a = 1` is a name that
    // has one, and what is after its `=` is an expression whose colons are not the key's
    const colon = object ? indexOfTop(piece, ':') : -1;
    const equals = indexOfTop(piece, '=');
    if (colon >= 0 && (equals < 0 || colon < equals)) {
      piece = piece.slice(colon + 1);
    }
    const target = (
      indexOfTop(piece, '=') < 0 ? piece : piece.slice(0, indexOfTop(piece, '='))
    ).trim();
    if (target === '') {
      // a hole in an array pattern, or a trailing comma
      continue;
    }
    const inner = patternNames(target);
    if (inner === undefined) {
      return undefined;
    }
    names.push(...inner);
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
 * read. A pattern that is not one of names is left out: this is for completion, and a name
 * that is missing from a list is a smaller failure than one that is invented.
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
      const equals = indexOfTop(declarator, '=');
      names.push(...(patternNames(equals < 0 ? declarator : declarator.slice(0, equals)) ?? []));
      from = at + 1;
    }
  }
  return names;
}
