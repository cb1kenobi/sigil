import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { n as MarkdownBlock } from "./markdown-parse-b14f5e2f.mjs";
import { n as Highlighter } from "./token-abc79e87.mjs";
interface MarkdownOptions extends StyledOptions {
  /**
   * What a relative link is resolved against, such as the repository a README
   * came from. Without one a relative link is not a hyperlink -- a terminal has
   * nothing to resolve it against -- and its path is shown beside its words.
   */
  baseUrl?: string;
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * Says which stretches of a code block are which tokens, for syntax
   * highlighting -- the hook `diff()`, `multiline()` and `TextArea()` take, with
   * the block's language beside the code. `highlightCode()` from
   * `@ttylabs/sigil/components/highlight` is one, for the languages it names.
   *
   * Called once per fenced or indented code block, with the whole block and the
   * first word of its info string (`ts` for a fence opened with three backticks
   * and `ts`), or `undefined` where it names none. A token draws in its role where
   * it has one and carries `sigil-token-<token>` for an app's sheet; the rest of
   * a block it marked anything in is the plain foreground, since the accent it is
   * otherwise drawn in is the keyword's. A block it marks nothing in -- a language
   * it does not know -- is drawn as it would be without it. Inline code spans are
   * never handed to it: they have no language to say what they are in.
   */
  highlight?: Highlighter;
  /**
   * Whether a link is an OSC 8 hyperlink, with its URL out of sight, or its words
   * with the URL after them. Defaults to `supportsHyperlinks()` for `stream`, and
   * is always the second at colour level 0, which writes no escape sequence.
   *
   * In `markdownView()` the level is the renderer's rather than the view's: a link
   * outside a table holds both forms, and the sheet shows the URL where the
   * renderer draws at level 0 (SIG-644). A link in a table is decided here, at the
   * level the view was built at.
   */
  hyperlinks?: boolean;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** The stream the output is bound for. Defaults to `process.stdout`. */
  stream?: {
    columns?: number;
    isTTY?: boolean;
  };
  /** The columns to wrap at. Defaults to `terminalWidth()`, never under 10. */
  width?: number;
}
/** The element tree for a document, and the room it was built for. */
interface MarkdownView {
  readonly element: Element;
  readonly width: number;
}
/**
 * Builds the element tree for a document.
 *
 * @param source - The markdown, or blocks `parseMarkdown()` already read.
 * @param opts - The room, the links, and the theme.
 * @returns The tree, and the room it was built for.
 */
declare function markdownView(source: string | readonly MarkdownBlock[], opts?: MarkdownOptions): MarkdownView;
/**
 * Draws markdown as styled text.
 *
 * A facade over `markdownView()`, the way `note()` is over `noteView()`: the tree
 * is laid out and painted onto a grid of its own and what comes back is the grid
 * read as lines. It returns a string and the caller does the writing, which puts
 * it on the result side of `--quiet` with `table()` and `note()`.
 *
 * @param source - The markdown, or blocks `parseMarkdown()` already read.
 * @param opts - The room, the links, and the theme.
 * @returns The document, with no trailing newline.
 */
declare function markdown(source: string | readonly MarkdownBlock[], opts?: MarkdownOptions): string;
export { markdownView as i, MarkdownView as n, markdown as r, MarkdownOptions as t };