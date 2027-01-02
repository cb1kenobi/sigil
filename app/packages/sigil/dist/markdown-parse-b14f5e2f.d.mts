/**
 * Reading markdown: the subset `markdown()` draws, parsed into blocks and runs.
 *
 * ```js
 * import { parseMarkdown } from '@ttylabs/sigil/components/markdown-parse';
 *
 * parseMarkdown('# Title\n\nSome *words*.');
 * // [{ type: 'heading', level: 1, children: [...] }, { type: 'paragraph', ... }]
 * ```
 *
 * Written here because the runtime takes no dependency, and so scoped on purpose:
 * CommonMark in full is not the target. What is read is what a README, a
 * changelog entry and `sigil reference`'s pages are made of -- ATX and setext
 * headings, paragraphs, emphasis and strong emphasis, code spans, fenced and
 * indented code, bulleted and numbered lists that nest, block quotes, thematic
 * breaks, inline, reference and autolinks, images, hard breaks, backslash
 * escapes and a handful of entities -- and four of GitHub's extensions, since
 * GitHub is where most of those documents are written: pipe tables, task list
 * items, `~~strikethrough~~` and footnotes.
 *
 * Everything else is **text, as written**. Raw HTML and a bare URL are not parsed
 * and are not dropped either: a construct this does not know is shown to the
 * reader the way its author typed it, which is what the source looks like and
 * loses nothing. The one thing taken out is a
 * YAML front matter block at the very top -- one that opens with a key, so that
 * prose between two rules is not mistaken for it -- which is data for a site
 * generator rather than prose, and read as CommonMark it would be a thematic
 * break and a setext heading made of its own keys.
 *
 * Where the subset is simplified, it is simplified the same way every time: a
 * link reference definition is one line; a tab is expanded to the next stop of
 * four before anything is read; and a list is loose when a blank line sits
 * between its items or between the blocks of one item.
 */
/** How a table column lines its cells up; `undefined` is the reader's default. */
type MarkdownAlign = "left" | "center" | "right" | undefined;
/** A run of inline content: what a paragraph, a heading and a cell are made of. */
type MarkdownInline = {
  readonly type: "text";
  readonly text: string;
} | {
  readonly type: "code";
  readonly text: string;
} | {
  readonly type: "emphasis";
  readonly children: readonly MarkdownInline[];
} | {
  readonly type: "strong";
  readonly children: readonly MarkdownInline[];
} | {
  readonly type: "link";
  readonly href: string;
  readonly title?: string;
  readonly children: readonly MarkdownInline[];
} | {
  readonly type: "image";
  readonly src: string;
  readonly alt: string;
  readonly title?: string;
} | {
  readonly type: "strikethrough";
  readonly children: readonly MarkdownInline[];
} | /** A footnote reference: its label, keyed as a link's is, and the number it is drawn as. */ {
  readonly type: "footnote";
  readonly label: string;
  readonly index: number;
} | {
  readonly type: "break";
};
/**
 * A footnote's definition, as the `footnotes` block at the end of a document
 * holds it. `index` is the number its references are drawn with, which is the
 * order the document first refers to each one in.
 */
interface MarkdownFootnote {
  readonly children: readonly MarkdownBlock[];
  readonly index: number;
  readonly label: string;
}
/** A block: the things a document is a column of. */
type MarkdownBlock = {
  readonly type: "heading";
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  readonly children: readonly MarkdownInline[];
} | {
  readonly type: "paragraph";
  readonly children: readonly MarkdownInline[];
} | {
  readonly type: "code";
  readonly info: string;
  readonly text: string;
} | {
  readonly type: "quote";
  readonly children: readonly MarkdownBlock[];
} | {
  readonly type: "list";
  readonly ordered: boolean;
  readonly start: number;
  readonly tight: boolean;
  readonly items: readonly (readonly MarkdownBlock[])[];
  /**
   * Per item, whether its task box is ticked, and `undefined` for an item that
   * is not a task. Present only on a list with at least one task in it.
   */
  readonly checked?: readonly (boolean | undefined)[];
} | {
  readonly type: "table";
  readonly align: readonly MarkdownAlign[];
  readonly head: readonly (readonly MarkdownInline[])[];
  readonly rows: readonly (readonly (readonly MarkdownInline[])[])[];
} | {
  readonly type: "rule";
} | /** The document's footnotes, drawn at its end; never anywhere else. */ {
  readonly type: "footnotes";
  readonly notes: readonly MarkdownFootnote[];
};
/**
 * Reads markdown into blocks.
 *
 * Never throws on what it is given: there is no malformed markdown, only
 * markdown that means less than its author hoped, and a construct that does not
 * close -- an `*` with no partner, a fence nobody ended -- is read the way
 * CommonMark reads it, as the literal characters or as running to the end.
 *
 * @param source - The document.
 * @returns Its blocks, in order.
 */
declare function parseMarkdown(source: string): MarkdownBlock[];
/**
 * What a run of inline content says, without its formatting.
 *
 * An image's description is this, because there is nowhere to put formatting in
 * text that stands in for a picture. A strikethrough keeps its tildes, because
 * they are meaning rather than formatting: without them the words read as said.
 *
 * Walked with a stack of its own rather than by recursion, because emphasis nests
 * as deep as its delimiters go and nothing bounds that: `*` ten thousand times
 * round a word is a document, and a call per level ran out of stack.
 *
 * @param runs - The runs.
 * @returns The text.
 */
declare function markdownText(runs: readonly MarkdownInline[]): string;
export { markdownText as a, MarkdownInline as i, MarkdownBlock as n, parseMarkdown as o, MarkdownFootnote as r, MarkdownAlign as t };