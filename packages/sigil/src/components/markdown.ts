/**
 * Markdown, drawn: a README, a changelog entry or a `sigil reference` page as
 * styled terminal text.
 *
 * ```js
 * import { markdown } from '@ttylabs/sigil/components/markdown';
 *
 * console.log(markdown('# Changes\n\n- **Fixed** the `--port` flag'));
 * ```
 *
 * The source is read by `parseMarkdown()` and the blocks are built into an
 * element tree like every other built-in: a paragraph is a wrapping row of words,
 * a list is a column of rows with a marker in front, a table is measured columns.
 * So it wraps at the width it is given by the layout engine rather than by
 * arithmetic of its own, and every colour in it is a theme's.
 */

import { supportsHyperlinks } from '../ansi/index.js';
import {
  box,
  cellStyle,
  type Element,
  finiteSize,
  raw,
  renderToString,
  text as textNode,
} from '../element/index.js';
import { type StyledOptions, themedCascade } from '../theme/index.js';
import { maxOf, stringWidth } from '../width/index.js';
import { isBreakSpace, terminalWidth } from '../wrap/index.js';
import { codeView } from './code-view.js';
import { colorLevelOf } from './color-level.js';
import {
  type MarkdownAlign,
  type MarkdownBlock,
  type MarkdownInline,
  parseMarkdown,
  markdownText,
} from './markdown-parse.js';
import { unicodeSupported } from './note.js';
import { ruleView } from './rule.js';
import { type Column, tableRowView, tableWidths } from './table.js';
import { type Highlighter, tokensOf } from './token.js';

export interface MarkdownOptions extends StyledOptions {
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
  stream?: { columns?: number; isTTY?: boolean };
  /** The columns to wrap at. Defaults to `terminalWidth()`, never under 10. */
  width?: number;
}

/** The element tree for a document, and the room it was built for. */
export interface MarkdownView {
  readonly element: Element;
  readonly width: number;
}

/** The narrowest a document is laid out at; a list three deep needs this much. */
const MIN_WIDTH = 10;

/**
 * The fewest columns nesting leaves a block's text, or a third of the document's
 * width where that is fewer, but never fewer than `MIN_TEXT_NARROW` (SIG-423).
 *
 * Every list and quote takes its marker's columns from the room inside it, so a
 * document nested deep enough left its innermost words no room at all: at a width
 * of 60 a list past about 29 levels drew its bullets and none of its text. So a
 * list or quote that would leave its blocks less than this is drawn without
 * indenting them, and the words keep the room they had. Twenty is three or four
 * words a line. The third is for a narrow document, where twenty would flatten
 * an ordinary quote or list.
 */
const MIN_TEXT = 20;

/**
 * The floor under `MIN_TEXT`'s third, which only a document narrower than twelve
 * columns reaches. Four is what a table of two columns needs, one each and the
 * gap between them, which is more than a code block's padding and a column of its
 * code -- so a block put under a marker has room to draw something. It is also
 * exactly what a list three deep keeps at `MIN_WIDTH`, so that list still
 * indents.
 */
const MIN_TEXT_NARROW = 4;

/** The columns between one table column and the next, as `table()` has them. */
const TABLE_GAP = 2;

/**
 * How many lines of code or rows of a table are one piece of a document that is
 * taken apart. A block with no more than this is one piece, as it was: a piece is
 * built whole, and a short block is not worth the bookkeeping of being several.
 */
const PIECE_ROWS = 50;

/** A bullet per depth, cycling, and what each is where box drawing is not safe. */
const BULLETS = ['•', '◦', '▪'];
const ASCII_BULLETS = ['*', '-', '+'];

/**
 * A task box, open and ticked, and what each is where box drawing is not safe --
 * which is what the author typed. `☒` rather than a tick because it is the same
 * thing: a box with an `x` in it. Neither is an emoji, so neither is drawn two
 * columns wide by a terminal that reads `☑` as one.
 */
const BOXES = { off: '☐', on: '☒' };
const ASCII_BOXES = { off: '[ ]', on: '[x]' };

/** What stands either side of a struck-out run whatever the terminal draws. */
const STRIKE_MARKER = '~~';

/** What the walk carries down: the room left, and what was settled at the top. */
export interface Context {
  readonly baseUrl: string | undefined;
  readonly depth: number;
  readonly env: Record<string, string | undefined> | undefined;
  /** The fewest columns a list or quote may leave its blocks by indenting them. */
  readonly floor: number;
  /**
   * Whether a link holds both forms and lets the sheet choose by the renderer's
   * level: the terminal can draw a hyperlink, and the words are not in a table,
   * whose column widths are measured from what is drawn and so cannot hold two.
   */
  readonly follow: boolean;
  readonly highlight: MarkdownOptions['highlight'];
  /** Whether a link is an OSC 8 hyperlink with no URL beside it, at the level it was built at. */
  readonly hyperlinks: boolean;
  readonly platform: string | undefined;
  readonly room: number;
  readonly unicode: boolean;
}

/** A piece of a word: one style and one link. */
interface Piece {
  classes: string;
  href: string;
  /**
   * Whether it is a link's URL for level 0, which is not a piece of the word it
   * sits in: it is the start of a word of its own in the form drawn there.
   */
  mark?: boolean;
  text: string;
}

/** A word: what sits between two spaces, which may be in several styles. */
type Word = Piece[];

/**
 * Builds the element tree for a document.
 *
 * @param source - The markdown, or blocks `parseMarkdown()` already read.
 * @param opts - The room, the links, and the theme.
 * @returns The tree, and the room it was built for.
 */
export function markdownView(
  source: string | readonly MarkdownBlock[],
  opts: MarkdownOptions = {}
): MarkdownView {
  return buildView(source, opts, true);
}

/**
 * The tree for a document, for a caller that is a view and one that is a snapshot.
 *
 * @param source - The markdown, or blocks `parseMarkdown()` already read.
 * @param opts - The room, the links, and the theme.
 * @param live - Whether a link outside a table holds both forms for the sheet to
 *   choose between. The facade passes `false`: it draws at the level it was given
 *   and has nothing to follow.
 * @returns The tree, and the room it was built for.
 */
function buildView(
  source: string | readonly MarkdownBlock[],
  opts: MarkdownOptions,
  live: boolean
): MarkdownView {
  if (typeof source !== 'string' && !Array.isArray(source)) {
    throw new TypeError(`Expected markdown to be a string or parsed blocks`);
  }

  const document = typeof source === 'string' ? parseMarkdown(source) : source;
  const ctx = markdownContext(opts, opts.width === undefined ? NaN : opts.width, live);

  return {
    element: column(document, ctx, true, 'sigil-markdown'),
    width: ctx.room,
  };
}

/**
 * What a walk of a document carries, settled once at the top.
 *
 * Shared by `markdownView()`, which draws a whole document at one width, and the
 * viewer, which draws the pieces in sight and has to draw each exactly as the
 * whole would have: two readers of one set of options is how they come to
 * disagree about whether a link holds both forms.
 *
 * @param opts - The options a view was given.
 * @param asked - The width asked for, or anything that is not a positive number
 *   for the terminal's.
 * @param live - Whether a link outside a table holds both forms for the sheet to
 *   choose between: false for the string facade, which has nothing to follow.
 * @returns The context, whose `room` is the width the document is drawn at.
 */
export function markdownContext(opts: MarkdownOptions, asked: number, live: boolean): Context {
  const given = Math.floor(finiteSize(asked) ?? 0);
  const width = Math.max(
    MIN_WIDTH,
    given > 0 ? given : terminalWidth({ env: opts.env, stream: opts.stream })
  );
  const level = colorLevelOf(opts);
  const capable =
    opts.hyperlinks ??
    supportsHyperlinks({
      env: opts.env,
      stream: opts.stream ?? process.stdout,
    });

  return {
    baseUrl: opts.baseUrl,
    depth: 0,
    env: opts.env,
    floor: Math.min(MIN_TEXT, Math.max(MIN_TEXT_NARROW, Math.floor(width / 3))),
    follow: live && capable,
    highlight: opts.highlight,
    // level 0 is "write no escape sequences", and an OSC 8 is one -- so the URL
    // goes beside the words whatever the terminal could have done with it
    hyperlinks: level > 0 && capable,
    platform: opts.platform,
    room: width,
    unicode: unicodeSupported(opts.env, opts.platform),
  };
}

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
export function markdown(
  source: string | readonly MarkdownBlock[],
  opts: MarkdownOptions = {}
): string {
  const { element, width } = buildView(source, opts, false);

  return renderToString(element, {
    cascade: themedCascade(opts),
    colorLevel: colorLevelOf(opts),
    colorScheme: opts.colorScheme,
    width,
  });
}

/**
 * A piece of a document that can be built without the rest: a block, one item
 * of a list, or fifty rows of a table or lines of code.
 *
 * What the viewer windows by. A document is a column of blocks, and a block is
 * the unit a reader scrolls past -- except a list, which is routinely most of a
 * document and is one block, so a list is taken apart into its items. Each is
 * built to be what the whole document would have held in that place.
 */
export interface MarkdownPart {
  /** Builds it. Each call is a new tree. */
  readonly build: () => Element;
  /**
   * A guess at how many rows it comes to, from its text and the room alone --
   * what the viewer holds a piece it has not drawn to, until it has been.
   */
  readonly estimate: number;
  /** The blank rows the document puts between this and the next. */
  readonly gap: number;
  /** What it depends on, as a string: two pieces with one key build one tree. */
  readonly key: string;
  /** The classes of the list it is an item of, for a piece that is one. */
  readonly list?: string;
}

/**
 * Takes a document apart into pieces that can each be built on its own.
 *
 * Nothing is built here: the pieces are described, and one is built when its
 * `build()` is called. What it does read is every block's text once, for the
 * estimates and the keys, which costs a few milliseconds a megabyte against the
 * seconds a layout of the same document does.
 *
 * @param document - The blocks `parseMarkdown()` read.
 * @param ctx - The room and the settings, from `markdownContext()`.
 * @returns The pieces, in order.
 */
export function markdownParts(document: readonly MarkdownBlock[], ctx: Context): MarkdownPart[] {
  const parts: MarkdownPart[] = [];
  for (const block of document) {
    if (block.type === 'code' && block.text.split('\n').length > PIECE_ROWS) {
      parts.push(...codeParts(block, ctx));
      continue;
    }
    if (block.type === 'table' && block.rows.length > PIECE_ROWS) {
      parts.push(...tableParts(block, ctx));
      continue;
    }
    if (block.type !== 'list') {
      parts.push({
        build: () => blockView(block, ctx),
        estimate: estimateRows(block, ctx.room),
        gap: 1,
        key: JSON.stringify(block),
      });
      continue;
    }
    const builder = listBuilder(block, ctx);
    const last = block.items.length - 1;
    for (let index = 0; index <= last; index++) {
      const blocks = block.items[index] as readonly MarkdownBlock[];
      parts.push({
        build: () => builder.item(index),
        estimate: estimateAll(blocks, builder.room, block.tight ? 0 : 1),
        // the gap after the last item is the document's, between the list and
        // what follows it, and the others are the list's own
        gap: index === last ? 1 : builder.gap,
        key: `${builder.key(index)}|${JSON.stringify(blocks)}`,
        list: builder.classes,
      });
    }
  }
  return parts;
}

/**
 * A fingerprint of a block's text, for a key that says what a piece depends on
 * beyond the lines it holds: what the highlighter made of the whole block, and
 * what the columns of the whole table came to.
 *
 * FNV-1a over the code units, with the length: a key is that and the piece's own
 * text, so two blocks would have to agree in both to be taken for one.
 */
function fingerprint(text: string): string {
  let hash = 0x81_1c_9d_c5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01_00_01_93);
  }
  return `${(hash >>> 0).toString(36)}.${text.length}`;
}

/**
 * A code block as pieces of `PIECE_ROWS` lines, which is what lets a pasted log
 * of ten thousand lines be windowed like the rest of the document.
 *
 * The highlighter is asked about the whole block once, when the first piece is
 * built, and each piece takes its own stretch of what it said by offset -- a block
 * comment that runs across the cut is one span, drawn in both pieces. A piece is
 * what `codeBlock()` makes of its lines, so each carries the block's own box and
 * padding, and the rows are the rows the whole block would have had.
 *
 * @param block - The block, which has more lines than a piece.
 * @param ctx - The room, and the app's highlighter.
 * @returns The pieces, in order.
 */
function codeParts(block: Extract<MarkdownBlock, { type: 'code' }>, ctx: Context): MarkdownPart[] {
  const lines = block.text.split('\n');
  let marks: CodeMarks | undefined;
  // what the highlighter said depends on every line, so it is in each key; with
  // none, a piece is its lines and nothing else
  const tag = ctx.highlight ? fingerprint(`${block.info}\n${block.text}`) : '';
  const parts: MarkdownPart[] = [];
  let start = 0;
  for (let from = 0; from < lines.length; from += PIECE_ROWS) {
    const to = Math.min(lines.length, from + PIECE_ROWS);
    const text = lines.slice(from, to).join('\n');
    const at = start;
    start += text.length + 1;
    let estimate = 0;
    for (let i = from; i < to; i++) {
      estimate += Math.max(1, Math.ceil((lines[i] as string).length / Math.max(1, ctx.room - 2)));
    }
    parts.push({
      build: () => {
        marks ??= codeMarks(block.text, block.info, ctx);
        return codeBlock(text, ctx, {
          marked: marks.marked,
          tokens: marks.tokens?.slice(at, at + text.length),
        });
      },
      estimate,
      // the gap after the last is the document's, and a block has none inside it
      gap: to === lines.length ? 1 : 0,
      key: JSON.stringify(['code', block.info, tag, from, text]),
    });
  }
  return parts;
}

/**
 * A table as pieces of `PIECE_ROWS` rows.
 *
 * The columns are measured over every row, once, when the first piece is built, so
 * the pieces line up: each is the rows of the one table, at the widths the whole
 * of it came to. The heading and the rule under it are the first piece's only. They
 * are not repeated at the top of the others, which a reader wants and which would
 * make the pieces draw something the whole table does not: `markdownView()` and
 * the viewer are one drawing, and the differential test says so.
 *
 * @param block - The table, which has more rows than a piece.
 * @param ctx - The room.
 * @returns The pieces, in order.
 */
function tableParts(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  ctx: Context
): MarkdownPart[] {
  let layout: TableLayout | undefined;
  const tag = fingerprint(JSON.stringify(block));
  const parts: MarkdownPart[] = [];
  for (let from = 0; from < block.rows.length; from += PIECE_ROWS) {
    const to = Math.min(block.rows.length, from + PIECE_ROWS);
    parts.push({
      build: () => {
        layout ??= tableLayout(block, ctx);
        return tableBlock(block, ctx, layout, from, to);
      },
      // a row each, and the heading and its rule above the first
      estimate: to - from + (from === 0 ? 2 : 0),
      gap: to === block.rows.length ? 1 : 0,
      key: JSON.stringify(['table', tag, from, block.rows.slice(from, to)]),
    });
  }
  return parts;
}

/**
 * A guess at how many rows a block comes to in a room, without building it.
 *
 * Words at one column each and nothing else about the layout: a paragraph is its
 * characters over the room, code is its lines folded at the room, a table is a
 * row for each of its rows. It is wrong by what wrapping does to a word and by
 * what a marker takes, and that is the point of it being a guess -- the viewer
 * replaces it with the height the layout gave, for every piece it has drawn.
 *
 * @param block - The block.
 * @param room - The columns it is drawn in.
 * @returns A number of rows, at least one.
 */
function estimateRows(block: MarkdownBlock, room: number): number {
  const over = (length: number, columns: number): number =>
    Math.max(1, Math.ceil(length / Math.max(1, columns)));
  switch (block.type) {
    case 'heading':
    case 'paragraph': {
      return over(markdownText(block.children).length, room);
    }
    case 'code': {
      let rows = 0;
      for (const line of block.text.split('\n')) {
        rows += over(line.length, room - 2);
      }
      return rows;
    }
    case 'quote': {
      return estimateAll(block.children, room - 2, 1);
    }
    case 'list': {
      const gap = block.tight ? 0 : 1;
      let rows = gap * Math.max(0, block.items.length - 1);
      for (const item of block.items) {
        rows += estimateAll(item, room - 3, gap);
      }
      return Math.max(1, rows);
    }
    case 'table': {
      return block.rows.length + 2;
    }
    case 'rule': {
      return 1;
    }
    case 'footnotes': {
      let rows = 1;
      for (const note of block.notes) {
        rows += estimateAll(note.children, room - 4, 1);
      }
      return rows;
    }
  }
}

/** The guess for a run of blocks with `gap` blank rows between each two. */
function estimateAll(blocks: readonly MarkdownBlock[], room: number, gap: number): number {
  let rows = gap * Math.max(0, blocks.length - 1);
  for (const block of blocks) {
    rows += estimateRows(block, room);
  }
  return Math.max(1, rows);
}

/**
 * A run of blocks, one under another.
 *
 * @param blocks - The blocks.
 * @param ctx - The room and the settings.
 * @param spaced - Whether a blank line goes between them, which a tight list
 *   item is the one thing to say no to.
 * @param classes - What the column carries.
 * @returns The column.
 */
function column(
  blocks: readonly MarkdownBlock[],
  ctx: Context,
  spaced: boolean,
  classes: string
): Element {
  // appended one at a time rather than spread into `box()`: a document has a
  // block for each paragraph, however many that is (SIG-417)
  const host = box({
    class: classes,
    'flex-direction': 'column',
    'flex-grow': 1,
    'flex-shrink': 1,
    'min-width': 0,
    'row-gap': spaced ? 1 : 0,
  });
  for (const block of blocks) {
    host.append(blockView(block, ctx));
  }
  return host;
}

/**
 * One block.
 *
 * @param block - The block.
 * @param ctx - The room and the settings.
 * @returns Its tree.
 */
function blockView(block: MarkdownBlock, ctx: Context): Element {
  switch (block.type) {
    case 'heading': {
      // a terminal has one size of type, so the level is said by the roles: the
      // first level is the accent as well as bold, every other one is bold, and
      // a `.sigil-markdown-hN` per level is there for a theme that wants six
      const accent = block.level === 1 ? ' sigil-accent' : '';
      return flow(
        words(block.children, ctx),
        `sigil-markdown-heading sigil-markdown-h${block.level} sigil-heading${accent}`,
        undefined,
        ctx.room
      );
    }
    case 'paragraph': {
      return flow(words(block.children, ctx), 'sigil-markdown-paragraph', undefined, ctx.room);
    }
    case 'code': {
      return codeBlock(block.text, ctx, codeMarks(block.text, block.info, ctx));
    }
    case 'quote': {
      return quote(block.children, ctx);
    }
    case 'list': {
      return list(block, ctx);
    }
    case 'table': {
      return tableBlock(block, ctx);
    }
    case 'rule': {
      return ruleView({ env: ctx.env, platform: ctx.platform, width: ctx.room }).element;
    }
    case 'footnotes': {
      return footnotes(block, ctx);
    }
  }
}

/** What a highlighter made of a block of code, for the whole block or a stretch of it. */
interface CodeMarks {
  /** Whether it marked anything in the whole block, which is what decides the plain role. */
  readonly marked: boolean;
  /** A token for each code unit, or `undefined` where there is no highlighter. */
  readonly tokens: readonly (string | undefined)[] | undefined;
}

/**
 * Asks the highlighter about a whole block.
 *
 * @param code - The code.
 * @param info - The language, as the fence named it, or `''`.
 * @param ctx - The app's highlighter.
 * @returns The token of every code unit, and whether any is marked.
 */
function codeMarks(code: string, info: string, ctx: Context): CodeMarks {
  // a hook that throws is the caller's code failing, and is left to reach the
  // caller -- the answer `diff()` and `multiline()` give -- and a span out of range
  // is clipped and a bad token name refused by the validator all three share
  const tokens = ctx.highlight
    ? tokensOf(code, ctx.highlight(code, info === '' ? undefined : info))
    : undefined;
  return { marked: tokens?.some((token) => token !== undefined) === true, tokens };
}

/**
 * A code block: its lines kept as they are, two columns in.
 *
 * A line wider than the room is folded onto the row below by columns rather than
 * wrapped at a space, because a wrap moves characters and code is the one place
 * a reader may copy what they see. Folded here rather than left to run off the
 * edge: a string is laid out as wide as its widest line, and a terminal wrapping
 * it instead would start the rest of the line at column zero, outside the block.
 *
 * Highlighted, the hook is asked about the whole block and its spans are cut with
 * the lines and then with the folds, so a block comment over three lines is one
 * span and a token a fold breaks is drawn in its own style on both rows. Each row
 * is then a row of fixed-width `pre` texts, one per run of cells with one token,
 * which is `codeView()`: one element resolves one style. A block the hook marked
 * nothing in is the same rows with the accent for every run -- the role `keyword`
 * draws in, which is why it cannot stay under tokens that are there.
 *
 * @param code - The code.
 * @param ctx - The room.
 * @param marks - What the highlighter made of the block it is a part of.
 * @returns Its tree.
 */
function codeBlock(code: string, ctx: Context, { marked, tokens }: CodeMarks): Element {
  return codeView(code, {
    class: 'sigil-markdown-code',
    // a block the hook marked nothing in is drawn as it was: the accent
    plain: marked ? undefined : 'sigil-accent',
    props: {
      class: 'sigil-markdown-code-block',
      'flex-direction': 'column',
      'padding-left': 2,
    },
    tokens: marked ? tokens : undefined,
    width: Math.max(1, ctx.room - 2),
    wrap: 'fold',
  });
}

/**
 * A block quote: a bar down the left, and the blocks beside it.
 *
 * The bar is a `raw` that paints its character down however many rows the quote
 * came to, which is the one thing a text cannot do: it would have to know the
 * height before the layout had worked it out.
 *
 * Where the bar would leave the blocks less than `ctx.floor`, there is no bar:
 * the blocks are drawn at the room the quote has, so the words of a quote nested
 * past what the width can indent are still drawn. The bars of the quotes around
 * it are still there to say it is quoted.
 *
 * @param blocks - What is quoted.
 * @param ctx - The room.
 * @returns Its tree.
 */
function quote(blocks: readonly MarkdownBlock[], ctx: Context): Element {
  if (ctx.room - 2 < ctx.floor) {
    return box(
      { class: 'sigil-markdown-quote', 'flex-direction': 'column' },
      column(blocks, ctx, true, 'sigil-markdown-quote-body')
    );
  }

  const glyph = ctx.unicode ? '│' : '|';
  const bar = raw(
    {
      drawsText: false,
      measure: () => ({ height: 1, minWidth: 1, width: 1 }),
      paint: (painter, area, element) => {
        const cell = cellStyle(element.style);
        for (let row = 0; row < area.height; row++) {
          painter.text(area.x, area.y + row, glyph, cell);
        }
      },
    },
    { ...hung(0, true), class: 'sigil-markdown-quote-bar sigil-muted', width: 1 }
  );

  return hanging(
    'sigil-markdown-quote',
    2,
    [bar],
    column(blocks, { ...ctx, room: ctx.room - 2 }, true, 'sigil-markdown-quote-body')
  );
}

/**
 * A body with something hung in the columns to the left of it: a quote's bar, or
 * a list item's marker and box.
 *
 * The body is indented by padding and what hangs beside it is placed out of the
 * flow, rather than the two being a row. They used to be a row, and a row is
 * what made drawing deep nesting cost the square of its depth (SIG-423). The
 * layout measures a row's flexible child at the whole row's width before it
 * flexes and again at the width it got, so the body inside a body was measured
 * at one more width per level, and so was everything in it: the innermost
 * paragraph of a deep list at every width the levels above it had. A column
 * measures its child once, at its own content width, which is the width the
 * body is placed at -- so each level is measured at one width, and the body
 * still takes whatever width the layout gives it.
 *
 * At least a row tall, which the row was by way of the marker: an empty item is
 * still its marker, and an empty quote still its bar.
 *
 * That floor is a `min-height` only where there is no body to hold the box up. A
 * declared minimum is the box's whole minimum -- the layout does not read it as
 * a floor the content may exceed -- so on a box with a body it let a column squeeze
 * a three-row item to the one row it declared, and the rows drew over each other
 * (SIG-891).
 *
 * @param classes - What the box carries.
 * @param inset - The columns what hangs takes, the gap after it included.
 * @param aside - What hangs, each placed with `hung()`.
 * @param body - What is indented, if there is anything.
 * @returns The box.
 */
function hanging(
  classes: string | undefined,
  inset: number,
  aside: readonly Element[],
  body: Element | undefined
): Element {
  return box(
    {
      ...(classes === undefined ? {} : { class: classes }),
      'flex-direction': 'column',
      ...(body === undefined || body.children.length === 0 ? { 'min-height': 1 } : {}),
      'padding-left': inset,
      position: 'relative',
    },
    ...aside,
    ...(body === undefined ? [] : [body])
  );
}

/**
 * Where something hung beside a body sits: out of the flow, `left` columns into
 * the box, from its top. `down` stretches it to the box's height, which is what
 * a quote's bar paints.
 */
function hung(left: number, down = false): Record<string, number | string> {
  return { left, position: 'absolute', top: 0, ...(down ? { bottom: 0 } : {}) };
}

/**
 * A list: a column of items, each a marker and the blocks beside it.
 *
 * The marker column is as wide as the widest marker, so the numbers of a list
 * that reaches ten line up on their right and every item's text starts in the
 * same column -- the hanging indent a wrapped item needs, from the layout rather
 * than from arithmetic.
 *
 * A task's box stands where a bulleted item's bullet would, and after the number
 * of a numbered one, since the number may be what the steps are referred to by.
 * In a numbered list holding a task, an item that is not one keeps the box's
 * column empty, so every item's text still starts in one column.
 *
 * Where the markers would leave the items less than `ctx.floor`, the list stops
 * indenting. An item's blocks stay beside its marker up to the first list or
 * quote in it, which would indent again, or the first block too wide to draw any
 * of itself there, and that one and everything after it goes under the marker at
 * the room the list has; where the room beside the marker is under half the
 * floor, everything goes under it. So a list nested deeper than the width can
 * indent keeps its words, its bullets still say which item is which, and the room
 * never shrinks past that point however much deeper it goes.
 *
 * @param block - The list.
 * @param ctx - The room and the depth.
 * @returns Its tree.
 */
function list(block: Extract<MarkdownBlock, { type: 'list' }>, ctx: Context): Element {
  const builder = listBuilder(block, ctx);
  const host = box({
    class: builder.classes,
    'flex-direction': 'column',
    'row-gap': builder.gap,
  });
  // appended one at a time rather than spread into `box()`: an item for each
  // entry of the list, however many that is (SIG-417)
  for (let index = 0; index < block.items.length; index++) {
    host.append(builder.item(index));
  }
  return host;
}

/** What a list is built from, settled once so that an item can be built on its own. */
interface ListBuilder {
  /** What the list's box carries. */
  readonly classes: string;
  /** The blank rows between one item and the next. */
  readonly gap: number;
  /** Builds the item at an index: its marker, and the blocks beside it. */
  item(index: number): Element;
  /** What the item at an index depends on besides its blocks, as a string. */
  key(index: number): string;
  /** The room the blocks of an item are drawn in, for a guess at its height. */
  readonly room: number;
}

/**
 * The shared half of a list: the markers, how far they indent, and whether the
 * room is too narrow to indent at all -- everything an item needs that depends on
 * the whole list rather than on the item.
 *
 * Split from `list()` so that the viewer can build one item at a time. A list is
 * the one block of a document that is routinely thousands of rows, and an item is
 * the unit it can be windowed by; `list()` is this and a loop, so the two cannot
 * draw an item differently.
 *
 * @param block - The list.
 * @param ctx - The room and the depth.
 * @returns What builds an item.
 */
function listBuilder(block: Extract<MarkdownBlock, { type: 'list' }>, ctx: Context): ListBuilder {
  const bullets = ctx.unicode ? BULLETS : ASCII_BULLETS;
  const boxes = ctx.unicode ? BOXES : ASCII_BOXES;
  const task = (index: number): boolean | undefined => block.checked?.[index];
  const glyph = (index: number): string => (task(index) ? boxes.on : boxes.off);
  const markers = block.items.map((_, index) =>
    block.ordered
      ? `${block.start + index}.`
      : task(index) === undefined
        ? bullets[ctx.depth % bullets.length]
        : glyph(index)
  );
  const markerWidth = maxOf(
    markers.map((marker) => stringWidth(marker)),
    1
  );
  // a numbered list's boxes are a column of their own, after the numbers
  const boxed = block.ordered && block.checked !== undefined;
  const boxWidth = stringWidth(boxes.off);
  // what the markers take, what that leaves beside them, and whether it is too
  // little to indent by
  const inset = markerWidth + 1 + (boxed ? boxWidth + 1 : 0);
  const indented = ctx.room - inset;
  const flat = indented < ctx.floor;
  const inner: Context = { ...ctx, depth: ctx.depth + 1, room: flat ? ctx.room : indented };
  const fixed = { 'white-space': 'pre' } as const;

  const item = (index: number): Element => {
    const blocks = block.items[index] as readonly MarkdownBlock[];
    const state = task(index);
    const marker =
      state === undefined || block.ordered
        ? 'sigil-markdown-marker sigil-muted'
        : `sigil-markdown-marker ${taskClasses(state)}`;
    const head = [
      // numbers line up on their right; a bullet and a box on their left, which
      // only differs where an ASCII box is three columns and a bullet one
      textNode(markers[index], {
        ...fixed,
        ...hung(0),
        class: marker,
        'text-align': block.ordered ? 'right' : 'left',
        width: markerWidth,
      }),
      ...(boxed
        ? [
            state === undefined
              ? textNode('', { ...fixed, ...hung(markerWidth + 1), width: boxWidth })
              : textNode(glyph(index), {
                  ...fixed,
                  ...hung(markerWidth + 1),
                  class: taskClasses(state),
                  width: boxWidth,
                }),
          ]
        : []),
    ];

    if (!flat) {
      return hanging(
        'sigil-markdown-item',
        inset,
        head,
        column(blocks, inner, !block.tight, 'sigil-markdown-item-body')
      );
    }

    // a list or a quote beside the marker would indent again, which is what
    // this item cannot afford; what comes before the first of them is as wide
    // as it is going to get, and keeps its place while each block still has
    // the room it needs to draw any of itself, and the run as a whole half
    // the floor. The first block that does not goes under the marker, with
    // everything after it, so the order is kept
    const split =
      indented < ctx.floor / 2
        ? 0
        : blocks.findIndex(
            (it) => it.type === 'list' || it.type === 'quote' || narrowest(it) > indented
          );
    const beside = split === -1 ? blocks : blocks.slice(0, split);
    const under = split === -1 ? [] : blocks.slice(split);
    return box(
      {
        class: 'sigil-markdown-item',
        'flex-direction': 'column',
        'row-gap': block.tight ? 0 : 1,
      },
      hanging(
        undefined,
        inset,
        head,
        beside.length > 0
          ? column(beside, { ...inner, room: indented }, !block.tight, 'sigil-markdown-item-body')
          : undefined
      ),
      ...(under.length > 0 ? [column(under, inner, !block.tight, 'sigil-markdown-item-body')] : [])
    );
  };

  return {
    classes: `sigil-markdown-list ${block.ordered ? 'sigil-markdown-ol' : 'sigil-markdown-ul'}`,
    gap: block.tight ? 0 : 1,
    item,
    // everything an item reads off the list rather than off its own blocks: the
    // marker it is given and how wide the column of markers is, which is what two
    // lists' items drawn from equal blocks can still differ by
    key: (index) =>
      `${markers[index]}|${markerWidth}|${boxed}|${flat}|${block.tight}|${task(index) ?? ''}`,
    room: flat ? ctx.room : indented,
  };
}

/**
 * The fewest columns a block needs to draw any of what it holds.
 *
 * A code block is two columns in, so it needs a third for its code, and a table
 * a column for each of its columns and the gap between each two -- `fit()` never
 * narrows a column below one, so a table in less draws past the edge and loses
 * the columns that went there. Everything else wraps down to a column.
 *
 * @param block - The block.
 * @returns The columns.
 */
function narrowest(block: MarkdownBlock): number {
  if (block.type === 'code') {
    return 3;
  }
  if (block.type === 'table') {
    return block.align.length + TABLE_GAP * Math.max(0, block.align.length - 1);
  }
  return 1;
}

/**
 * What a task's box carries: muted while it is open, and the success role once
 * it is ticked. The glyph says which as well, so neither depends on the colour.
 */
function taskClasses(done: boolean): string {
  return done
    ? 'sigil-markdown-task sigil-markdown-task-done sigil-success'
    : 'sigil-markdown-task sigil-muted';
}

/**
 * The footnotes, at the end of the document: a rule, then each note's number and
 * its blocks beside it, the way a numbered list's items are drawn.
 *
 * A reference is drawn `[1]` in the text and its note `[1]` here, the same in
 * every terminal. Superscript digits were the other choice and are worse at the
 * one thing a reference is for, which is being seen: a terminal draws them a
 * third the height of a digit, in a cell the same width.
 *
 * @param block - The notes.
 * @param ctx - The room.
 * @returns Its tree.
 */
function footnotes(block: Extract<MarkdownBlock, { type: 'footnotes' }>, ctx: Context): Element {
  const markers = block.notes.map((note) => `[${note.index}]`);
  const markerWidth = maxOf(
    markers.map((marker) => stringWidth(marker)),
    1
  );
  const inner: Context = { ...ctx, room: Math.max(1, ctx.room - markerWidth - 1) };
  // spaced as a list is: a blank line between notes once any note is more than
  // one block, or a two-paragraph note would read as two notes
  const loose = block.notes.some((note) => note.children.length > 1);

  // appended one at a time rather than spread into `box()`: a note for each
  // footnote of the document (SIG-417)
  const notes = box({ 'flex-direction': 'column', 'row-gap': loose ? 1 : 0 });
  block.notes.forEach((note, index) => {
    notes.append(
      box(
        { class: 'sigil-markdown-footnote', 'column-gap': 1, 'flex-direction': 'row' },
        textNode(markers[index], {
          class: 'sigil-markdown-footnote-marker sigil-muted',
          'flex-shrink': 0,
          'text-align': 'right',
          'white-space': 'pre',
          width: markerWidth,
        }),
        column(note.children, inner, true, 'sigil-markdown-footnote-body')
      )
    );
  });

  return box(
    { class: 'sigil-markdown-footnotes', 'flex-direction': 'column' },
    ruleView({ env: ctx.env, platform: ctx.platform, width: ctx.room }).element,
    notes
  );
}

/** Where a cell's words sit in a column wider than they are. */
const JUSTIFY: Record<NonNullable<MarkdownAlign>, string> = {
  center: 'center',
  left: 'flex-start',
  right: 'flex-end',
};

/**
 * A table: `table()`'s rows, the heading row bold, and a rule under it.
 *
 * Built from `table.ts`'s own pieces -- `tableWidths()` measures the columns and
 * `tableRowView()` draws each row, with every cell a `TableCellView` -- so a
 * markdown table and `table()` are one construction with one set of classes,
 * `.sigil-table`, `-row`, `-cell` and `-head`, and a theme that restyled one
 * restyles the other. What a document adds is two things. Its cells are inline
 * markup, so each is a view: a run of words that wraps, where `table()` has a
 * string on one line. And it is narrowed to the room it has: its widest columns
 * give up width first, and their cells wrap, since a document is read in a
 * terminal rather than kept in a log. The rule under the heading is what still
 * tells it from the rows at colour level 0, where bold is gone.
 *
 * @param block - The table.
 * @param ctx - The room.
 * @param layout - The measured columns, which the pieces of one table share.
 * @param from - The first row of the body to draw. The heading is drawn with row 0.
 * @param to - One past the last.
 * @returns Its tree.
 */
function tableBlock(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  ctx: Context,
  layout: TableLayout = tableLayout(block, ctx),
  from = 0,
  to = block.rows.length
): Element {
  const { columns, lines, widths } = layout;
  const line = ctx.unicode ? '─' : '-';

  const row = (cells: Word[][][], classes: string): Element =>
    tableRowView(
      cells.map((cell, i) => ({
        text: '',
        view: {
          element: flow(cell, '', JUSTIFY[block.align[i] ?? 'left'], widths[i]),
          width: widths[i],
        },
        width: widths[i],
      })),
      widths,
      columns,
      TABLE_GAP,
      classes
    );

  // appended one at a time rather than spread into `box()`: a row for each row
  // of the table, and a rule cell for each column (SIG-417)
  const table = box({ class: 'sigil-table sigil-markdown-table', 'flex-direction': 'column' });
  // the heading and the rule are above the first row, and only there: a piece
  // that begins further down is the rows, at the widths of the whole
  if (from === 0) {
    const rule = box({ class: 'sigil-table-row', 'column-gap': TABLE_GAP, 'flex-shrink': 0 });
    for (const w of widths) {
      rule.append(
        textNode(line.repeat(w), {
          class: 'sigil-markdown-table-rule sigil-muted',
          'flex-shrink': 0,
          'white-space': 'pre',
          width: w,
        })
      );
    }
    table.append(row(lines[0], 'sigil-table-cell sigil-table-head sigil-heading'), rule);
  }
  // `lines` has the heading first, so row `i` of the body is `lines[i + 1]`
  for (let i = from + 1; i <= to; i++) {
    table.append(row(lines[i], 'sigil-table-cell sigil-markdown-cell'));
  }
  return table;
}

/** What a table's pieces share: its columns, the words of every cell, and the widths. */
interface TableLayout {
  readonly columns: Column[];
  readonly lines: Word[][][][];
  readonly widths: number[];
}

/**
 * Measures a table: every cell's words, and the columns over every row.
 *
 * @param block - The table.
 * @param ctx - The room.
 * @returns What a piece of it is built from.
 */
function tableLayout(block: Extract<MarkdownBlock, { type: 'table' }>, ctx: Context): TableLayout {
  const columns: Column[] = block.align.map((align) => ({ align: align ?? 'left' }));
  // a column is as wide as what is drawn in it, so a cell cannot hold a URL that
  // only some levels draw: its links are decided at the level the view was built at
  const inCell: Context = { ...ctx, follow: false };
  const lines = [block.head, ...block.rows].map((row) => row.map((cell) => words(cell, inCell)));
  const natural = tableWidths(
    [],
    lines.map((row) => row.map((cell) => ({ text: '', width: Math.max(1, lineWidth(cell)) }))),
    { columns, head: false }
  );
  const widths = fit(natural, ctx.room - TABLE_GAP * Math.max(0, natural.length - 1));
  return { columns, lines, widths };
}

/**
 * Column widths narrowed to fit, widest first.
 *
 * One column at a time from whichever is widest, so a short column keeps its
 * width and a long description gives up what the table is over by. A column is
 * never narrowed below one; a table with more columns than the room has cells
 * for runs past it, which is the one case nothing here can fix.
 *
 * @param natural - What each column would take on one line.
 * @param room - What there is for them, the gaps already taken off.
 * @returns The widths.
 */
function fit(natural: readonly number[], room: number): number[] {
  const widths = [...natural];
  let over = widths.reduce((sum, w) => sum + w, 0) - room;
  while (over > 0) {
    let widest = 0;
    for (let i = 1; i < widths.length; i++) {
      if (widths[i] > widths[widest]) {
        widest = i;
      }
    }
    if (widths[widest] <= 1) {
      break;
    }
    widths[widest]--;
    over--;
  }
  return widths;
}

/** How wide a run of words is on one line: the words, and a space between each. */
function lineWidth(lines: Word[][]): number {
  return maxOf(
    lines.map(
      (line) =>
        line.reduce(
          (sum, word) => sum + word.reduce((w, piece) => w + stringWidth(piece.text), 0),
          0
        ) + Math.max(0, line.length - 1)
    ),
    0
  );
}

/**
 * Inline runs as lines of words.
 *
 * A word is what sits between two spaces, and it may be in more than one style:
 * `**bold**,` is the bold word and its comma with nothing between them, which a
 * flex item per run would have put a gap into. So the runs are cut at white space
 * rather than at their own edges, and a style change inside a word is a piece of
 * that word.
 *
 * @param runs - The runs.
 * @param ctx - How links are drawn.
 * @returns The lines, which a hard break is the only thing to start.
 */
function words(runs: readonly MarkdownInline[], ctx: Context): Word[][] {
  const lines: Word[][] = [[]];
  let word: Word = [];

  const end = (): void => {
    if (word.length > 0) {
      lines.at(-1)!.push(word);
      word = [];
    }
  };

  const emit = (content: string, classes: string, href: string): void => {
    // a gap is a blank `wrap()` breaks at -- U+0020 and a tab, through the one
    // definition of them -- and anything else that is white space but not a space
    // character: a line break, a form feed, the line and paragraph separators. A
    // space character that is not one of those two, a no-break space among them,
    // is part of the word beside it, which is what it is written for
    for (const part of content.split(/(\s)/)) {
      if (part === '') {
        continue;
      }
      if (/^\s$/.test(part) && (isBreakSpace(part) || !/^\p{Zs}$/u.test(part))) {
        end();
        continue;
      }
      const last = word.at(-1);
      if (last && last.classes === classes && last.href === href) {
        last.text += part;
      } else {
        word.push({ classes, href, text: part });
      }
    }
  };

  // the runs nest as deep as the emphasis in them, which nothing bounds, so they
  // are walked with a stack of their own rather than the call stack: each frame
  // is a list of runs part read, and what to emit once it is read to the end
  const stack: InlineFrame[] = [];
  const walk = (
    items: readonly MarkdownInline[],
    classes: string,
    href: string,
    after?: () => void
  ): void => {
    stack.push({ after, at: 0, classes, href, items });
  };

  walk(runs, '', '');
  while (stack.length > 0) {
    const frame = stack.at(-1)!;
    if (frame.at === frame.items.length) {
      stack.pop();
      frame.after?.();
      continue;
    }
    const run = frame.items[frame.at++];
    const { classes, href } = frame;
    switch (run.type) {
      case 'text': {
        emit(run.text, classes, href);
        break;
      }
      case 'code': {
        emit(run.text, join(classes, 'sigil-markdown-code sigil-accent'), href);
        break;
      }
      case 'emphasis': {
        walk(run.children, join(classes, 'sigil-markdown-em'), href);
        break;
      }
      case 'strong': {
        walk(run.children, join(classes, 'sigil-markdown-strong'), href);
        break;
      }
      case 'strikethrough': {
        // the tildes stay, on every terminal and at every colour level: the
        // line through the words is an attribute nothing can ask a terminal
        // whether it drew, and struck-out words with no mark on them say the
        // opposite of what their author wrote. Muted, so they read as markup:
        // a struck `--flag` puts the line through its dashes, and in the text's
        // own colour the tildes beside that read as a third pair. Not inside a
        // link, for the image's reason: muted and the accent both set a colour
        const marker = join(
          classes,
          classes.includes('sigil-markdown-link')
            ? 'sigil-markdown-strike-marker'
            : 'sigil-markdown-strike-marker sigil-muted'
        );
        emit(STRIKE_MARKER, marker, href);
        walk(run.children, join(classes, 'sigil-markdown-strike'), href, () =>
          emit(STRIKE_MARKER, marker, href)
        );
        break;
      }
      case 'footnote': {
        // its own classes only: it is not part of a link or an emphasis it
        // sits inside, and one element carries one role
        emit(`[${run.index}]`, 'sigil-markdown-footnote-ref sigil-muted', '');
        break;
      }
      case 'link': {
        const target = linkTarget(run.href, ctx);
        walk(run.children, join(classes, 'sigil-markdown-link sigil-accent'), target.href, () => {
          const said = markdownText(run.children).trim();
          if (target.shown !== '' && target.shown !== said && target.href !== '') {
            // both forms. The URL is marked where it falls, in the word the link ends
            // in, and `wordViews()` makes the two words out of it: the link as it is
            // above level 0, and what the static form is at level 0, where the URL
            // starts a word of its own
            word.push({
              classes: 'sigil-markdown-url sigil-muted',
              href: '',
              mark: true,
              text: `(${target.shown})`,
            });
          } else if (target.shown !== '' && target.shown !== said) {
            // its own word, after a space, so the URL breaks onto a line of its
            // own rather than taking the last word of the link with it
            end();
            emit(`(${target.shown})`, 'sigil-markdown-url sigil-muted', '');
          }
        });
        break;
      }
      case 'image': {
        // a terminal cannot show the picture, so its description stands in
        // for it -- linked to the picture where a link can be drawn, and in the
        // link's own style where the image is what a link is made of, which is
        // how a README's row of badges reads
        const alt = run.alt.trim() === '' ? 'image' : run.alt;
        if (href !== '' || classes.includes('sigil-markdown-link')) {
          emit(alt, classes, href);
        } else {
          emit(
            alt,
            join(classes, 'sigil-markdown-image sigil-muted'),
            linkTarget(run.src, ctx).href
          );
        }
        break;
      }
      case 'break': {
        end();
        lines.push([]);
        break;
      }
    }
  }

  end();
  return lines;
}

/** A list of runs part walked, the classes and link they are drawn with, and what follows them. */
interface InlineFrame {
  readonly after: (() => void) | undefined;
  at: number;
  readonly classes: string;
  readonly href: string;
  readonly items: readonly MarkdownInline[];
}

/** Two class lists as one. */
function join(classes: string, more: string): string {
  return classes === '' ? more : `${classes} ${more}`;
}

/**
 * Where a link goes, as the two things a drawing needs: the OSC 8 target, and
 * the URL to show beside the words when there is not one.
 *
 * A fragment points into the document being read, which is not on screen as a
 * document, so it is neither. A relative path is resolved against `baseUrl` where
 * there is one and is otherwise shown and not linked: a terminal has nothing to
 * resolve it against. A URL holding a control character is neither as well,
 * because one inside an OSC sequence ends it early -- the element would refuse it,
 * and showing it would put the character on screen.
 *
 * @param href - The destination as written.
 * @param ctx - Whether to link, and what to resolve against.
 * @returns The target, `''` for none, and what to show, `''` for nothing.
 */
function linkTarget(href: string, ctx: Context): { href: string; shown: string } {
  const written = href.trim();
  if (written === '' || written.startsWith('#') || /\p{Cc}/u.test(written)) {
    return { href: '', shown: '' };
  }

  let absolute: string | undefined;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(written)) {
    absolute = written;
  } else if (ctx.baseUrl !== undefined) {
    try {
      absolute = new URL(written, ctx.baseUrl).href;
    } catch {
      absolute = undefined;
    }
  }

  if (absolute === undefined) {
    return { href: '', shown: written };
  }
  if (ctx.hyperlinks || ctx.follow) {
    // OSC 8 carries a URI, which is printable ASCII: anything else is
    // percent-encoded, the way a browser would before it sent it
    return {
      href: absolute.replaceAll(/[^\x21-\x7E]+/gu, (it) => encodeURI(it)),
      // a view that follows the renderer's level holds the URL as well
      shown: ctx.follow ? absolute.replace(/^mailto:/i, '') : '',
    };
  }
  return { href: '', shown: absolute.replace(/^mailto:/i, '') };
}

/**
 * Lines of words as a block that wraps.
 *
 * Each line is a wrapping row with a column between words, which is word
 * wrapping done by the layout engine -- the same construction `paragraph()` is,
 * with words in several styles where it has a style per run.
 *
 * @param lines - The lines.
 * @param classes - What the block carries; its roles reach every word.
 * @param justify - Where a short line sits, for a table's aligned column.
 * @param room - The columns the block has, which decides whether a word fits.
 * @returns The block.
 */
function flow(
  lines: Word[][],
  classes: string,
  justify: string | undefined,
  room: number
): Element {
  // appended one at a time rather than spread into `box()`: a line has a word
  // for each word of a paragraph, and a block a line for each hard break (SIG-417)
  const block = box({ class: classes, 'flex-direction': 'column', 'min-width': 0 });
  for (const line of lines) {
    const row = box({
      'column-gap': 1,
      'flex-direction': 'row',
      'flex-wrap': 'wrap',
      ...(justify === undefined ? {} : { 'justify-content': justify }),
    });
    for (const word of line) {
      for (const view of wordViews(word, room)) {
        row.append(view);
      }
    }
    block.append(row);
  }

  return block;
}

/**
 * A word, as the elements that draw it: one, or two forms of it where it holds a link's URL.
 *
 * A link in a view that follows the renderer's level is a word with a marked piece,
 * the URL, in it. Above level 0 the word is drawn without that piece, so what
 * follows the link -- a comma, a full stop -- stays against it. At level 0 the same
 * word is cut where each URL falls, and the URL starts a word of its own, which is
 * how the static form is laid out: the URL wraps as one word and takes the
 * punctuation after it with it. The sheet shows one of the two; the one it hides
 * takes no room, and no gap either.
 *
 * @param word - The word.
 * @param room - The columns the line has.
 * @returns The elements, in the order they are drawn.
 */
function wordViews(word: Word, room: number): Element[] {
  if (!word.some((it) => it.mark === true)) {
    return [wordView(word, room)];
  }

  const forms: Element[] = [];
  // the word as the static form has it above level 0: what the URL separated is
  // one piece again where the two are in one style, as `emit()` has them
  const whole: Piece[] = [];
  for (const it of word) {
    const last = whole.at(-1);
    if (it.mark === true) {
      continue;
    }
    if (last && last.classes === it.classes && last.href === it.href) {
      whole[whole.length - 1] = { ...last, text: last.text + it.text };
    } else {
      whole.push(it);
    }
  }
  if (whole.length > 0) {
    forms.push(wordView(whole, room).addClass('sigil-markdown-hyperlinked'));
  }
  let part: Piece[] = [];
  const spelled: Piece[][] = [];
  for (const it of word) {
    if (it.mark === true) {
      if (part.length > 0) {
        spelled.push(part);
      }
      part = [{ ...it, mark: false }];
    } else {
      part.push(it);
    }
  }
  spelled.push(part);
  for (const each of spelled) {
    forms.push(wordView(each, room).addClass('sigil-markdown-url-bare'));
  }
  return forms;
}

/**
 * One word, as a text where it is in one style and a row of texts where not.
 *
 * `min-width: 0` on the text, for the reason `paragraph()` gives: a word too long
 * for the line it is alone on is broken rather than left to run off the edge.
 *
 * A word in several styles that is too long for a line wraps between its pieces,
 * which is every sentence of Chinese or Japanese: words are split at whitespace,
 * so a run with none in it is one word however long it is. Only a piece that is
 * itself wider than the line cannot wrap that way, because a row of texts breaks
 * only between them and there is no inline layout -- so the full stop after a URL
 * folded over three lines went onto a fourth line of its own. That word is made
 * **one** text, in the style of its longest piece, and only where every piece
 * links to the same place: merging a word holding a link with words that do not
 * dropped the link, and with hyperlinks on the URL is not written out either, so
 * the address was gone. It is the URL in parentheses with punctuation after it
 * that reaches the merge, and that is muted either way.
 *
 * @param word - The word.
 * @param room - The columns the line has.
 * @returns Its tree.
 */
function wordView(word: Word, room: number): Element {
  const piece = (it: Piece): Element =>
    textNode(it.text, {
      'min-width': 0,
      ...(it.classes === '' ? {} : { class: it.classes }),
      ...(it.href === '' ? {} : { href: it.href }),
    });

  // a word is as many pieces as it has changes of style, appended one at a time
  // rather than spread into `box()` (SIG-417)
  const pieces = (host: Element): Element => {
    for (const it of word) {
      host.append(piece(it));
    }
    return host;
  };

  if (word.length === 1) {
    return piece(word[0]);
  }

  const widths = word.map((it) => stringWidth(it.text));
  if (widths.reduce((sum, w) => sum + w, 0) <= room) {
    return pieces(box({ 'flex-direction': 'row', 'flex-shrink': 0 }));
  }

  const widest = maxOf(widths);
  if (widest > room && word.every((it) => it.href === word[0].href)) {
    const longest = word[widths.indexOf(widest)];
    return piece({ ...longest, text: word.map((it) => it.text).join('') });
  }
  return pieces(box({ 'flex-direction': 'row', 'flex-wrap': 'wrap', 'min-width': 0 }));
}
