/**
 * Top-level `await`, the way `node` has it.
 *
 * A script cannot `await`, and an async function can but keeps its declarations to
 * itself: `const x = await fetch(url)` run as the body of one leaves no `x` for the
 * next line. So the declarations of such a line that are the program's and not a
 * function's are written as assignments before it is wrapped -- `x = await fetch(url)` --
 * and an assignment to a name nobody declared, in sloppy mode, makes a global. That is
 * what `node`'s own REPL does, with a parser; this reads the statement starts off the
 * lexer instead, which is enough for a line that a person types.
 *
 * Three more things `node` does are done here, each with the same tools. A `function`
 * at the top level is hoisted: its assignment goes to the front of the body, since a
 * declaration is there before the line runs. A `var` in a block, a branch or a loop is
 * lifted like one at the top level, since it belongs to the program and not to the
 * wrapper. And the line's value is what its last statement is, where that is an
 * expression, which is what a function's body would otherwise throw away.
 *
 * What it costs, and is said in the README: such a binding is a global and not a
 * `const`, so it can be assigned to and declared again; a declaration with no
 * initializer is `undefined`; and a `var` that is never reached is not declared at all,
 * where `node` declares it `undefined`.
 */

import {
  bodyOf,
  declarations,
  indexOfTop,
  nestedVars,
  patternNames,
  scan,
  takesStatement,
} from './scan.ts';
import type { Declaration, Scan } from './scan.ts';
import vm from 'node:vm';

/** A change to the code: what is at a place is replaced. */
interface Edit {
  readonly at: number;
  readonly remove: number;
  readonly text: string;
}

/** A function declaration, as the statement that assigns it, and where it ended. */
interface Hoisted {
  readonly end: number;
  readonly text: string;
}

/** What a statement that is a declaration begins with, and so is not an expression. */
const DECLARES = /^(?:async\s+function|const|let|var|function|class)(?![\w$])/;

/**
 * What a statement begins with when the line before it has not ended: a binary operator, a
 * member access, a call or an index, a template or a comma, which a line break continues.
 */
const CONTINUES = /^(?:[([`+\-*/%.,?:=&|^<>]|(?:in|instanceof|of)(?![\w$]))/;

/**
 * Rewrites the declarations of some code into assignments, so that they outlive the async
 * function it is about to be the body of.
 *
 * @param js - JavaScript, with its types stripped.
 * @returns The body: each `const`, `let`, `var`, `function` and `class` at the top level
 *   written as an assignment to its name, and likewise each `var` in a block that no
 *   function surrounds, with the functions first and the last expression returned.
 */
export function lift(js: string): string {
  const found = scan(js, 'js');
  const edits: Edit[] = [];
  const hoisted: Hoisted[] = [];
  const tops = declarations(found);
  for (const declaration of [...tops, ...nestedVars(found, tops)]) {
    const rest = found.skeleton.slice(declaration.after, declaration.end);
    if (declaration.keyword === 'function' || declaration.keyword === 'class') {
      const name = /^\*?\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(rest)?.[1];
      if (name !== undefined) {
        // a declaration ends at its body's brace and an expression does not, so the
        // assignment is ended there, or what follows on the line joins it as a call
        const body = bodyOf(found.skeleton, declaration.after, found.depth);
        if (body !== undefined && declaration.keyword === 'function') {
          // a function is there before the line runs, and so is its assignment
          hoisted.push({
            end: body.end,
            text: `${name} = ${js.slice(declaration.start, body.end)};`,
          });
          // and a `;` is left where it was: the line above may not have ended, and the one
          // below may start with a bracket, which would join the two into one expression
          edits.push({ at: declaration.start, remove: body.end - declaration.start, text: ';' });
          continue;
        }
        edits.push({ at: declaration.start, remove: 0, text: `${name} = ` });
        if (body !== undefined) {
          edits.push({ at: body.end, remove: 0, text: ';' });
        }
      }
      continue;
    }
    if (declaration.head === true) {
      // `for (var x of xs)`: the loop assigns it, and what is left is a target
      edits.push({
        at: declaration.start,
        remove: declaration.after - declaration.start,
        text: '',
      });
      continue;
    }
    // the keyword goes; a pattern that starts with a brace is a block until it is
    // in parentheses, so the whole statement is
    const wrapped = rest.trimStart().startsWith('{');
    const declarators = splitTopLevel(rest, declaration.after, found.depth);
    for (const { from, to } of declarators) {
      // read off the skeleton: a `=` inside a string is not one
      const declarator = found.skeleton.slice(from, to);
      const equals = indexOfTop(declarator, '=');
      if (patternNames(equals < 0 ? declarator : declarator.slice(0, equals)) === undefined) {
        // not something this reads: the line is left as it was, and says what is wrong with it
        return js;
      }
    }
    // a declarator with nothing to assign is `undefined`, one at a time: `let a, b = await p`
    // and written from the code itself, with its strings, templates and regular expressions.
    // Below the top level it keeps what it had, since it may be reached again in a loop.
    // Without the comments around it: a name is written three times, and a `//` after
    // it would end the line on the first, or close over the `)` a pattern is wrapped in
    const body = declarators
      .map(({ from, to }) => codeIn(js, found, from, to))
      .filter(({ text }) => text !== '')
      .map(({ from, to, text }) => {
        if (indexOfTop(found.skeleton.slice(from, to), '=') >= 0) {
          return text;
        }
        return declaration.nested === true
          ? `${text} = typeof ${text} === 'undefined' ? undefined : ${text}`
          : `${text} = undefined`;
      })
      .join(', ');
    // a pattern starts with a bracket, which the line above would take as a call or an index
    // were it not ended: a `;` first, unless what is before is a head that wants its body
    const pattern = wrapped || rest.trimStart().startsWith('[');
    // a `var` on a line of its own is a declaration at the top level and may still be the body
    const wantsBody =
      takesStatement(found, declaration.start) ||
      (declaration.nested === true &&
        found.skeleton.slice(0, declaration.start).trimEnd().endsWith('('));
    edits.push({
      at: declaration.start,
      remove: declaration.end - declaration.start,
      text: `${pattern && !wantsBody ? ';' : ''}${wrapped ? `(${body})` : body}`,
    });
  }
  // the value is the last statement, if that is an expression: tried from the latest start
  // back, since a statement can run over lines and the engine says which start is a real one
  for (const start of statementStarts(js, found, tops)) {
    const expression = js.slice(start, codeEnd(js, found)).replace(/[\s;]+$/, '');
    if (expression === '') {
      continue;
    }
    if (DECLARES.test(expression)) {
      // the last statement is a declaration, and that has no value
      break;
    }
    // boxed, as `run()` boxes every value: a promise that is the value is not to be waited for
    const source = compose(js, edits, hoisted, start, `\nreturn { value: (\n${expression}\n) }`);
    if (source !== undefined && compiles(source)) {
      return source;
    }
  }
  return compose(js, edits, hoisted, js.length, '') ?? js;
}

/**
 * A range of the code without the white space and comments at either end of it.
 *
 * @returns Where what is left starts and ends, and its text.
 */
function codeIn(
  js: string,
  found: Scan,
  from: number,
  to: number
): { from: number; text: string; to: number } {
  for (;;) {
    while (from < to && /\s/.test(js.charAt(from))) {
      from++;
    }
    const comment = found.comments.find((one) => one.start === from);
    if (comment === undefined || comment.start >= to) {
      break;
    }
    from = comment.end;
  }
  for (;;) {
    while (to > from && /\s/.test(js.charAt(to - 1))) {
      to--;
    }
    const comment = found.comments.find((one) => one.end === to && one.start >= from);
    if (comment === undefined) {
      break;
    }
    to = comment.start;
  }
  return { from, text: js.slice(from, Math.max(from, to)), to: Math.max(from, to) };
}

/** Where the code ends, not counting the comments, white space and `;` that trail it. */
function codeEnd(js: string, found: Scan): number {
  let end = js.length;
  for (;;) {
    while (end > 0 && /[\s;]/.test(js.charAt(end - 1))) {
      end--;
    }
    const comment = found.comments.find((one) => one.end === end);
    if (comment === undefined) {
      return end;
    }
    end = comment.start;
  }
}

/** Whether some code is a function's body, which is all that is asked of it here. */
function compiles(body: string): boolean {
  try {
    new vm.Script(`(async () => {\n${body}\n})`);
    return true;
  } catch {
    return false;
  }
}

/**
 * The code before a place with its edits made, the functions first, and a tail after it.
 *
 * @returns The source, or `undefined` where an edit reaches across the place.
 */
function compose(
  js: string,
  edits: readonly Edit[],
  hoisted: readonly Hoisted[],
  limit: number,
  tail: string
): string | undefined {
  if (edits.some((edit) => edit.at < limit && edit.at + edit.remove > limit)) {
    return undefined;
  }
  // from the end, and at one place the later edit first: a `;` ending a body goes in
  // after the declaration that starts straight after the brace has been rewritten
  const order = edits
    .map((edit, index) => ({ edit, index }))
    .filter(({ edit }) => edit.at + edit.remove <= limit);
  order.sort((a, b) => b.edit.at - a.edit.at || b.index - a.index);
  let out = js.slice(0, limit);
  for (const { edit } of order) {
    out = out.slice(0, edit.at) + edit.text + out.slice(edit.at + edit.remove);
  }
  const functions = hoisted.filter((one) => one.end <= limit).map((one) => one.text);
  return `${functions.map((text) => `${text}\n`).join('')}${out}${tail}`;
}

/**
 * Where a statement could start at the top level, latest first: after a `;`, after a line
 * break that the next line does not continue, and after a function or a class. Not all of
 * them are one, and the engine is what says which: the caller composes the code and
 * compiles it.
 *
 * @param found - The scan of the code.
 * @param tops - The declarations at the top level.
 */
function statementStarts(js: string, found: Scan, tops: readonly Declaration[]): number[] {
  const { depth, skeleton } = found;
  const starts = new Set<number>([0]);
  // read off the code and not the skeleton, which has blanked a string, a template and a
  // regular expression a statement may begin with
  const after = (index: number): number => {
    let at = index;
    for (;;) {
      while (at < js.length && /\s/.test(js.charAt(at))) {
        at++;
      }
      const comment = found.comments.find((one) => one.start === at);
      if (comment === undefined) {
        return at;
      }
      at = comment.end;
    }
  };
  for (let i = 0; i < skeleton.length; i++) {
    const char = skeleton.charAt(i);
    if (depth[i] !== 0 || (char !== ';' && char !== '\n')) {
      continue;
    }
    const at = after(i + 1);
    // `x\n.y()` and `a +\nb` are one statement over two lines
    // `for (x)\nbody` and `else\nbody` are one statement over two
    if (
      at < js.length &&
      !takesStatement(found, at) &&
      (char === ';' || !CONTINUES.test(js.slice(at)))
    ) {
      starts.add(at);
    }
  }
  for (const declaration of tops) {
    if (declaration.keyword === 'function' || declaration.keyword === 'class') {
      starts.add(after(declaration.end));
    }
  }
  // a long line is not searched all the way back: it is the end of it that is the value
  return [...starts]
    .filter((at) => at < js.length)
    .sort((a, b) => b - a)
    .slice(0, 40);
}

/**
 * The declarators of a declaration, as ranges of the code, split at the commas that are
 * not inside a bracket of their own.
 */
function splitTopLevel(
  rest: string,
  base: number,
  depth: readonly number[]
): { from: number; to: number }[] {
  const parts: { from: number; to: number }[] = [];
  // a `var` in a block is at the block's depth, and so are its commas
  const level = depth[base] ?? 0;
  let from = 0;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === ',' && depth[base + i] === level) {
      parts.push({ from: base + from, to: base + i });
      from = i + 1;
    }
  }
  parts.push({ from: base + from, to: base + rest.length });
  return parts.filter(({ from: a, to }) => rest.slice(a - base, to - base).trim() !== '');
}
