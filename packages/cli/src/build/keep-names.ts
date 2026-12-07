/**
 * Giving a framework component back the name a bundler took off it (SIG-957).
 *
 * A bundle is one scope per chunk, so two top-level bindings with one name are
 * told apart before anything is minified: rolldown keeps the first and writes the
 * second as `Name$1`. When the app has a `function Pane` of its own and the
 * framework's `Pane` is in the same chunk -- always in `sigil package --runtime
 * node`, which is one chunk by construction, and in an entry chunk that holds the
 * framework module -- the framework's is the one that gets renamed, and
 * `mangle.reserved` does not name `Pane$1`. So the framework's component is
 * minified to something like `Vv` and the owner path of a coded error reads
 * `in <For> > <Vv> > effect`.
 *
 * What this does is write the name back, on the declaration, after the bundler
 * has decided what to call it and before the minifier has. `Function.prototype.name`
 * is what the owner path reads and it is configurable, so a statement after the
 * declaration is the whole of it:
 *
 * ```js
 * function Pane$1(e){...}Object.defineProperty(Pane$1,"name",{value:"Pane"});
 * ```
 *
 * The minifier is free to rename `Pane$1` to anything, because the statement
 * refers to the binding and not to its spelling.
 *
 * Done on the output and not on the sources, because the source is not where the
 * information is. Renaming the app's own binding needs every reference to it
 * found, through a scope analysis nothing in this build has, in whatever the
 * app's modules are written in; and reserving the `$1` spellings leaves the
 * component reading `<Pane$1>`, which is a name nobody wrote. The chunk is where
 * a bound `Pane$1` is a plain `function` declaration, so a tree walk finds all of
 * them and the cheap test in front of it finds none in a build that has no clash.
 */

import { walk } from './walk.ts';
import { escapeRegExp } from '@ttylabs/sigil/reference';
import MagicString from 'magic-string';
import { parseSync, type Node } from 'oxc-parser';

/** What this hands back when it wrote something. */
export interface KeptNames {
  /** The chunk, with a statement after each declaration it fixed. */
  readonly code: string;
  /** How many declarations that was. */
  readonly count: number;
  /** What moved, for a sourcemap. */
  readonly map: ReturnType<MagicString['generateMap']>;
}

/**
 * Builds the pass for a list of names.
 *
 * What it looks for is the form a bundler's second claim on a name takes: the
 * name, `$`, a count -- `Pane$1`, `Pane$2`. Rolldown writes that and it is the
 * only spelling asked about. The chunk is dismissed by one scan for it before
 * anything is parsed, so a build with no clash pays for a regular expression.
 *
 * @param names - The framework's component names.
 * @returns The pass, for a chunk and the name of its file.
 */
export function nameRestorer(
  names: readonly string[]
): (code: string, file: string) => KeptNames | undefined {
  const alternatives = names.map(escapeRegExp).join('|');
  const anywhere = new RegExp(`\\b(?:${alternatives})\\$\\d+\\b`);
  const exactly = new RegExp(`^(${alternatives})\\$\\d+$`);

  return (code, file) => {
    if (!anywhere.test(code)) {
      return undefined;
    }

    const { program } = parseSync(file, code, { sourceType: 'unambiguous' });
    const edited = new MagicString(code);
    let count = 0;

    /** Writes the name back after `end`, if `declaration` is a renamed component. */
    const fix = (declaration: Node, end: number): void => {
      if (declaration.type !== 'FunctionDeclaration' || !declaration.id) {
        return;
      }

      const bound = declaration.id.name;
      const original = exactly.exec(bound)?.[1];
      if (original !== undefined) {
        edited.appendRight(end, `Object.defineProperty(${bound},"name",{value:"${original}"});`);
        count++;
      }
    };

    walk(program, (node) => {
      if (node.type === 'FunctionDeclaration') {
        fix(node, node.end);
      } else if (
        (node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration') &&
        node.declaration
      ) {
        // the statement is the export's and not the function's, which is not one
        // on its own there
        fix(node.declaration, node.end);
        return false;
      }
      return true;
    });

    if (count === 0) {
      return undefined;
    }

    return {
      code: edited.toString(),
      count,
      map: edited.generateMap({ hires: true, includeContent: true, source: file }),
    };
  };
}
