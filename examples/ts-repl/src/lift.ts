/**
 * Top-level `await`, the way `node` has it.
 *
 * A script cannot `await`, and an async function can but keeps its declarations to
 * itself: `const x = await fetch(url)` run as the body of one leaves no `x` for the
 * next line. So the declarations at the top level of such a line are written as
 * assignments before it is wrapped -- `x = await fetch(url)` -- and an assignment to a
 * name nobody declared, in sloppy mode, makes a global. That is what `node`'s own REPL
 * does, with a parser; this reads the statement starts off the lexer instead, which is
 * enough for a line that a person types.
 *
 * What it costs, and is said in the README: such a binding is a global and not a
 * `const`, so it can be assigned to and declared again; a declaration with no
 * initializer is `undefined`; and a pattern that nests (`{ a: { b } }`) is refused with a
 * message rather than guessed at.
 */

import { declarations, patternNames, scan } from './scan.ts';

/**
 * Rewrites the declarations at the top level of some code into assignments.
 *
 * @param js - JavaScript, with its types stripped.
 * @returns The code with each `const`, `let`, `var`, `function` and `class` at the top
 *   level written as an assignment to its name.
 * @throws {SyntaxError} For a pattern nested deeper than one level.
 */
export function lift(js: string): string {
  const found = scan(js, 'js');
  const edits: { at: number; remove: number; text: string }[] = [];
  for (const declaration of declarations(found)) {
    const rest = found.skeleton.slice(declaration.after, declaration.end);
    if (declaration.keyword === 'function' || declaration.keyword === 'class') {
      const name = /^\*?\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(rest)?.[1];
      if (name !== undefined) {
        edits.push({ at: declaration.start, remove: 0, text: `${name} = ` });
        // a declaration ends at its body's brace and an expression does not, so the
        // assignment is ended there, or what follows on the line joins it as a call
        const body = bodyOf(found.skeleton, declaration.after, found.depth);
        if (body !== undefined) {
          edits.push({ at: body.end, remove: 0, text: ';' });
        }
      }
      continue;
    }
    // the keyword goes; a pattern that starts with a brace is a block until it is
    // in parentheses, so the whole statement is
    const wrapped = rest.trimStart().startsWith('{');
    const declarators = splitTopLevel(rest, declaration.after, found.depth);
    for (const { from, to } of declarators) {
      // read off the skeleton: a `=` inside a string is not one
      const declarator = found.skeleton.slice(from, to);
      const equals = declarator.indexOf('=');
      const pattern = (equals < 0 ? declarator : declarator.slice(0, equals)).trim();
      if (patternNames(pattern) === undefined) {
        if (/^[{[]/.test(pattern) && /[{[]/.test(pattern.slice(1, -1))) {
          throw new SyntaxError(
            `A pattern that nests cannot be declared above an await here: ${pattern.slice(0, 40)}`
          );
        }
        // not something this reads: the line is left as it was, and says what is wrong with it
        return js;
      }
    }
    // a declarator with nothing to assign is `undefined`, one at a time: `let a, b = await p`
    // and written from the code itself, with its strings, templates and regular expressions
    const body = declarators
      .map(({ from, to }) =>
        found.skeleton.slice(from, to).includes('=')
          ? js.slice(from, to).trim()
          : `${js.slice(from, to).trim()} = undefined`
      )
      .join(', ');
    const text = wrapped ? `(${body})` : body;
    edits.push({
      at: declaration.start,
      remove: declaration.end - declaration.start,
      text,
    });
  }
  let out = js;
  for (const edit of edits.sort((a, b) => b.at - a.at)) {
    out = out.slice(0, edit.at) + edit.text + out.slice(edit.at + edit.remove);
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

/** The declarators of a declaration, as ranges of the code, split at the commas not inside a bracket. */
function splitTopLevel(
  rest: string,
  base: number,
  depth: readonly number[]
): { from: number; to: number }[] {
  const parts: { from: number; to: number }[] = [];
  let from = 0;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === ',' && depth[base + i] === 0) {
      parts.push({ from: base + from, to: base + i });
      from = i + 1;
    }
  }
  parts.push({ from: base + from, to: base + rest.length });
  return parts.filter(({ from: a, to }) => rest.slice(a - base, to - base).trim() !== '');
}
