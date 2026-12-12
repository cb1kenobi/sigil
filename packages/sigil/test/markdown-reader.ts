/**
 * Reading the links out of markdown, shared by the two tests that follow them
 * (SIG-1111).
 *
 * `markdown-links.test.ts` checks every link in the repository's markdown against
 * the tree, and `packages/cli/test/shipped-links.test.ts` checks the links in each
 * published tarball's markdown against what the tarball holds. Both have to agree
 * on what a link is -- outside a fence, a code span and a comment -- so there is
 * one reader, here, and it is in `test/` beside `tar.ts` and `executable.ts`
 * because `@ttylabs/cli`'s tests import it by relative path, which is why it
 * imports nothing and is a build input in `packages/cli/turbo.json`.
 */

/** Every character but a newline as a space, so that offsets keep their line. */
export function blank(text: string): string {
  return text.replace(/[^\n]/g, ' ');
}

/**
 * The file with every fenced block blanked. A fence closes on a run of the same
 * character at least as long as the one that opened it, which is what lets a
 * four-backtick block show a three-backtick one.
 */
export function withoutFences(markdown: string): string {
  let fence: string | undefined;
  return markdown
    .split('\n')
    .map((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence === undefined) {
        if (marker === undefined) {
          return line;
        }
        fence = marker;
      } else if (
        marker !== undefined &&
        marker[0] === fence[0] &&
        marker.length >= fence.length &&
        line.trim() === marker
      ) {
        fence = undefined;
      }
      return blank(line);
    })
    .join('\n');
}

/**
 * A code span: a run of backticks that no backslash escapes, to the next run of
 * exactly as many within the same paragraph -- so a stray backtick cannot
 * swallow the rest of the file.
 */
export const CODE: RegExp = /(?<![`\\])(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?)(?<!`)\1(?!`)/g;

/** The file with fences, code spans and HTML comments blanked. */
export function prose(markdown: string): string {
  return withoutFences(markdown)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(CODE, blank);
}

export interface Link {
  readonly line: number;
  readonly target: string;
}

/** Every inline link and image, and every reference definition, outside code. */
export function links(markdown: string): Link[] {
  const text = prose(markdown);
  const found: { index: number; target: string }[] = [];
  for (const match of text.matchAll(/\]\(\s*(<[^>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)/g)) {
    found.push({ index: match.index, target: match[1]!.replace(/^<(.*)>$/, '$1') });
  }
  for (const match of text.matchAll(/^ {0,3}\[[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/gm)) {
    found.push({ index: match.index, target: match[1]!.replace(/^<(.*)>$/, '$1') });
  }
  return found
    .sort((a, b) => a.index - b.index)
    .map(({ index, target }) => ({
      line: text.slice(0, index).split('\n').length,
      target,
    }));
}
